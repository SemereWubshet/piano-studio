/**
 * Piano Studio - Interactive "Wait-For-Me" Practice Mode
 *
 * Pauses automated playback and steps through the sheet music note-by-note
 * (and chord-by-chord), waiting for the user to play the correct MIDI keys
 * before advancing to the next musical event.
 */

import { state } from './state.js';
import { subscribeMidiEvents, showStudioToast } from './midi-engine.js';
import { renderWaitModeKeyTargets, flashWrongMidiKey, clearLitKeys, togglePianoTray } from './piano-keyboard.js';
import { getActiveMeasureRange, subscribeMeasureLoopChange } from './measure-loop.js';
import { notifyTimingPlaybackStop } from './timing-coach.js';

let waitSteps = [];
let currentStepIndex = 0;
let satisfiedPitches = new Set();
let advanceTimer = null;
let currentStepStartTime = null;

function getActiveSpeedMultiplier() {
    const warpInput = document.querySelector('.abcjs-midi-tempo');
    const warpPercent = warpInput ? (parseFloat(warpInput.value) || 100) : 100;
    return Math.max(0.1, warpPercent / 100);
}

/**
 * Extracts chronological playable note/chord steps from the active ABCJS visualObj.
 */
export function buildWaitSteps(visualObj) {
    waitSteps = [];
    currentStepIndex = 0;
    satisfiedPitches.clear();
    currentStepStartTime = null;

    if (!visualObj) return;

    let rawTimings = visualObj.noteTimings;
    if ((!rawTimings || rawTimings.length === 0) && window.ABCJS && ABCJS.TimingCallbacks) {
        try {
            const tc = new ABCJS.TimingCallbacks(visualObj, { eventCallback: () => {} });
            rawTimings = tc.noteTimings;
        } catch (e) {
            console.warn('Could not build TimingCallbacks for Wait Mode:', e);
        }
    }

    if (!rawTimings || rawTimings.length === 0) return;

    // Fallback: abcjs SynthController.setTune(visualObj, false) defers midiBuffer init until first play,
    // leaving noteTimings[].midiPitches empty. Hydrate pitches from setUpAudio() so Wait Mode works immediately.
    const hasPopulatedPitches = rawTimings.some(ev => ev && ev.midiPitches && ev.midiPitches.length > 0);
    if (!hasPopulatedPitches && typeof visualObj.setUpAudio === 'function') {
        try {
            const audioData = visualObj.setUpAudio();
            const tracks = audioData?.tracks || [];
            const noteGroups = new Map();
            for (const track of tracks) {
                for (const item of track) {
                    if (item && item.cmd === 'note' && typeof item.pitch === 'number') {
                        const bucket = Math.round((item.start || 0) * 10000);
                        if (!noteGroups.has(bucket)) noteGroups.set(bucket, []);
                        noteGroups.get(bucket).push(item.pitch);
                    }
                }
            }
            const sortedBuckets = Array.from(noteGroups.keys()).sort((a, b) => a - b);
            const eventTimings = rawTimings.filter(ev => ev && ev.type === 'event');
            const limit = Math.min(sortedBuckets.length, eventTimings.length);
            for (let i = 0; i < limit; i++) {
                const pitches = noteGroups.get(sortedBuckets[i]);
                if (pitches && pitches.length > 0) {
                    eventTimings[i].midiPitches = pitches.map(pitch => ({ pitch }));
                }
            }
        } catch (e) {
            console.warn('Could not hydrate Wait Mode pitches from setUpAudio:', e);
        }
    }

    const baseMsPerMeasure = (visualObj && typeof visualObj.millisecondsPerMeasure === 'function')
        ? visualObj.millisecondsPerMeasure()
        : 2000;

    rawTimings.forEach((ev, idx) => {
        if (!ev || !ev.midiPitches || ev.midiPitches.length === 0) return;

        const pitches = [];
        ev.midiPitches.forEach(p => {
            const midiNum = typeof p === 'object' ? (p.pitch ?? p.midi) : p;
            if (typeof midiNum === 'number') pitches.push(midiNum);
        });

        if (pitches.length === 0) return;

        if (typeof ev._baseMs !== 'number') {
            const currentSpeed = getActiveSpeedMultiplier();
            ev._baseMs = (ev.milliseconds ?? 0) * currentSpeed;
        }
        const timeMs = ev._baseMs;
        const lastStep = waitSteps[waitSteps.length - 1];

        // Determine step duration: duration in measures or milliseconds between events
        let durationFraction = (typeof ev.duration === 'number' && ev.duration > 0) ? ev.duration : null;

        // Merge simultaneous multi-voice events (within 15ms) into one combined step
        if (lastStep && Math.abs(lastStep.timeMs - timeMs) <= 15) {
            pitches.forEach(p => lastStep.pitches.add(p));
            if (ev.elements) {
                ev.elements.forEach(arr => lastStep.elements.push(arr));
            }
            if (durationFraction && (!lastStep.durationFraction || durationFraction > lastStep.durationFraction)) {
                lastStep.durationFraction = durationFraction;
            }
        } else {
            waitSteps.push({
                timeMs,
                pitches: new Set(pitches),
                elements: ev.elements ? [...ev.elements] : [],
                durationFraction: durationFraction,
                baseMsPerMeasure
            });
        }
    });

    // Populate durationMs for each step
    for (let i = 0; i < waitSteps.length; i++) {
        const step = waitSteps[i];
        const nextStep = waitSteps[i + 1];

        let baseDuration = null;
        if (typeof step.durationFraction === 'number' && step.durationFraction > 0) {
            if (step.durationFraction <= 4.0) {
                baseDuration = step.durationFraction * step.baseMsPerMeasure;
            } else {
                baseDuration = step.durationFraction;
            }
        } else if (nextStep && typeof nextStep.timeMs === 'number' && nextStep.timeMs > step.timeMs) {
            baseDuration = nextStep.timeMs - step.timeMs;
        }

        // Clamp to sensible musical bounds (min 250ms, max 8000ms, default 500ms)
        step.baseDurationMs = Math.max(250, Math.min(8000, baseDuration || 500));
    }
}

