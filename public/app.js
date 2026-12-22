'use strict';

const statusElement = document.querySelector('#status');
const form = document.querySelector('#connect-form');
const codeInput = document.querySelector('#pairing-code');
const surface = document.querySelector('#surface');
const mappingModeSelect = document.querySelector('#mapping-mode');
const hint = document.querySelector('#hint');
const pressureLabel = document.querySelector('#pressure');
const clickButtons = [
  document.querySelector('#left-click'),
  document.querySelector('#right-click'),
];
const doubleTapInterval = 350;
const doubleTapDistance = 32;
const strokeStartDistance = 5;

let connection;
let connected = false;
let activeStylus = null;
let pendingStylusTap = null;
let touchGesture = null;
let lastScrollY = null;
const activeTouches = new Map();
const pointerPositions = new Map();

function setConnected(value, text) {
  if (value && !connected) {
    activeTouches.clear();
    pointerPositions.clear();
    touchGesture = null;
    lastScrollY = null;
  }
  connected = value;
  statusElement.textContent = text;
  clickButtons.forEach((button) => {
    button.disabled = !value;
  });
  hint.hidden = value;
  if (!value) {
    pressureLabel.textContent = 'Tryck: --';
    if (activeStylus) clearTimeout(activeStylus.timer);
    if (pendingStylusTap) clearTimeout(pendingStylusTap.timer);
    activeStylus = null;
    pendingStylusTap = null;
    touchGesture = null;
    lastScrollY = null;
    activeTouches.clear();
    pointerPositions.clear();
  }
}

function send(message) {
  if (connected && connection && connection.readyState === WebSocket.OPEN) {
    connection.send(JSON.stringify(message));
  }
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  if (connection) connection.close();

  const code = codeInput.value.trim();
  if (!code) return;

  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  connection = new WebSocket(`${protocol}//${window.location.host}/ws`);
  setConnected(false, 'Ansluter…');

  connection.addEventListener('open', () => {
    connection.send(JSON.stringify({ type: 'auth', code }));
  });
  connection.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.type === 'ready') {
      setConnected(true, 'Ansluten');
      codeInput.value = '';
      form.hidden = true;
    }
  });
  connection.addEventListener('close', (event) => {
    const message = event.reason === 'Incorrect pairing code'
      ? 'Fel parkopplingskod'
      : 'Frånkopplad';
    setConnected(false, message);
    form.hidden = false;
  });
  connection.addEventListener('error', () => {
    setConnected(false, 'Anslutningen misslyckades');
  });
});

for (const [index, button] of clickButtons.entries()) {
  button.addEventListener('click', () => {
    send({ type: 'click', button: index === 0 ? 'left' : 'right' });
  });
}

mappingModeSelect.addEventListener('change', () => pointerPositions.clear());
surface.addEventListener('contextmenu', (event) => event.preventDefault());

surface.addEventListener('pointerdown', (event) => {
  if (!connected || event.target.closest('.toolbar')) return;
  event.preventDefault();
  surface.setPointerCapture(event.pointerId);

  if (event.pointerType === 'pen') {
    const point = pointerPoint(event);
    sendPointerPoint('move', point);

    let isDoubleTapCandidate = false;
    if (pendingStylusTap) {
      const age = Date.now() - pendingStylusTap.time;
      isDoubleTapCandidate = age <= doubleTapInterval &&
        distance(pendingStylusTap.point, point) <= doubleTapDistance;
      if (isDoubleTapCandidate) {
        clearTimeout(pendingStylusTap.timer);
      } else {
        flushPendingStylusTap();
      }
    }

    const contact = {
      pointerId: event.pointerId,
      point,
      started: false,
      isDoubleTapCandidate,
      timer: null,
    };
    contact.timer = setTimeout(() => startStylusStroke(contact), 180);
    activeStylus = contact;
    return;
  }

  beginTouch(event);
});

surface.addEventListener('pointermove', (event) => {
  if (!connected) return;
  event.preventDefault();

  if (event.pointerType === 'pen') {
    const point = pointerPoint(event);
    if (activeStylus && activeStylus.pointerId === event.pointerId) {
      if (!activeStylus.started && distance(activeStylus.point, point) >= strokeStartDistance) {
        startStylusStroke(activeStylus);
      }
      sendPointerPoint(activeStylus.started ? 'pointerMove' : 'move', point);
      return;
    }

    if (event.buttons === 0) {
      sendPointerPoint('move', point);
    }
    return;
  }

  if (surface.hasPointerCapture(event.pointerId)) moveTouch(event);
});

surface.addEventListener('pointerup', (event) => {
  if (!surface.hasPointerCapture(event.pointerId)) return;
  event.preventDefault();
  if (event.pointerType === 'pen' &&
      activeStylus &&
      activeStylus.pointerId === event.pointerId) {
    const contact = activeStylus;
    clearTimeout(contact.timer);
    const point = pointerPoint(event);
    sendPointerPoint('move', point);
    if (contact.started) {
      sendPointerPoint('pointerUp', point);
    } else {
      finishStylusTap(contact, point);
    }
    activeStylus = null;
  } else {
    endTouch(event, false);
  }
  surface.releasePointerCapture(event.pointerId);
});

