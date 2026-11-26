import test from 'node:test';
import assert from 'node:assert/strict';
import {
    state,
    setActiveFile,
    setMeasureLoop,
    clearMeasureLoop,
    setZoomLevel,
    toggleExpandedFile
} from '../../js/state.js';

test('setActiveFile updates active file, tune index, expands file, and resets measure loop', () => {
    setMeasureLoop(2, 5);
    setActiveFile('Unit-1.abc', 3);

    assert.equal(state.activeFileName, 'Unit-1.abc');
    assert.equal(state.activeTuneIndex, 3);
    assert.equal(state.expandedFiles.has('Unit-1.abc'), true);
    assert.deepEqual(state.measureLoop, { startMeasure: null, endMeasure: null });
});

test('setMeasureLoop normalizes reversed start/end and clears on nullish input', () => {
    const normalized = setMeasureLoop(8, 3);
    assert.deepEqual(normalized, { startMeasure: 3, endMeasure: 8 });
    assert.deepEqual(state.measureLoop, { startMeasure: 3, endMeasure: 8 });

    const cleared = setMeasureLoop(null, 4);
    assert.deepEqual(cleared, { startMeasure: null, endMeasure: null });

    setMeasureLoop(1, 2);
    assert.deepEqual(clearMeasureLoop(), { startMeasure: null, endMeasure: null });
});

test('setZoomLevel clamps within [0.5, 3.0] and rounds to 3 decimals', () => {
    assert.equal(setZoomLevel(0.1), 0.5);
    assert.equal(setZoomLevel(5.5), 3.0);
    assert.equal(setZoomLevel(1.23456), 1.235);
    assert.equal(state.zoomLevel, 1.235);
    setZoomLevel(1.0);
});

test('toggleExpandedFile adds and removes file from expandedFiles Set', () => {
    state.expandedFiles.delete('sample.abc');
    assert.equal(toggleExpandedFile('sample.abc'), true);
    assert.equal(state.expandedFiles.has('sample.abc'), true);

    assert.equal(toggleExpandedFile('sample.abc'), false);
    assert.equal(state.expandedFiles.has('sample.abc'), false);
});