function renderCurrentWaitStep() {
    // Clear previous sheet music highlights
    document.querySelectorAll('.abcjs-note_selected').forEach(el => {
        el.classList.remove('abcjs-note_selected');
    });

    const btnEl = document.getElementById('btn-wait-mode');
    const labelEl = document.getElementById('wait-mode-label');
    const focusWaitBtn = document.getElementById('btn-focus-wait');

    if (!state.isWaitMode) {
        if (btnEl) btnEl.classList.remove('active');
        if (focusWaitBtn) focusWaitBtn.classList.remove('active');
        if (labelEl) labelEl.textContent = 'Wait';
        renderWaitModeKeyTargets([], new Set());
        return;
    }

    if (btnEl) btnEl.classList.add('active');
    if (focusWaitBtn) focusWaitBtn.classList.add('active');

    if (waitSteps.length === 0) {
        if (labelEl) labelEl.textContent = 'Wait: No Notes';
        renderWaitModeKeyTargets([], new Set());
        return;
    }

    const step = waitSteps[currentStepIndex];
    if (labelEl) {
        labelEl.textContent = `Wait: ${currentStepIndex + 1}/${waitSteps.length}`;
    }

    // Highlight current note/chord on the SVG sheet music
    if (step && step.elements) {
        step.elements.forEach(noteArray => {
            noteArray.forEach(svgNode => svgNode.classList.add('abcjs-note_selected'));
        });
    }

    // Highlight target keys and already-pressed chord keys on the bottom piano
    if (step) {
        renderWaitModeKeyTargets(Array.from(step.pitches), satisfiedPitches);
    }
}

function getWaitStepBounds() {
    if (waitSteps.length === 0) return { startIdx: 0, endIdx: -1, hasRange: false };
    const activeRange = getActiveMeasureRange();
    if (!activeRange) return { startIdx: 0, endIdx: waitSteps.length - 1, hasRange: false };

    let startIdx = waitSteps.findIndex(s => s.timeMs >= activeRange.startMs - 15);
    if (startIdx < 0) startIdx = 0;

    let endIdx = waitSteps.length - 1;
    for (let i = waitSteps.length - 1; i >= startIdx; i--) {
        if (waitSteps[i].timeMs < activeRange.endMs - 15) {
            endIdx = i;
            break;
        }
    }
    return { startIdx, endIdx: Math.max(startIdx, endIdx), hasRange: true };
}

/**
 * Finds the target pitch in `step.pitches` matched by `playedMidi`.
 * Tier 1: Exact MIDI pitch match.
 * Tier 2: Octave-equivalent pitch-class match (e.g. C2 or C6 matching C4/C5),
 *         picking the closest unsatisfied target pitch in the chord.
 */
