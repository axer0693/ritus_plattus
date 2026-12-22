'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');

class Element {
  constructor() {
    this.listeners = new Map();
    this.capturedPointers = new Set();
    this.disabled = false;
    this.hidden = false;
    this.value = '';
  }

  addEventListener(type, listener) {
    const listeners = this.listeners.get(type) || [];
    listeners.push(listener);
    this.listeners.set(type, listeners);
  }

  dispatch(type, event = {}) {
    for (const listener of this.listeners.get(type) || []) {
      listener({ target: this, preventDefault() {}, ...event });
    }
  }

  setPointerCapture(pointerId) {
    this.capturedPointers.add(pointerId);
  }

  hasPointerCapture(pointerId) {
    return this.capturedPointers.has(pointerId);
  }

  releasePointerCapture(pointerId) {
    this.capturedPointers.delete(pointerId);
  }

  getBoundingClientRect() {
    return { left: 0, top: 0, width: 100, height: 100 };
  }
}

class FakeWebSocket {
  static OPEN = 1;
  static latest;

  constructor() {
    this.listeners = new Map();
    this.readyState = 0;
    this.sent = [];
    this.constructor.latest = this;
    setImmediate(() => {
      this.readyState = FakeWebSocket.OPEN;
      this.dispatch('open');
    });
  }

  addEventListener(type, listener) {
    const listeners = this.listeners.get(type) || [];
    listeners.push(listener);
    this.listeners.set(type, listeners);
  }

  dispatch(type, event) {
    for (const listener of this.listeners.get(type) || []) listener(event);
  }

  send(rawMessage) {
    const message = JSON.parse(rawMessage);
    this.sent.push(message);
    if (message.type === 'auth') {
      setImmediate(() => this.dispatch('message', { data: JSON.stringify({ type: 'ready' }) }));
    }
  }

  close() {
    this.readyState = 3;
    this.dispatch('close', { reason: 'closed' });
  }
}

function createApp(mappingMode = 'absolute') {
  const selectors = [
    '#status',
    '#connect-form',
    '#pairing-code',
    '#surface',
    '#mapping-mode',
    '#hint',
    '#pressure',
    '#left-click',
    '#right-click',
  ];
  const elements = Object.fromEntries(selectors.map((selector) => [selector, new Element()]));
  elements['#mapping-mode'].value = mappingMode;
  const WebSocketForApp = class extends FakeWebSocket {};
  const context = {
    document: { querySelector: (selector) => elements[selector] },
    window: { location: { protocol: 'http:', host: 'localhost' } },
    WebSocket: WebSocketForApp,
    setTimeout,
    clearTimeout,
  };
  const script = fs.readFileSync(require.resolve('../public/app.js'), 'utf8');
  vm.runInNewContext(script, context);
  elements.socketClass = WebSocketForApp;
  return elements;
}

async function connectApp(elements) {
  elements['#pairing-code'].value = 'ABCDEF';
  elements['#connect-form'].dispatch('submit');
  const deadline = Date.now() + 1000;
  while (elements['#status'].textContent !== 'Ansluten' && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert.equal(elements['#status'].textContent, 'Ansluten');
  return elements.socketClass.latest;
}

function pointer(pointerId, pointerType, clientX, clientY, buttons = 0) {
  return {
    pointerId,
    pointerType,
    clientX,
    clientY,
    buttons,
    pressure: pointerType === 'pen' ? 0.5 : 0,
    target: { closest: () => null },
  };
}

test('finger movement, two-finger scrolling, stylus hover, drawing, and double-tap work', async () => {
  const elements = createApp();
  const socket = await connectApp(elements);
  const surface = elements['#surface'];

  surface.dispatch('pointerdown', pointer(1, 'touch', 10, 10, 1));
  surface.dispatch('pointermove', pointer(1, 'touch', 30, 30, 1));
  surface.dispatch('pointerup', pointer(1, 'touch', 30, 30));
  surface.dispatch('pointerdown', pointer(6, 'touch', 10, 10, 1));
  surface.dispatch('pointerdown', pointer(7, 'touch', 20, 20, 1));
  surface.dispatch('pointermove', pointer(6, 'touch', 10, 20, 1));
  surface.dispatch('pointermove', pointer(7, 'touch', 20, 30, 1));
  surface.dispatch('pointerup', pointer(6, 'touch', 10, 20));
  surface.dispatch('pointerup', pointer(7, 'touch', 20, 30));
  surface.dispatch('pointermove', pointer(2, 'pen', 40, 40));
  surface.dispatch('pointerdown', pointer(3, 'pen', 50, 50, 1));
  surface.dispatch('pointermove', pointer(3, 'pen', 60, 50, 1));
  surface.dispatch('pointerup', pointer(3, 'pen', 60, 50));
  surface.dispatch('pointerdown', pointer(4, 'pen', 70, 70, 1));
  surface.dispatch('pointerup', pointer(4, 'pen', 70, 70));
  surface.dispatch('pointerdown', pointer(5, 'pen', 71, 70, 1));
  surface.dispatch('pointerup', pointer(5, 'pen', 71, 70));

  const messages = socket.sent.filter((message) => message.type !== 'auth');
  assert.ok(
    messages.some((message) => message.type === 'pointerMove' && message.pointerType === 'touch'),
    JSON.stringify(messages),
  );
  assert.ok(messages.some((message) => message.type === 'scroll' && message.deltaY > 0));
  assert.ok(!messages.some((message) => message.type === 'click' && message.button === 'left'));
  assert.ok(messages.some((message) => message.type === 'move' && message.pointerType === 'pen'));
  assert.ok(messages.some((message) => message.type === 'pointerDown' && message.pointerType === 'pen'));
  assert.ok(messages.some((message) => message.type === 'click' && message.button === 'right'));
});

test('relative mapping sends movement deltas instead of absolute tablet positions', async () => {
  const elements = createApp('relative');
  const socket = await connectApp(elements);
  const surface = elements['#surface'];

  surface.dispatch('pointerdown', pointer(1, 'touch', 10, 20, 1));
  surface.dispatch('pointermove', pointer(1, 'touch', 20, 30, 1));
  surface.dispatch('pointerup', pointer(1, 'touch', 20, 30));

  const movement = socket.sent.find((message) => message.type === 'pointerMove');
  assert.equal(movement.mappingMode, 'relative');
  assert.ok(Math.abs(movement.deltaX - 0.1) < 1e-12);
  assert.ok(Math.abs(movement.deltaY - 0.1) < 1e-12);
});
