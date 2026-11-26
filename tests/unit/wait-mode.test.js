import test from 'node:test';
import assert from 'node:assert/strict';
import { installBrowserEnv, createFakeElement } from '../helpers/browser-env.js';

const env = installBrowserEnv();
const { state } = await import('../../js/state.js');
const { toggleWaitMode, buildWaitSteps } = await import('../../js/wait-mode.js');

test('buildWaitSteps merges simultaneous multi-voice notes within 15ms and skips rests', () => {
    env.reset();
    const labelEl = createFakeElement('span');
    const toastEl = createFakeElement('div');
    env.setElementById('wait-mode-label', labelEl);
    env.setElementById('studio-toast', toastEl);

    try {
        state.currentVisualObj = {
            millisecondsPerMeasure: () => 2000,
            noteTimings: [
                // Rest (no midiPitches) -> ignored
                { milliseconds: 0, midiPitches: [] },
                // Two simultaneous voices at 100ms and 110ms -> merged into step 1
                { milliseconds: 100, midiPitches: [{ pitch: 60 }], duration: 0.25 },
                { milliseconds: 110, midiPitches: [{ pitch: 48 }], duration: 0.25 },
                // Distinct next step at 600ms -> step 2
                { milliseconds: 600, midiPitches: [64], duration: 0.25 }
            ]
        };

        toggleWaitMode(true);
        assert.equal(state.isWaitMode, true);
        assert.equal(labelEl.textContent, 'Wait: 1/2');

        // Empty visualObj yields Wait: No Notes
        buildWaitSteps(null);
        toggleWaitMode(false);
        state.currentVisualObj = null;
        toggleWaitMode(true);
        assert.equal(labelEl.textContent, 'Wait: No Notes');

        toggleWaitMode(false);
    } finally {
        if (toastEl._hideTimer) clearTimeout(toastEl._hideTimer);
    }
});

test('buildWaitSteps hydrates empty noteTimings.midiPitches from visualObj.setUpAudio()', () => {
    env.reset();
    const labelEl = createFakeElement('span');
    const toastEl = createFakeElement('div');
    env.setElementById('wait-mode-label', labelEl);
    env.setElementById('studio-toast', toastEl);

    try {
        state.currentVisualObj = {
            millisecondsPerMeasure: () => 2000,
            noteTimings: [
                { type: 'event', milliseconds: 0, midiPitches: [] },
                { type: 'event', milliseconds: 500, midiPitches: [] }
            ],
            setUpAudio: () => ({
                tracks: [[
                    { cmd: 'note', pitch: 60, start: 0 },
                    { cmd: 'note', pitch: 64, start: 0 },
                    { cmd: 'note', pitch: 67, start: 0.25 }
                ]]
            })
        };

        toggleWaitMode(true);
        assert.equal(state.isWaitMode, true);
        assert.equal(labelEl.textContent, 'Wait: 1/2');
        toggleWaitMode(false);
    } finally {
        if (toastEl._hideTimer) clearTimeout(toastEl._hideTimer);
    }
});