function findMatchingWaitTargetPitch(step, playedMidi) {
    if (!step || !step.pitches) return null;

    // Tier 1: Exact MIDI pitch match
    if (step.pitches.has(playedMidi) && !satisfiedPitches.has(playedMidi)) {
        return playedMidi;
    }

    // Tier 2: Pitch-class (mod 12) octave-equivalent match
    const playedPitchClass = ((playedMidi % 12) + 12) % 12;
    let bestTarget = null;
    let bestDist = Infinity;

    for (const targetMidi of step.pitches) {
        if (satisfiedPitches.has(targetMidi)) continue;
        const targetPitchClass = ((targetMidi % 12) + 12) % 12;
        if (targetPitchClass === playedPitchClass) {
            const dist = Math.abs(targetMidi - playedMidi);
            if (dist < bestDist) {
                bestDist = dist;
                bestTarget = targetMidi;
            }
        }
    }

    return bestTarget;
}

function handleWaitModeNoteOn(midi) {
    if (!state.isWaitMode || waitSteps.length === 0) return;
    if (advanceTimer) return; // Currently holding/transitioning between steps

    const step = waitSteps[currentStepIndex];
    if (!step) return;

    const matchedTarget = findMatchingWaitTargetPitch(step, midi);

    if (matchedTarget !== null) {
        satisfiedPitches.add(matchedTarget);
        renderCurrentWaitStep();

        // Check if all pitches in the current note/chord have been struck
        if (satisfiedPitches.size >= step.pitches.size) {
            // Calculate actual hold duration scaled by tempo/speed multiplier
            const speedMultiplier = getActiveSpeedMultiplier();
            const holdMs = Math.max(120, (step.baseDurationMs || 500) / speedMultiplier);

            advanceTimer = setTimeout(() => {
                advanceTimer = null;
                satisfiedPitches.clear();
                const { startIdx, endIdx, hasRange } = getWaitStepBounds();
                currentStepIndex++;

                if (currentStepIndex > endIdx || currentStepIndex >= waitSteps.length) {
                    if (!hasRange) showStudioToast('Score completed');
                    currentStepIndex = startIdx;
                }
                renderCurrentWaitStep();
            }, holdMs);
        }
    } else {
        flashWrongMidiKey(midi);
    }
}

export function resetWaitModeToStart() {
    if (advanceTimer) {
        clearTimeout(advanceTimer);
        advanceTimer = null;
    }
    const { startIdx } = getWaitStepBounds();
    currentStepIndex = startIdx;
    satisfiedPitches.clear();
    currentStepStartTime = null;
    if (state.isWaitMode) {
        renderCurrentWaitStep();
    }
}

export function refreshWaitModeForNewScore(visualObj) {
    if (advanceTimer) {
        clearTimeout(advanceTimer);
        advanceTimer = null;
    }
    buildWaitSteps(visualObj);
    const { startIdx } = getWaitStepBounds();
    currentStepIndex = startIdx;
    if (state.isWaitMode) {
        renderCurrentWaitStep();
    }
}

export function toggleWaitMode(forceState) {
    state.isWaitMode = (typeof forceState === 'boolean') ? forceState : !state.isWaitMode;

    if (state.isWaitMode) {
        if (state.synthControl) state.synthControl.pause();
        notifyTimingPlaybackStop(false);
        clearLitKeys();
        togglePianoTray(true); // Ensure piano keyboard is visible
        buildWaitSteps(state.currentVisualObj);
        const { startIdx } = getWaitStepBounds();
        currentStepIndex = startIdx;
        showStudioToast('Wait Mode On');
    } else {
        showStudioToast('Wait Mode Off');
    }

    renderCurrentWaitStep();
}

export function initWaitMode() {
    document.getElementById('btn-wait-mode')?.addEventListener('click', () => {
        toggleWaitMode();
    });

    subscribeMeasureLoopChange(() => {
        if (state.isWaitMode) {
            resetWaitModeToStart();
        }
    });

    subscribeMidiEvents({
        onNoteOn: (midi) => handleWaitModeNoteOn(midi)
    });

    window.addEventListener('keydown', (e) => {
        if (e.target && (e.target.tagName === 'TEXTAREA' || e.target.tagName === 'INPUT')) return;
        if (e.key === 'w' || e.key === 'W') {
            e.preventDefault();
            toggleWaitMode();
        }
    });
}

