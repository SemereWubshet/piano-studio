import test from 'node:test';
import assert from 'node:assert/strict';
import { installBrowserEnv } from '../helpers/browser-env.js';

installBrowserEnv();
const { parseTunes } = await import('../../js/music-engine.js');

test('parseTunes returns empty array for empty or null input', () => {
    assert.deepEqual(parseTunes(''), []);
    assert.deepEqual(parseTunes(null), []);
    assert.deepEqual(parseTunes(undefined), []);
});

test('parseTunes parses a single ABC tune preserving headers and notes', () => {
    const single = 'X:1\nT:Hot Cross Buns\nM:4/4\nK:C\nE D C2 |]\n';
    const tunes = parseTunes(single);
    assert.equal(tunes.length, 1);
    assert.match(tunes[0], /^X:1/);
    assert.match(tunes[0], /T:Hot Cross Buns/);
});

test('parseTunes splits multi-tune ABC files cleanly on X: headers', () => {
    const multi = [
        '% Leading file comment',
        'X:1',
        'T:First Tune',
        'K:C',
        'C D E F |]',
        '',
        'X: 2',
        'T:Second Tune',
        'K:G',
        'G A B c |]'
    ].join('\n');

    const tunes = parseTunes(multi);
    assert.equal(tunes.length, 3); // leading comment block + 2 tunes
    const titledTunes = tunes.filter(t => /^X:\s*\d+/m.test(t));
    assert.equal(titledTunes.length, 2);
    assert.match(titledTunes[0], /T:First Tune/);
    assert.match(titledTunes[1], /T:Second Tune/);
});
