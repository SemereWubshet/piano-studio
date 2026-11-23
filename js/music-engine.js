/**
 * Piano Studio - Music Engine
 *
 * Integrates with ABCJS to render visual sheet music notation and configure audio synthesis.
 */

import { state } from './state.js';
import { getLeadInSeconds, startCountdown, cancelCountdown, getIsCountingDown } from './countdown.js';
import { lightUpKeys, clearLitKeys } from './piano-keyboard.js';
import { refreshWaitModeForNewScore, resetWaitModeToStart, toggleWaitMode } from './wait-mode.js';
import { decorateAudioBar, refreshClockTotal, initProgressBarScrubber } from './audio-bar-ui.js';
import { setupTimingCoachForScore, notifyTimingPlaybackStart, notifyTimingPlaybackEvent, notifyTimingPlaybackStop, notifyTimingPlaybackLoopWrap } from './timing-coach.js';
import { syncSheetZoom } from './focus-controls.js';
import { setupMeasureLoopForScore, getActiveMeasureRange, getEventMeasureNumber } from './measure-loop.js';

let rangeEndTimer = null;
let rangeSeekLock = false;

function stripAbcjsRedFills(root = document.getElementById('paper')) {
    if (!root) return;
    root.querySelectorAll('[fill]').forEach(el => {
        if (el.closest('#timing-overlay-layer') || el.closest('#measure-numbers-layer') || el.closest('#measure-highlight-layer')) return;
        const f = (el.getAttribute('fill') || '').trim().toLowerCase();
        if (f === '#ff0000' || f === '#f00' || f === 'red' || f === 'rgb(255, 0, 0)' || f === 'rgb(255,0,0)') {
            el.removeAttribute('fill');
        }
    });
    root.querySelectorAll('[style]').forEach(el => {
        if (el.closest('#timing-overlay-layer') || el.closest('#measure-numbers-layer') || el.closest('#measure-highlight-layer')) return;
        const sf = (el.style.fill || '').trim().toLowerCase();
        if (sf === '#ff0000' || sf === '#f00' || sf === 'red' || sf === 'rgb(255, 0, 0)' || sf === 'rgb(255,0,0)') {
            el.style.fill = '';
        }
    });
}

function clearSelectedNotes() {
    document.querySelectorAll('.abcjs-note_selected').forEach(el => el.classList.remove('abcjs-note_selected'));
    stripAbcjsRedFills();
}

function attachPaperNoteToggle(paperEl) {
    if (!paperEl || paperEl.dataset.noteToggleAttached) return;
    paperEl.dataset.noteToggleAttached = 'true';

    let noteSelectedBeforeClick = null;

    const recordPreClickState = (e) => {
        const noteEl = e.target?.closest?.('.abcjs-note, .abcjs-rest, [data-index]');
        if (noteEl && noteEl.classList.contains('abcjs-note_selected')) {
            noteSelectedBeforeClick = noteEl;
        } else {
            noteSelectedBeforeClick = null;
        }
    };

    paperEl.addEventListener('mousedown', recordPreClickState, true);
    paperEl.addEventListener('touchstart', recordPreClickState, { capture: true, passive: true });

    paperEl.addEventListener('click', (e) => {
        const clickedNote = e.target?.closest?.('.abcjs-note, .abcjs-rest, [data-index]');
        const wasSameSelected = !!(clickedNote && noteSelectedBeforeClick === clickedNote);
        noteSelectedBeforeClick = null;

        setTimeout(() => {
            if (wasSameSelected) {
                clearSelectedNotes();
            } else {
                // Clean up any red fill ABCJS may have left on previously clicked or newly clicked notes
                stripAbcjsRedFills(paperEl);
            }
        }, 0);
    });
}

function clearRangeEndTimer() {
    if (rangeEndTimer) {
        clearTimeout(rangeEndTimer);
        rangeEndTimer = null;
    }
}

function isLoopEnabled() {
    return !!document.querySelector('.abcjs-midi-loop.abcjs-pushed');
}

function seekSynthToFraction(fraction) {
    if (!state.synthControl) return;
    const clamped = Math.max(0, Math.min(0.999, fraction || 0));
    try {
        state.synthControl.seek(clamped);
    } catch (err) {
        try { state.synthControl.seek(clamped, 'percent'); } catch (err2) {}
    }
}

function scheduleDeferredRangeSeek(fraction) {
    if (rangeSeekLock) return;
    rangeSeekLock = true;
    setTimeout(() => {
        rangeSeekLock = false;
        if (state.synthControl && !state.isSeeking) {
            seekSynthToFraction(fraction);
        }
    }, 0);
}