surface.addEventListener('pointercancel', (event) => {
  if (!surface.hasPointerCapture(event.pointerId)) return;
  if (activeStylus && activeStylus.pointerId === event.pointerId) {
    clearTimeout(activeStylus.timer);
    if (activeStylus.started) {
      sendPointer('pointerUp', event);
    } else if (activeStylus.isDoubleTapCandidate) {
      flushPendingStylusTap();
    }
    activeStylus = null;
  } else {
    endTouch(event, true);
  }
  surface.releasePointerCapture(event.pointerId);
});

surface.addEventListener('lostpointercapture', (event) => {
  if (!activeStylus || activeStylus.pointerId !== event.pointerId) return;
  clearTimeout(activeStylus.timer);
  if (activeStylus.started) {
    sendPointer('pointerUp', event);
  } else if (activeStylus.isDoubleTapCandidate) {
    flushPendingStylusTap();
  }
  activeStylus = null;
});

function sendPointer(type, event) {
  sendPointerPoint(type, pointerPoint(event));
}

function pointerPoint(event) {
  const bounds = surface.getBoundingClientRect();
  const pointerType = event.pointerType === 'pen' ? 'pen' : 'touch';
  return {
    pointerId: event.pointerId,
    pointerType,
    x: Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width)),
    y: Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height)),
    pressure: pointerType === 'pen' ? event.pressure : 0,
    clientX: event.clientX,
    clientY: event.clientY,
  };
}

function sendPointerPoint(type, point) {
  if (point.pointerType === 'pen') {
    pressureLabel.textContent = `Tryck: ${Math.round(point.pressure * 100)} %`;
  }

  const previous = type === 'pointerDown' ? null : pointerPositions.get(point.pointerId);
  const deltaX = previous ? point.x - previous.x : 0;
  const deltaY = previous ? point.y - previous.y : 0;
  if (type === 'pointerUp') {
    pointerPositions.delete(point.pointerId);
  } else {
    pointerPositions.set(point.pointerId, point);
  }

  send({
    type,
    pointerType: point.pointerType,
    mappingMode: mappingModeSelect.value,
    x: point.x,
    y: point.y,
    deltaX,
    deltaY,
    pressure: point.pressure,
  });
}

function beginTouch(event) {
  const point = pointerPoint(event);
  activeTouches.set(event.pointerId, point);

  if (activeTouches.size === 1 && touchGesture === null) {
    touchGesture = 'pointer';
    sendPointerPoint('pointerDown', point);
    return;
  }

  if (activeTouches.size >= 2 && touchGesture !== 'scroll') {
    touchGesture = 'scroll';
    lastScrollY = activeTouches.size === 2 ? touchCentroidY() : null;
    for (const pointerId of activeTouches.keys()) {
      pointerPositions.delete(pointerId);
    }
  }
}

function moveTouch(event) {
  if (!activeTouches.has(event.pointerId)) return;
  const point = pointerPoint(event);
  activeTouches.set(event.pointerId, point);

  if (touchGesture === 'pointer' && activeTouches.size === 1) {
    sendPointerPoint('pointerMove', point);
  } else if (touchGesture === 'scroll' && activeTouches.size === 2) {
    scrollWithTouches();
  }
}

function endTouch(event, canceled) {
  if (!activeTouches.has(event.pointerId)) return;
  const point = pointerPoint(event);

  if (!canceled && touchGesture === 'pointer' && activeTouches.size === 1) {
    sendPointerPoint('pointerUp', point);
  } else if (!canceled && touchGesture === 'scroll' && activeTouches.size === 2) {
    activeTouches.set(event.pointerId, point);
    scrollWithTouches();
  }

  activeTouches.delete(event.pointerId);
  pointerPositions.delete(event.pointerId);

  if (activeTouches.size === 0) {
    touchGesture = null;
    lastScrollY = null;
  } else if (touchGesture === 'scroll') {
    lastScrollY = activeTouches.size === 2 ? touchCentroidY() : null;
  }
}

function scrollWithTouches() {
  const centerY = touchCentroidY();
  if (lastScrollY !== null) {
    const height = Math.max(1, surface.getBoundingClientRect().height);
    const deltaY = (centerY - lastScrollY) / height;
    if (deltaY !== 0) send({ type: 'scroll', deltaY });
  }
  lastScrollY = centerY;
}

function touchCentroidY() {
  let total = 0;
  for (const point of activeTouches.values()) {
    total += point.clientY;
  }
  return total / activeTouches.size;
}

function startStylusStroke(contact) {
  if (activeStylus !== contact || contact.started) return;
  clearTimeout(contact.timer);
  flushPendingStylusTap();
  contact.started = true;
  sendPointerPoint('pointerDown', contact.point);
}

function finishStylusTap(contact, point) {
  if (contact.isDoubleTapCandidate && pendingStylusTap) {
    clearTimeout(pendingStylusTap.timer);
    pendingStylusTap = null;
    send({ type: 'click', button: 'right' });
    return;
  }

  if (pendingStylusTap) flushPendingStylusTap();
  const tap = { point, time: Date.now(), timer: null };
  tap.timer = setTimeout(() => {
    if (pendingStylusTap !== tap) return;
    pendingStylusTap = null;
    send({ type: 'click', button: 'left' });
  }, doubleTapInterval);
  pendingStylusTap = tap;
}

function flushPendingStylusTap() {
  if (!pendingStylusTap) return;
  clearTimeout(pendingStylusTap.timer);
  pendingStylusTap = null;
  send({ type: 'click', button: 'left' });
}

function distance(first, second) {
  return Math.hypot(first.clientX - second.clientX, first.clientY - second.clientY);
}
