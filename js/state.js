/**
 * Piano Studio - Central Application State Store
 *
 * Holds shared state variables across components with clean setter helpers.
 */

export const state = {
    scoreFiles: [],
    fileContents: {},       // Cache: fileName -> raw ABC file text
    activeFileName: null,
    activeTuneIndex: 0,
    expandedFiles: new Set(),// Tracks open folder accordions
    zoomLevel: 1.0,
    isFocusMode: false,
    synthControl: null,
    currentVisualObj: null, // Active ABCJS visualObj for timing/wait-mode
    isWaitMode: false,      // Interactive Wait-For-Me practice mode
    isTimingCoach: false,   // Engraved timing accuracy marks on sheet music (default off)
    isRecordingMidi: false, // Live MIDI-to-ABC editor recording
    isSeeking: false,       // Suppresses rapid intermediate key strikes during scrubber jumps
    measureLoop: { startMeasure: null, endMeasure: null }, // 1-based inclusive practice range
    lastFolderSyncTime: "0",
    isShuttingDown: false,
};

export function setActiveFile(fileName, tuneIndex = 0) {
    state.activeFileName = fileName;
    state.activeTuneIndex = tuneIndex;
    state.measureLoop = { startMeasure: null, endMeasure: null };
    if (fileName) {
        state.expandedFiles.add(fileName);
    }
}

export function setMeasureLoop(startMeasure, endMeasure) {
    if (startMeasure == null || endMeasure == null) {
        state.measureLoop = { startMeasure: null, endMeasure: null };
    } else {
        const s = Math.min(startMeasure, endMeasure);
        const e = Math.max(startMeasure, endMeasure);
        state.measureLoop = { startMeasure: s, endMeasure: e };
    }
    return state.measureLoop;
}

export function clearMeasureLoop() {
    state.measureLoop = { startMeasure: null, endMeasure: null };
    return state.measureLoop;
}

export function setZoomLevel(level) {
    state.zoomLevel = Math.max(0.5, Math.min(3.0, +level.toFixed(3)));
    return state.zoomLevel;
}

export function toggleExpandedFile(fileName) {
    if (state.expandedFiles.has(fileName)) {
        state.expandedFiles.delete(fileName);
        return false;
    } else {
        state.expandedFiles.add(fileName);
        return true;
    }
}