function handleMeasureRangeEnd(range) {
    clearRangeEndTimer();
    if (!state.synthControl || !range || rangeSeekLock) return;

    clearLitKeys();
    clearSelectedNotes();

    if (isLoopEnabled()) {
        notifyTimingPlaybackLoopWrap(range.startMs);
        scheduleDeferredRangeSeek(range.startFraction);
    } else {
        rangeSeekLock = true;
        setTimeout(() => {
            rangeSeekLock = false;
            if (!state.synthControl) return;
            try { state.synthControl.pause(); } catch (err) {}
            notifyTimingPlaybackStop(false);
            const playBtnEl = document.querySelector('.abcjs-midi-start');
            if (playBtnEl) playBtnEl.classList.remove('abcjs-pushed');
            seekSynthToFraction(range.startFraction);
        }, 0);
    }
}

export function parseTunes(abcText) {
    if (!abcText) return [];
    return abcText.split(/(?=^X:\s*\d+)/m).filter(t => t.trim().length > 0);
}

export function renderMusicScore(paperElementId = 'paper') {
    clearRangeEndTimer();
    rangeSeekLock = false;
    cancelCountdown();
    clearLitKeys();

    if (state.synthControl) {
        try {
            state.synthControl.pause();
            if (typeof state.synthControl.disable === 'function') {
                state.synthControl.disable(true);
            }
        } catch (e) {
            // Ignore cleanup errors
        }
        state.synthControl = null;
    }

    const paperEl = document.getElementById(paperElementId);
    if (paperEl) {
        paperEl.innerHTML = '';
        attachPaperNoteToggle(paperEl);
    }

    const allTunes = parseTunes(state.fileContents[state.activeFileName] || "");
    const currentTuneAbc = allTunes[state.activeTuneIndex] || "";

    const visualObjs = ABCJS.renderAbc(paperElementId, currentTuneAbc, {
        responsive: "resize",
        add_classes: true,
        staffwidth: 760
    });

    syncSheetZoom();

    state.currentVisualObj = visualObjs[0] || null;

    if (ABCJS.synth.supportsAudio() && visualObjs.length > 0) {
        setupAudioController(visualObjs[0]);
    } else {
        refreshWaitModeForNewScore(state.currentVisualObj);
        setupTimingCoachForScore(state.currentVisualObj);
        setupMeasureLoopForScore(state.currentVisualObj);
    }

    return currentTuneAbc;
}

