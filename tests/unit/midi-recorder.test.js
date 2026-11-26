import test from 'node:test';
import assert from 'node:assert/strict';
import { installBrowserEnv } from '../helpers/browser-env.js';

installBrowserEnv();
const { midiToAbcPitch } = await import('../../js/midi-recorder.js');

test('midiToAbcPitch converts middle and bass octaves accurately', () => {
    assert.equal(midiToAbcPitch(60), 'C');    // C4
    assert.equal(midiToAbcPitch(61), '^C');   // C#4
    assert.equal(midiToAbcPitch(69), 'A');    // A4
    assert.equal(midiToAbcPitch(48), 'C,');   // C3
    assert.equal(midiToAbcPitch(36), 'C,,');  // C2
    assert.equal(midiToAbcPitch(21), 'A,,,,'); // A0
});

test('midiToAbcPitch converts treble octaves accurately', () => {
    assert.equal(midiToAbcPitch(72), 'c');     // C5
    assert.equal(midiToAbcPitch(73), '^c');    // C#5
    assert.equal(midiToAbcPitch(84), "c'");    // C6
    assert.equal(midiToAbcPitch(96), "c''");   // C7
    assert.equal(midiToAbcPitch(108), "c'''"); // C8
});
