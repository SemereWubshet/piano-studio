import test from 'node:test';
import assert from 'node:assert/strict';
import { installBrowserEnv } from '../helpers/browser-env.js';

installBrowserEnv();
const {
    sanitizeExportFilename,
    sanitizeFolderName,
    deduplicateZipEntryName,
    applyBpmToAbc,
    extractTuneDefaultBpm,
    extractNotesFromAudioData,
    encodeWavFromChannels
} = await import('../../js/audio-export.js');

test('sanitizeExportFilename cleans names and enforces extension', () => {
    assert.equal(sanitizeExportFilename('Hot Cross Buns', 'mp3'), 'Hot-Cross-Buns.mp3');
    assert.equal(sanitizeExportFilename('Minuet in G.mp3', 'wav'), 'Minuet-in-G.wav');
    assert.equal(sanitizeExportFilename('Minuet in G.midi', 'mid'), 'Minuet-in-G.mid');
    assert.equal(sanitizeExportFilename('Unit-1.zip', 'zip'), 'Unit-1.zip');
    assert.equal(sanitizeExportFilename('  My / Song?!  ', 'mp3'), 'My-Song.mp3');
    assert.equal(sanitizeExportFilename('', 'mp3'), 'piano-song.mp3');
});

test('applyBpmToAbc updates existing Q: header or inserts one before K:', () => {
    const withQ = 'X:1\nT:Test\nQ:1/4=100\nK:C\nC D E F |]\n';
    assert.match(applyBpmToAbc(withQ, 72), /^Q:1\/4=72$/m);

    const noQ = 'X:1\nT:Test\nM:4/4\nK:C\nC D E F |]\n';
    assert.match(applyBpmToAbc(noQ, 88), /^Q:1\/4=88\nK:C$/m);
});

test('sanitizeFolderName cleans score file names into safe ZIP folder names', () => {
    assert.equal(sanitizeFolderName('Unit-1.abc'), 'Unit-1');
    assert.equal(sanitizeFolderName('My / Favorite Songs.abc'), 'My-Favorite-Songs');
    assert.equal(sanitizeFolderName(''), 'scores');
});

test('deduplicateZipEntryName prevents duplicate filenames inside a zip archive', () => {
    const used = new Set();
    assert.equal(deduplicateZipEntryName('Etude.mp3', used), 'Etude.mp3');
    assert.equal(deduplicateZipEntryName('Etude.mp3', used), 'Etude-2.mp3');
    assert.equal(deduplicateZipEntryName('Etude.mp3', used), 'Etude-3.mp3');
});

test('extractTuneDefaultBpm parses Q: headers and defaults to 100', () => {
    assert.equal(extractTuneDefaultBpm('X:1\nT:Test\nQ:120\nK:C\nC |]\n'), 120);
    assert.equal(extractTuneDefaultBpm('X:1\nT:Test\nQ:1/4=84\nK:C\nC |]\n'), 84);
    assert.equal(extractTuneDefaultBpm('X:1\nT:No Tempo\nK:C\nC |]\n'), 100);
    assert.equal(extractTuneDefaultBpm(''), 100);
});

test('extractNotesFromAudioData scales note timing accurately by BPM', () => {
    const audioData = {
        tracks: [[
            { cmd: 'program', instrument: 0 },
            { cmd: 'note', pitch: 60, start: 0, duration: 0.25, volume: 100 },
            { cmd: 'note', pitch: 64, start: 0.25, duration: 0.25, volume: 90 }
        ]]
    };

    // At 120 BPM in 4/4: 1 measure = 2.0s, 0.25 measure = 0.5s
    const notes120 = extractNotesFromAudioData(audioData, 120, 4);
    assert.equal(notes120.length, 2);
    assert.equal(notes120[0].startSec, 0);
    assert.equal(notes120[0].durationSec, 0.5);
    assert.equal(notes120[1].startSec, 0.5);

    // At 60 BPM in 4/4: 1 measure = 4.0s, 0.25 measure = 1.0s
    const notes60 = extractNotesFromAudioData(audioData, 60, 4);
    assert.equal(notes60[1].startSec, 1.0);
    assert.equal(notes60[1].durationSec, 1.0);
});

test('encodeWavFromChannels produces a valid 16-bit PCM RIFF/WAVE header and payload', () => {
    const left = new Float32Array([0, 0.5, -0.5, 1.0]);
    const right = new Float32Array([0, -0.5, 0.5, -1.0]);
    const wav = encodeWavFromChannels([left, right], 44100);

    // 44-byte header + 4 frames * 2 channels * 2 bytes = 60 bytes
    assert.equal(wav.byteLength, 60);
    assert.equal(String.fromCharCode(...wav.slice(0, 4)), 'RIFF');
    assert.equal(String.fromCharCode(...wav.slice(8, 12)), 'WAVE');
    assert.equal(String.fromCharCode(...wav.slice(12, 16)), 'fmt ');
    assert.equal(String.fromCharCode(...wav.slice(36, 40)), 'data');

    const view = new DataView(wav.buffer);
    assert.equal(view.getUint16(20, true), 1);     // PCM
    assert.equal(view.getUint16(22, true), 2);     // Stereo
    assert.equal(view.getUint32(24, true), 44100); // Sample rate
    assert.equal(view.getUint16(34, true), 16);    // 16-bit
    assert.equal(view.getUint32(40, true), 16);    // Data chunk bytes
});
