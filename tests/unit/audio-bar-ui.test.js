import test from 'node:test';
import assert from 'node:assert/strict';
import { installBrowserEnv, createFakeElement } from '../helpers/browser-env.js';

const env = installBrowserEnv();
const { state } = await import('../../js/state.js');
const { formatTime, getBaseBpm, refreshClockTotal } = await import('../../js/audio-bar-ui.js');

test('formatTime formats seconds as M:SS and handles edge cases', () => {
    assert.equal(formatTime(0), '0:00');
    assert.equal(formatTime(5), '0:05');
    assert.equal(formatTime(65), '1:05');
    assert.equal(formatTime(125.4), '2:05');
    assert.equal(formatTime(-10), '0:00');
    assert.equal(formatTime(null), '0:00');
});

test('getBaseBpm computes BPM from visualObj timing or falls back to 100', () => {
    const visual100 = {
        millisecondsPerMeasure: () => 2400,
        getBeatsPerMeasure: () => 4
    };
    assert.equal(getBaseBpm(visual100), 100);

    const visual120 = {
        millisecondsPerMeasure: () => 1500,
        getBeatsPerMeasure: () => 3
    };
    assert.equal(getBaseBpm(visual120), 120);

    assert.equal(getBaseBpm(null), 100);
    assert.equal(getBaseBpm({ millisecondsPerMeasure: () => 0, getBeatsPerMeasure: () => 4 }), 100);
});

test('refreshClockTotal writes formatted duration onto .abcjs-midi-clock dataset.total', () => {
    env.reset();
    const clock = createFakeElement('span');
    env.setElementBySelector('.abcjs-midi-clock', clock);

    state.synthControl = { midiBuffer: { duration: 32 } };
    refreshClockTotal();

    assert.equal(clock.textContent, '0:00');
    assert.equal(clock.dataset.total, '0:32');

    state.synthControl = null;
});
