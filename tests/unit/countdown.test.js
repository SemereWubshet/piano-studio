import test from 'node:test';
import assert from 'node:assert/strict';
import { installBrowserEnv, createFakeElement } from '../helpers/browser-env.js';

const env = installBrowserEnv();
const {
    getLeadInSeconds,
    setLeadInSeconds,
    getIsCountingDown,
    startCountdown,
    cancelCountdown
} = await import('../../js/countdown.js');

test('setLeadInSeconds clamps to [0, 30] and handles invalid input', () => {
    setLeadInSeconds(5);
    assert.equal(getLeadInSeconds(), 5);
    assert.equal(env.storage.getItem('piano_studio_lead_in_seconds'), '5');

    setLeadInSeconds(-4);
    assert.equal(getLeadInSeconds(), 0);

    setLeadInSeconds(99);
    assert.equal(getLeadInSeconds(), 30);

    setLeadInSeconds('abc');
    assert.equal(getLeadInSeconds(), 0);
});

test('startCountdown with 0 seconds invokes callback synchronously without counting state', () => {
    env.reset();
    setLeadInSeconds(0);
    let called = false;

    startCountdown(() => {
        called = true;
    });

    assert.equal(called, true);
    assert.equal(getIsCountingDown(), false);
});

test('startCountdown enters counting state and cancelCountdown stops cleanly', () => {
    env.reset();
    const container = createFakeElement('div');
    const input = createFakeElement('input');
    env.setElementById('lead-in-container', container);
    env.setElementById('lead-in-input', input);

    setLeadInSeconds(3);
    let completed = false;
    startCountdown(() => {
        completed = true;
    });

    assert.equal(getIsCountingDown(), true);
    assert.equal(container.classList.contains('is-counting'), true);
    assert.equal(input.value, 3);

    cancelCountdown();
    assert.equal(getIsCountingDown(), false);
    assert.equal(container.classList.contains('is-counting'), false);
    assert.equal(input.value, 3);
    assert.equal(completed, false);
});
