import test from 'node:test';
import assert from 'node:assert/strict';
import { installBrowserEnv } from '../helpers/browser-env.js';

const env = installBrowserEnv();
const {
    PIANO_VOICES,
    midiToFrequency,
    getCurrentVoiceId,
    setPianoVoice,
    getIsSustainEnabled,
    setSustainEnabled,
    toggleSustainPedal
} = await import('../../js/piano-synth.js');

test('midiToFrequency returns concert pitch 440 Hz for A4 and octave multiples', () => {
    assert.equal(midiToFrequency(69), 440);
    assert.equal(midiToFrequency(57), 220);
    assert.equal(midiToFrequency(81), 880);
    assert.ok(Math.abs(midiToFrequency(60) - 261.625565) < 0.001);
});

test('PIANO_VOICES lists all 5 expected voices and setPianoVoice persists choice', () => {
    assert.equal(PIANO_VOICES.length, 5);
    assert.equal(getCurrentVoiceId(), 'concert_grand');

    // Use non-sampler voice so preloadSamplers does not attempt network import
    setPianoVoice('upright_warm');
    assert.equal(getCurrentVoiceId(), 'upright_warm');
    assert.equal(env.storage.getItem('piano_studio_piano_voice'), 'upright_warm');
});

test('sustain pedal toggles and persists state', () => {
    setSustainEnabled(false);
    assert.equal(getIsSustainEnabled(), false);
    assert.equal(env.storage.getItem('piano_studio_sustain_enabled'), 'false');

    const toggled = toggleSustainPedal();
    assert.equal(toggled, true);
    assert.equal(getIsSustainEnabled(), true);
    assert.equal(env.storage.getItem('piano_studio_sustain_enabled'), 'true');

    setSustainEnabled(false);
    assert.equal(getIsSustainEnabled(), false);
});