export function setupAudioController(visualObj) {
    const audioControlsEl = document.getElementById('midi-audio-controls');
    if (!audioControlsEl) return;
    audioControlsEl.innerHTML = '';

    state.synthControl = new ABCJS.synth.SynthController();

    const cursorControl = {
        onStart: () => {
            clearRangeEndTimer();
            clearSelectedNotes();
            notifyTimingPlaybackStart();
        },
        onEvent: (ev) => {
            clearRangeEndTimer();
            const activeRange = getActiveMeasureRange();
            const evMeasure = getEventMeasureNumber(ev);
            const warpInput = document.querySelector('.abcjs-midi-tempo');
            const warpPercent = warpInput ? (parseFloat(warpInput.value) || 100) : 100;
            const speedMultiplier = Math.max(0.1, warpPercent / 100);
            const baseMsPerMeasure = (visualObj && typeof visualObj.millisecondsPerMeasure === 'function')
                ? (visualObj.millisecondsPerMeasure() || 2000)
                : 2000;
            const msPerMeasure = baseMsPerMeasure / speedMultiplier;

            let eventDurationMs = null;
            if (ev && typeof ev.duration === 'number' && ev.duration > 0) {
                eventDurationMs = ev.duration <= 4.0
                    ? ev.duration * msPerMeasure
                    : ev.duration / speedMultiplier;
            }

            if (activeRange && !state.isSeeking && evMeasure !== null) {
                if (evMeasure < activeRange.startMeasure) {
                    // Playhead started before the selected range (e.g. initial play or after tempo change): jump immediately
                    scheduleDeferredRangeSeek(activeRange.startFraction);
                    return;
                }
                if (evMeasure > activeRange.endMeasure) {
                    // Playhead reached beat 1 of the measure after endMeasure:
                    // all notes in endMeasure have finished their full musical duration.
                    handleMeasureRangeEnd(activeRange);
                    return;
                }
            }

            notifyTimingPlaybackEvent(ev);
            clearSelectedNotes();
            if (ev && ev.elements) {
                ev.elements.forEach(noteArray => {
                    noteArray.forEach(svgNode => svgNode.classList.add('abcjs-note_selected'));
                });
            }

            // Suppress intermediate key strikes while user is seeking/scrubbing
            if (state.isSeeking) {
                clearLitKeys();
                return;
            }

            // Light up piano keys with duration, warp (speed %), and re-strike support
            if (ev && ev.midiPitches && ev.midiPitches.length > 0) {
                lightUpKeys(ev.midiPitches, {
                    msPerMeasure,
                    eventDurationMs
                });
            } else {
                clearLitKeys();
            }
        },
        onFinished: () => {
            clearRangeEndTimer();
            const activeRange = getActiveMeasureRange();
            if (activeRange && isLoopEnabled() && state.synthControl) {
                notifyTimingPlaybackLoopWrap(activeRange.startMs);
                scheduleDeferredRangeSeek(activeRange.startFraction);
                setTimeout(() => {
                    try { state.synthControl?.play(); } catch (err) {}
                }, 10);
                return;
            }
            notifyTimingPlaybackStop(false);
            clearSelectedNotes();
            clearLitKeys();
            if (activeRange) {
                scheduleDeferredRangeSeek(activeRange.startFraction);
            }
        }
    };

    state.synthControl.load("#midi-audio-controls", cursorControl, {
        displayLoop: true,
        displayRestart: true,
        displayPlay: true,
        displayProgress: true,
        displayWarp: true,
        chordsOff: true
    });

    // Add keyboard shortcut tooltips to the ABCJS generated buttons
    const playBtn = audioControlsEl.querySelector('.abcjs-midi-start');
    if (playBtn) playBtn.title = "Play / Pause (P)";
    const loopBtn = audioControlsEl.querySelector('.abcjs-midi-loop');
    if (loopBtn) loopBtn.title = "Toggle Loop / Repeat (R)";
    
    // Rewind button: Rewinds to start AND pauses playback so it waits at beginning
    const resetBtn = audioControlsEl.querySelector('.abcjs-midi-reset');
    if (resetBtn && !resetBtn.dataset.rewindHooked) {
        resetBtn.dataset.rewindHooked = "true";
        resetBtn.title = "Rewind";
        resetBtn.addEventListener('click', (e) => {
            // Prevent ABCJS default restart which loops/continues playback if currently playing
            e.preventDefault();
            e.stopImmediatePropagation();

            clearRangeEndTimer();
            rangeSeekLock = false;
            cancelCountdown();
            notifyTimingPlaybackStop(true);

            const activeRange = getActiveMeasureRange();
            const targetFraction = activeRange ? activeRange.startFraction : 0;

            if (state.synthControl) {
                try { state.synthControl.pause(); } catch (err) {}
                seekSynthToFraction(targetFraction);
            }

            clearLitKeys();
            clearSelectedNotes();

            const playBtnEl = audioControlsEl.querySelector('.abcjs-midi-start');
            if (playBtnEl) playBtnEl.classList.remove('abcjs-pushed');

            const clock = document.querySelector('.abcjs-midi-clock');
            if (clock) clock.textContent = '0:00';

            const indicator = document.querySelector('.abcjs-midi-progress-indicator');
            if (indicator) indicator.style.left = '0%';

            if (state.isWaitMode) {
                resetWaitModeToStart();
            }
        }, true); // Capture phase intercepts before ABCJS's default handler
    }

    // Cosmetic extras (BPM pill, lead-in placement, total time) - no ABCJS nodes are moved
    decorateAudioBar(audioControlsEl, visualObj);

    // Load tune into SynthController with chordsOff: true so no phantom chord tracks play
    state.synthControl.setTune(visualObj, false, { chordsOff: true, program: 0 }).then(() => {
        attachPlayLeadInHook(audioControlsEl);
        initProgressBarScrubber(audioControlsEl);
        refreshWaitModeForNewScore(visualObj);
        setupTimingCoachForScore(visualObj);
        setupMeasureLoopForScore(visualObj);
        refreshClockTotal();
    }).catch(err => {
        console.warn('Synth setTune warning:', err);
    });
}

/**
 * Intercepts the ABCJS Play button click to trigger the lead-in countdown.
 */
function attachPlayLeadInHook(container) {
    const playBtn = container.querySelector('.abcjs-midi-start');
    if (!playBtn || playBtn.dataset.leadinAttached) return;

    playBtn.dataset.leadinAttached = "true";

    playBtn.addEventListener('click', (event) => {
        // Exit Wait Mode if the user hits automated Play
        if (state.isWaitMode) {
            toggleWaitMode(false);
        }

        // If clicking while counting down, cancel it
        if (getIsCountingDown()) {
            event.preventDefault();
            event.stopImmediatePropagation();
            cancelCountdown();
            return;
        }

        const leadIn = getLeadInSeconds();
        // Only trigger countdown if the synthesizer is not currently playing and countdown > 0
        const isCurrentlyPlaying = playBtn.classList.contains('abcjs-pushed');
        if (isCurrentlyPlaying) {
            clearRangeEndTimer();
            return;
        }

        clearSelectedNotes();

        if (leadIn > 0) {
            // Prevent immediate play
            event.preventDefault();
            event.stopImmediatePropagation();

            startCountdown(() => {
                if (state.synthControl) {
                    state.synthControl.play();
                }
            });
        }
    }, true); // Use capture phase so we intercept before ABCJS internal listener
}

