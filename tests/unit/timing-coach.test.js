import test from 'node:test';
import assert from 'node:assert/strict';
import { installBrowserEnv, createFakeElement } from '../helpers/browser-env.js';

const env = installBrowserEnv();
const { state } = await import('../../js/state.js');
const {
    getActiveSpeedMultiplier,
    computeStepDelayMs,
    setupTimingCoachForScore
} = await import('../../js/timing-coach.js');

test('computeStepDelayMs scales wall-clock step delays inversely with tempo multiplier', () => {
    assert.equal(computeStepDelayMs(600, 1.0), 600);
    assert.equal(computeStepDelayMs(600, 0.5), 1200);
    assert.equal(computeStepDelayMs(600, 2.0), 300);
    assert.equal(computeStepDelayMs(-50, 1.0), 0);
});

test('getActiveSpeedMultiplier prefers live .bpm-pill input and falls back to .abcjs-midi-tempo', () => {
    env.reset();
    state.synthControl = null;

    // Set baseScoreBpm = 100 (4 beats / 2400ms)
    setupTimingCoachForScore({
        millisecondsPerMeasure: () => 2400,
        getBeatsPerMeasure: () => 4,
        noteTimings: []
    });

    const bpmInput = createFakeElement('input');
    bpmInput.value = '50';
    env.setElementBySelector('.bpm-pill input', bpmInput);
    assert.equal(getActiveSpeedMultiplier(), 0.5);

    bpmInput.value = '150';
    assert.equal(getActiveSpeedMultiplier(), 1.5);

    // Fallback to .abcjs-midi-tempo when .bpm-pill input is absent
    env.reset();
    const warpInput = createFakeElement('input');
    warpInput.value = '75';
    env.setElementBySelector('.abcjs-midi-tempo', warpInput);
    assert.equal(getActiveSpeedMultiplier(), 0.75);
});

test('setupTimingCoachForScore hydrates empty midiPitches from setUpAudio() without double-scaling _baseMs', () => {
    env.reset();
    state.synthControl = { isLoaded: false, warp: 50 };

    // Simulate user changing BPM to 50 (half speed) BEFORE setupTimingCoachForScore runs
    const bpmInput = createFakeElement('input');
    bpmInput.value = '50';
    env.setElementBySelector('.bpm-pill input', bpmInput);

    const visualObj = {
        millisecondsPerMeasure: () => 2400, // 4 beats at 100 BPM -> 600ms per beat
        getBeatsPerMeasure: () => 4,
        noteTimings: [
            { type: 'event', milliseconds: 0, midiPitches: [], left: 20, top: 20, width: 10, height: 10 },
            { type: 'event', milliseconds: 600, midiPitches: [], left: 50, top: 20, width: 10, height: 10 }
        ],
        setUpAudio: () => ({
            tracks: [[
                { cmd: 'note', pitch: 60, start: 0 },
                { cmd: 'note', pitch: 62, start: 0.25 }
            ]]
        })
    };

    setupTimingCoachForScore(visualObj);

    // Pitches hydrated from setUpAudio()
    assert.deepEqual(visualObj.noteTimings[0].midiPitches, [{ pitch: 60 }]);
    assert.deepEqual(visualObj.noteTimings[1].midiPitches, [{ pitch: 62 }]);

    // _baseMs must remain 100%-tempo base ms (600), NOT 300!
    assert.equal(visualObj.noteTimings[1]._baseMs, 600);
    assert.equal(computeStepDelayMs(visualObj.noteTimings[1]._baseMs, getActiveSpeedMultiplier()), 1200);
});
