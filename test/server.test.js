'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createPairingCode, isValidInput } = require('../server');

test('creates six-character pairing codes', () => {
  assert.match(createPairingCode(), /^[A-HJ-NP-Z2-9]{6}$/);
});

test('accepts pen input at the tablet surface boundaries', () => {
  assert.equal(isValidInput({
    type: 'pointerDown',
    pointerType: 'pen',
    mappingMode: 'absolute',
    x: 0,
    y: 1,
    deltaX: 0,
    deltaY: 0,
    pressure: 0.5,
  }), true);
});

test('accepts finger movement without turning it into a click', () => {
  assert.equal(isValidInput({
    type: 'pointerMove',
    pointerType: 'touch',
    mappingMode: 'relative',
    x: 0.4,
    y: 0.6,
    deltaX: 0.1,
    deltaY: 0.2,
    pressure: 0,
  }), true);
});

test('accepts normalized two-finger scroll deltas', () => {
  assert.equal(isValidInput({ type: 'scroll', deltaY: 0.02 }), true);
  assert.equal(isValidInput({ type: 'scroll', deltaY: 1.1 }), false);
});

test('accepts left and right click commands', () => {
  assert.equal(isValidInput({ type: 'click', button: 'left' }), true);
  assert.equal(isValidInput({ type: 'click', button: 'right' }), true);
});

test('rejects invalid coordinates, pressure, and click buttons', () => {
  const base = {
    type: 'pointerMove',
    pointerType: 'pen',
    mappingMode: 'absolute',
    x: 0.5,
    y: 0.5,
    deltaX: 0,
    deltaY: 0,
    pressure: 0.5,
  };
  assert.equal(isValidInput({ ...base, x: 1.1 }), false);
  assert.equal(isValidInput({ ...base, pressure: -0.1 }), false);
  assert.equal(isValidInput({ type: 'click', button: 'middle' }), false);
});
