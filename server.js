'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { WebSocketServer, WebSocket } = require('ws');

const PORT = Number(process.env.PORT || 8765);
const MAX_BRIDGE_QUEUE = 64 * 1024;
const PAIRING_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const publicDirectory = path.join(__dirname, 'public');

function createPairingCode() {
  return Array.from(crypto.randomBytes(6), (byte) => PAIRING_ALPHABET[byte & 31]).join('');
}

function isValidInput(message) {
  if (!message || typeof message !== 'object' || Array.isArray(message)) {
    return false;
  }

  if (message.type === 'click') {
    return message.button === 'left' || message.button === 'right';
  }

  if (message.type === 'scroll') {
    return (
      typeof message.deltaY === 'number' &&
      Number.isFinite(message.deltaY) &&
      message.deltaY >= -1 &&
      message.deltaY <= 1
    );
  }

  if (!['move', 'pointerDown', 'pointerMove', 'pointerUp'].includes(message.type)) {
    return false;
  }

  if (message.mappingMode !== 'absolute' && message.mappingMode !== 'relative') {
    return false;
  }

  if (
    typeof message.x !== 'number' ||
    !Number.isFinite(message.x) ||
    message.x < 0 ||
    message.x > 1 ||
    typeof message.y !== 'number' ||
    !Number.isFinite(message.y) ||
    message.y < 0 ||
    message.y > 1
  ) {
    return false;
  }

  if (message.pointerType !== 'pen' && message.pointerType !== 'touch') {
    return false;
  }

  return (
    typeof message.deltaX === 'number' &&
    Number.isFinite(message.deltaX) &&
    message.deltaX >= -1 &&
    message.deltaX <= 1 &&
    typeof message.deltaY === 'number' &&
    Number.isFinite(message.deltaY) &&
    message.deltaY >= -1 &&
    message.deltaY <= 1 &&
    typeof message.pressure === 'number' &&
    Number.isFinite(message.pressure) &&
    message.pressure >= 0 &&
    message.pressure <= 1
  );
}

function getLocalAddresses() {
  const addresses = [];
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries || []) {
      if (entry.family === 'IPv4' && !entry.internal) {
        addresses.push(entry.address);
      }
    }
  }
  return addresses;
}

function start() {
  if (process.platform !== 'win32') {
    throw new Error('Windows is required to inject pen and mouse input.');
  }

  const pairingCode = createPairingCode();
  const bridgePath = path.join(__dirname, 'windows', 'mouse-bridge.ps1');
  const bridge = spawn(
    'powershell.exe',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', bridgePath],
    { stdio: ['pipe', 'ignore', 'inherit'], windowsHide: true },
  );

  bridge.on('error', (error) => {
    console.error(`Could not start the Windows input bridge: ${error.message}`);
    process.exitCode = 1;
    server.close();
  });
  bridge.on('exit', (code) => {
    if (code !== 0 && code !== null) {
      console.error(`The Windows input bridge exited with code ${code}.`);
    }
    if (!server.listening) return;
    server.close();
  });

  const server = http.createServer((request, response) => {
    if (request.method !== 'GET' || !['/', '/index.html', '/app.js', '/style.css'].includes(request.url)) {
      response.writeHead(404);
      response.end('Not found');
      return;
    }

    const fileName = request.url === '/' || request.url === '/index.html'
      ? 'index.html'
      : request.url.slice(1);
    const contentTypes = {
      'index.html': 'text/html; charset=utf-8',
      'app.js': 'text/javascript; charset=utf-8',
      'style.css': 'text/css; charset=utf-8',
    };

    fs.readFile(path.join(publicDirectory, fileName), (error, content) => {
      if (error) {
        response.writeHead(500);
        response.end('Could not read the app.');
        return;
      }

      response.writeHead(200, {
        'Content-Type': contentTypes[fileName],
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'self'; connect-src 'self' ws:; style-src 'self'; script-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
      });
      response.end(content);
    });
  });

  const webSockets = new WebSocketServer({ noServer: true, maxPayload: 2048 });
  let activeTablet = null;
  const failedPairings = new Map();

  server.on('upgrade', (request, socket, head) => {
    if (request.url !== '/ws') {
      socket.destroy();
      return;
    }

    const origin = request.headers.origin;
    if (origin) {
      try {
        if (new URL(origin).host !== request.headers.host) {
          socket.destroy();
          return;
        }
      } catch {
        socket.destroy();
        return;
      }
    }

    webSockets.handleUpgrade(request, socket, head, (webSocket) => {
      webSockets.emit('connection', webSocket);
    });
  });

  webSockets.on('connection', (webSocket, request) => {
    let authenticated = false;
    const authTimeout = setTimeout(() => webSocket.close(4001, 'Authentication required'), 5000);

    webSocket.on('message', (rawMessage) => {
      let message;
      try {
        message = JSON.parse(rawMessage.toString());
      } catch {
        webSocket.close(4002, 'Invalid message');
        return;
      }

      if (!authenticated) {
        const suppliedCode = typeof message.code === 'string' ? message.code.toUpperCase() : '';
        const suppliedBuffer = Buffer.from(suppliedCode);
        const expectedBuffer = Buffer.from(pairingCode);
        const codeMatches =
          message.type === 'auth' &&
          suppliedBuffer.length === expectedBuffer.length &&
          crypto.timingSafeEqual(suppliedBuffer, expectedBuffer);
        if (!codeMatches) {
          const address = request.socket.remoteAddress || 'unknown';
          const cutoff = Date.now() - 60_000;
          const recentFailures = (failedPairings.get(address) || []).filter((time) => time > cutoff);
          if (recentFailures.length >= 5) {
            failedPairings.set(address, recentFailures);
            webSocket.close(4005, 'Too many pairing attempts');
            return;
          }
          recentFailures.push(Date.now());
          failedPairings.set(address, recentFailures);
          webSocket.close(4003, 'Incorrect pairing code');
          return;
        }

        if (activeTablet && activeTablet.readyState === WebSocket.OPEN) {
          webSocket.close(4004, 'Another tablet is connected');
          return;
        }

        clearTimeout(authTimeout);
        authenticated = true;
        activeTablet = webSocket;
        webSocket.send(JSON.stringify({ type: 'ready' }));
        return;
      }

      if (!isValidInput(message)) {
        webSocket.close(4002, 'Invalid input');
        return;
      }

      if (bridge.stdin.destroyed || bridge.stdin.writableLength > MAX_BRIDGE_QUEUE) {
        webSocket.close(1011, 'Windows input bridge is unavailable');
        return;
      }

      bridge.stdin.write(`${JSON.stringify(message)}\n`);
    });

    webSocket.on('close', () => {
      clearTimeout(authTimeout);
      if (activeTablet !== webSocket) return;
      activeTablet = null;
      if (!bridge.stdin.destroyed) {
        bridge.stdin.write('{"type":"release"}\n');
      }
    });
  });

  server.on('error', (error) => {
    console.error(`Could not start the server: ${error.message}`);
    bridge.kill();
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Pairing code: ${pairingCode}`);
    console.log('Open one of these addresses on the tablet:');
    for (const address of getLocalAddresses()) {
      console.log(`  http://${address}:${PORT}`);
    }
    if (getLocalAddresses().length === 0) {
      console.log(`  http://<computer-ip>:${PORT}`);
    }
    console.log('Keep this window open while using the tablet.');
  });

  process.on('SIGINT', () => {
    if (activeTablet) activeTablet.close(1001, 'Server stopping');
    bridge.kill();
    server.close(() => process.exit(0));
  });
}

if (require.main === module) {
  start();
}

module.exports = { createPairingCode, isValidInput };
