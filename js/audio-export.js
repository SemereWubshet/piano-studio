/**
 * Piano Studio - Tune Audio Export (MP3 & WAV)
 *
 * Renders an ABC tune offline using ABCJS's own sampled acoustic piano engine
 * (ABCJS.synth.CreateSynth), encodes to MP3 (lazy-loaded lamejs) or lossless WAV,
 * and triggers a clean browser file download.
 */

import { showStudioToast } from './midi-engine.js';
import { getBaseBpm } from './audio-bar-ui.js';

const LAMEJS_CDN_URL = 'https://cdn.jsdelivr.net/npm/lamejs@1.2.1/lame.min.js';
let lameLoadPromise = null;

function normalizeAudioFormat(format) {
    if (format === 'wav') return 'wav';
    if (format === 'mid' || format === 'midi') return 'mid';
    return 'mp3';
}

/**
 * Sanitizes a user-provided filename and appends the requested extension (.mp3, .wav, .mid, or .zip).
 */
export function sanitizeExportFilename(rawName, format = 'mp3') {
    const ext = format === 'zip' ? 'zip' : normalizeAudioFormat(format);
    const stripped = String(rawName || '')
        .trim()
        .replace(/\.(mp3|wav|midi?|zip)$/i, '')
        .replace(/\s+/g, '-')
        .replace(/[^a-zA-Z0-9._-]/g, '')
        .replace(/-{2,}/g, '-')
        .replace(/^-+|-+$/g, '');
    const base = stripped || 'piano-song';
    return `${base}.${ext}`;
}

/**
 * Returns a copy of `tuneAbc` with its Q: tempo header set to `bpm` (for MIDI export).
 */
export function applyBpmToAbc(tuneAbc, bpm) {
    const safeBpm = Math.max(20, Math.min(300, parseInt(bpm, 10) || 100));
    const text = String(tuneAbc || '');
    if (/^Q:.*$/m.test(text)) {
        return text.replace(/^Q:\s*(?:"[^"]*"\s*)?(?:([\d/]+)\s*=\s*)?\d+.*$/m, (_m, unit) => {
            return unit ? `Q:${unit}=${safeBpm}` : `Q:1/4=${safeBpm}`;
        });
    }
    if (/^K:/m.test(text)) {
        return text.replace(/^K:/m, `Q:1/4=${safeBpm}\nK:`);
    }
    return `Q:1/4=${safeBpm}\n${text}`;
}

/**
 * Sanitizes a score filename into a safe folder name inside a ZIP archive.
 */
export function sanitizeFolderName(rawName) {
    const cleaned = String(rawName || '')
        .trim()
        .replace(/\.abc$/i, '')
        .replace(/\s+/g, '-')
        .replace(/[^a-zA-Z0-9._-]/g, '')
        .replace(/-{2,}/g, '-')
        .replace(/^-+|-+$/g, '');
    return cleaned || 'scores';
}

/**
 * Produces a unique filename inside a zip archive when multiple tunes share a title.
 */
export function deduplicateZipEntryName(filename, usedNames) {
    if (!usedNames.has(filename)) {
        usedNames.add(filename);
        return filename;
    }
    const dotIdx = filename.lastIndexOf('.');
    const base = dotIdx > 0 ? filename.slice(0, dotIdx) : filename;
    const ext = dotIdx > 0 ? filename.slice(dotIdx) : '';
    let counter = 2;
    let candidate = `${base}-${counter}${ext}`;
    while (usedNames.has(candidate)) {
        counter++;
        candidate = `${base}-${counter}${ext}`;
    }
    usedNames.add(candidate);
    return candidate;
}

/**
 * Extracts a default BPM integer from an ABC tune's Q: header (defaults to 100).
 * Supports `Q:100`, `Q:1/4=120`, and `Q:"Allegro" 1/4=120`.
 */
export function extractTuneDefaultBpm(abcText) {
    if (!abcText || typeof abcText !== 'string') return 100;
    const match = abcText.match(/^Q:\s*(?:"[^"]*"\s*)?(?:[\d/]+\s*=\s*)?(\d+)/m);
    if (match) {
        const parsed = parseInt(match[1], 10);
        if (Number.isFinite(parsed) && parsed >= 20 && parsed <= 300) {
            return parsed;
        }
    }
    return 100;
}

/**
 * Resolves the tune's exact native BPM using ABCJS (matching the audio bar's ♩ = BPM),
 * with regex fallback if ABCJS isn't loaded.
 */
function resolveTuneBpm(tuneAbc) {
    if (typeof window !== 'undefined' && window.ABCJS && typeof document !== 'undefined') {
        try {
            const scratch = document.createElement('div');
            const visualObj = window.ABCJS.renderAbc(scratch, tuneAbc, { add_classes: false })?.[0];
            if (visualObj) {
                const bpm = Math.round(getBaseBpm(visualObj));
                if (Number.isFinite(bpm) && bpm >= 20 && bpm <= 300) {
                    return bpm;
                }
            }
        } catch {
            // Fall through to regex parser
        }
    }
    return extractTuneDefaultBpm(tuneAbc);
}

/**
 * Converts ABCJS visualObj.setUpAudio() tracks into time-scaled note objects
 * using the requested BPM and beatsPerMeasure.
 */
export function extractNotesFromAudioData(audioData, bpm = 100, beatsPerMeasure = 4) {
    const safeBpm = Math.max(20, Math.min(300, Number(bpm) || 100));
    const safeBeats = Math.max(1, Number(beatsPerMeasure) || 4);
    const secondsPerMeasure = (60 / safeBpm) * safeBeats;
    const tracks = audioData?.tracks || [];
    const notes = [];

    for (const track of tracks) {
        for (const item of track) {
            if (!item || item.cmd !== 'note' || typeof item.pitch !== 'number') continue;
            const startSec = Math.max(0, (item.start || 0) * secondsPerMeasure);
            const durationSec = Math.max(0.08, (item.duration || 0.25) * secondsPerMeasure);
            const velocity = Math.max(0.15, Math.min(1.0, (item.volume || 90) / 127));
            notes.push({ pitch: item.pitch, startSec, durationSec, velocity });
        }
    }

    notes.sort((a, b) => a.startSec - b.startSec);
    return notes;
}

/**
 * Encodes Float32 PCM channel arrays into a standard 16-bit RIFF WAV Uint8Array.
 */
export function encodeWavFromChannels(channels, sampleRate = 44100) {
    const numChannels = Math.max(1, Math.min(2, channels.length));
    const numFrames = channels[0]?.length || 0;
    const bytesPerSample = 2;
    const blockAlign = numChannels * bytesPerSample;
    const dataSize = numFrames * blockAlign;
    const buffer = new ArrayBuffer(44 + dataSize);
    const view = new DataView(buffer);

    const writeStr = (offset, str) => {
        for (let i = 0; i < str.length; i++) {
            view.setUint8(offset + i, str.charCodeAt(i));
        }
    };

    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + dataSize, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true); // PCM chunk size
    view.setUint16(20, 1, true);  // AudioFormat = 1 (PCM)
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * blockAlign, true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, 16, true); // BitsPerSample
    writeStr(36, 'data');
    view.setUint32(40, dataSize, true);

    let offset = 44;
    for (let i = 0; i < numFrames; i++) {
        for (let ch = 0; ch < numChannels; ch++) {
            const sample = Math.max(-1, Math.min(1, channels[ch][i] || 0));
            const int16 = sample < 0 ? Math.round(sample * 0x8000) : Math.round(sample * 0x7fff);
            view.setInt16(offset, int16, true);
            offset += 2;
        }
    }

    return new Uint8Array(buffer);
}

function loadLameJs() {
    if (typeof window !== 'undefined' && window.lamejs) {
        return Promise.resolve(window.lamejs);
    }
    if (lameLoadPromise) return lameLoadPromise;

    lameLoadPromise = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = LAMEJS_CDN_URL;
        script.async = true;
        script.onload = () => {
            if (window.lamejs) resolve(window.lamejs);
            else reject(new Error('MP3 encoder failed to initialize'));
        };
        script.onerror = () => {
            lameLoadPromise = null;
            reject(new Error('Could not load MP3 encoder (check internet connection or try WAV)'));
        };
        document.head.appendChild(script);
    });

    return lameLoadPromise;
}

function floatToInt16(floatArr) {
    const out = new Int16Array(floatArr.length);
    for (let i = 0; i < floatArr.length; i++) {
        const s = Math.max(-1, Math.min(1, floatArr[i]));
        out[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
    }
    return out;
}

async function encodeMp3FromAudioBuffer(audioBuffer) {
    const lamejs = await loadLameJs();
    const numChannels = Math.min(2, audioBuffer.numberOfChannels);
    const sampleRate = audioBuffer.sampleRate;
    const encoder = new lamejs.Mp3Encoder(numChannels, sampleRate, 192);

    const left = floatToInt16(audioBuffer.getChannelData(0));
    const right = numChannels === 2 ? floatToInt16(audioBuffer.getChannelData(1)) : left;
    const blockSize = 1152;
    const mp3Chunks = [];

    for (let i = 0; i < left.length; i += blockSize) {
        const leftSlice = left.subarray(i, i + blockSize);
        const mp3buf = numChannels === 2
            ? encoder.encodeBuffer(leftSlice, right.subarray(i, i + blockSize))
            : encoder.encodeBuffer(leftSlice);
        if (mp3buf.length > 0) mp3Chunks.push(new Uint8Array(mp3buf));
    }

    const flush = encoder.flush();
    if (flush.length > 0) mp3Chunks.push(new Uint8Array(flush));

    return new Blob(mp3Chunks, { type: 'audio/mpeg' });
}

/**
 * Renders an ABC tune offline into a stereo AudioBuffer using ABCJS's exact
 * sampled acoustic piano playback engine (ABCJS.synth.CreateSynth).
 */
async function renderTuneToAudioBuffer(tuneAbc, bpm) {
    if (typeof window === 'undefined' || !window.ABCJS?.synth?.CreateSynth) {
        throw new Error('Notation audio engine is not ready');
    }

    // Parse tune in a detached element without touching #paper
    const scratch = document.createElement('div');
    const visualObjs = window.ABCJS.renderAbc(scratch, tuneAbc, { add_classes: false });
    const visualObj = visualObjs?.[0];
    if (!visualObj) {
        throw new Error('Could not parse tune audio');
    }

    const beatsPerMeasure = typeof visualObj.getBeatsPerMeasure === 'function'
        ? (visualObj.getBeatsPerMeasure() || 4)
        : 4;
    const safeBpm = Math.max(20, Math.min(300, Number(bpm) || 100));
    const millisecondsPerMeasure = (60000 / safeBpm) * beatsPerMeasure;

    // IMPORTANT: Reuse ABCJS's shared activeAudioContext() and NEVER close it,
    // because ABCJS stores the passed context globally and closing it breaks later playback!
    const audioContext = typeof window.ABCJS.synth.activeAudioContext === 'function'
        ? window.ABCJS.synth.activeAudioContext()
        : undefined;
    if (audioContext && audioContext.state === 'suspended') {
        try { await audioContext.resume(); } catch {}
    }

    const synth = new window.ABCJS.synth.CreateSynth();
    await synth.init({
        ...(audioContext ? { audioContext } : {}),
        visualObj,
        millisecondsPerMeasure,
        options: { chordsOff: true, program: 0 }
    });
    await synth.prime();

    const audioBuffer = (typeof synth.getAudioBuffer === 'function' ? synth.getAudioBuffer() : null)
        || synth.audioBuffers?.[0];

    if (!audioBuffer || audioBuffer.length === 0) {
        throw new Error('Could not render audio buffer for this tune');
    }
    return audioBuffer;
}

function triggerBlobDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * Renders an ABC tune into a standard MIDI (.mid) Blob via ABCJS.synth.getMidiFile.
 */
function renderTuneToMidiBlob(tuneAbc, bpm) {
    if (typeof window === 'undefined' || typeof window.ABCJS?.synth?.getMidiFile !== 'function') {
        throw new Error('MIDI export engine is not ready');
    }
    const abcWithBpm = applyBpmToAbc(tuneAbc, bpm);
    const midiResult = window.ABCJS.synth.getMidiFile(abcWithBpm, {
        midiOutputType: 'binary',
        chordsOff: true
    });
    const bytes = Array.isArray(midiResult) ? midiResult[0] : midiResult;
    if (!bytes || bytes.length === 0) {
        throw new Error('Could not generate MIDI file for this tune');
    }
    return new Blob([bytes], { type: 'audio/midi' });
}

/**
 * Renders and encodes a single tune into a Blob (MP3, WAV, or MIDI) without triggering a download.
 */
async function renderAndEncodeTuneBlob({ tuneAbc, bpm, format = 'mp3' }) {
    const safeFormat = normalizeAudioFormat(format);
    const safeBpm = Math.max(20, Math.min(300, parseInt(bpm, 10) || 100));

    if (safeFormat === 'mid') {
        return { blob: renderTuneToMidiBlob(tuneAbc, safeBpm), format: safeFormat, bpm: safeBpm };
    }

    const audioBuffer = await renderTuneToAudioBuffer(tuneAbc, safeBpm);

    if (safeFormat === 'wav') {
        const channels = [];
        for (let ch = 0; ch < audioBuffer.numberOfChannels; ch++) {
            channels.push(audioBuffer.getChannelData(ch));
        }
        const wavBytes = encodeWavFromChannels(channels, audioBuffer.sampleRate);
        return { blob: new Blob([wavBytes], { type: 'audio/wav' }), format: safeFormat, bpm: safeBpm };
    }

    const blob = await encodeMp3FromAudioBuffer(audioBuffer);
    return { blob, format: safeFormat, bpm: safeBpm };
}

/**
 * Renders and downloads a single tune as MP3, WAV, or MIDI.
 */
export async function exportTuneAudio({ tuneAbc, name, bpm, format = 'mp3' }) {
    const safeFormat = normalizeAudioFormat(format);
    const filename = sanitizeExportFilename(name, safeFormat);
    const { blob, bpm: safeBpm } = await renderAndEncodeTuneBlob({ tuneAbc, bpm, format: safeFormat });

    triggerBlobDownload(blob, filename);
    return { filename, format: safeFormat, bpm: safeBpm };
}

/**
 * Renders all selected tunes in a score file and bundles them into a single .zip archive.
 */
export async function exportScoreMusicZip({ tunes, zipName, overrideBpm = null, format = 'mp3', onProgress = null }) {
    if (typeof window === 'undefined' || !window.JSZip) {
        throw new Error('ZIP library is not loaded');
    }
    if (!Array.isArray(tunes) || tunes.length === 0) {
        throw new Error('Select at least one song to export');
    }

    const safeFormat = normalizeAudioFormat(format);
    const finalZipName = sanitizeExportFilename(zipName, 'zip');
    const zip = new window.JSZip();
    const usedNames = new Set();

    for (let i = 0; i < tunes.length; i++) {
        const item = tunes[i];
        if (onProgress) onProgress({ stage: 'rendering', current: i + 1, total: tunes.length, title: item.title });
        const targetBpm = overrideBpm || item.bpm || resolveTuneBpm(item.abc);
        const { blob } = await renderAndEncodeTuneBlob({
            tuneAbc: item.abc,
            bpm: targetBpm,
            format: safeFormat
        });
        const rawEntryName = sanitizeExportFilename(item.title, safeFormat);
        const uniqueEntryName = deduplicateZipEntryName(rawEntryName, usedNames);
        zip.file(uniqueEntryName, blob);
    }

    if (onProgress) onProgress({ stage: 'zipping', current: tunes.length, total: tunes.length });
    const zipBlob = await zip.generateAsync({ type: 'blob' });
    triggerBlobDownload(zipBlob, finalZipName);
    return { filename: finalZipName, count: tunes.length, format: safeFormat };
}

/**
 * Opens the sleek, responsive "Download song" modal dialog (Name, Tempo, MP3/WAV).
 */
export function openDownloadSongDialog({ tuneTitle, tuneAbc }) {
    const defaultBpm = resolveTuneBpm(tuneAbc);
    const defaultBaseName = sanitizeExportFilename(tuneTitle, 'mp3').replace(/\.mp3$/, '');

    const dialog = document.createElement('dialog');
    dialog.className = 'studio-modal-dialog audio-export-dialog';
    dialog.innerHTML = `
        <form method="dialog" class="dialog-form audio-export-form">
            <h2>Download song</h2>

            <div class="export-field">
                <label for="export-song-name">Name</label>
                <div class="export-input-pill">
                    <input id="export-song-name" type="text" required autocomplete="off" />
                    <span id="export-song-ext" class="export-suffix">.mp3</span>
                </div>
            </div>

            <div class="export-row">
                <div class="export-field export-field-grow">
                    <label for="export-song-bpm">Tempo</label>
                    <div class="export-input-pill">
                        <span class="export-note-glyph" aria-hidden="true">♩</span>
                        <input id="export-song-bpm" type="number" min="20" max="300" step="1" required />
                        <span class="export-suffix">bpm</span>
                    </div>
                </div>
                <div class="export-field">
                    <span class="export-label">Format</span>
                    <div class="export-format-toggle" role="radiogroup" aria-label="Audio format">
                        <button type="button" class="export-fmt-btn active" data-format="mp3" aria-checked="true" role="radio">MP3</button>
                        <button type="button" class="export-fmt-btn" data-format="wav" aria-checked="false" role="radio">WAV</button>
                        <button type="button" class="export-fmt-btn" data-format="mid" aria-checked="false" role="radio">MIDI</button>
                    </div>
                </div>
            </div>

            <div class="dialog-actions">
                <button type="button" class="btn-cancel">Cancel</button>
                <button type="submit" class="btn-primary export-submit-btn">Download</button>
            </div>
        </form>
    `;

    const nameInput = dialog.querySelector('#export-song-name');
    const extSpan = dialog.querySelector('#export-song-ext');
    const bpmInput = dialog.querySelector('#export-song-bpm');
    const fmtBtns = dialog.querySelectorAll('.export-fmt-btn');
    const cancelBtn = dialog.querySelector('.btn-cancel');
    const submitBtn = dialog.querySelector('.export-submit-btn');

    nameInput.value = defaultBaseName;
    bpmInput.value = String(defaultBpm);
    let selectedFormat = 'mp3';
    let isRendering = false;

    const updateFormatUI = (nextFormat) => {
        selectedFormat = normalizeAudioFormat(nextFormat);
        extSpan.textContent = `.${selectedFormat}`;
        fmtBtns.forEach((btn) => {
            const isActive = btn.dataset.format === selectedFormat;
            btn.classList.toggle('active', isActive);
            btn.setAttribute('aria-checked', isActive ? 'true' : 'false');
        });
    };

    fmtBtns.forEach((btn) => {
        btn.addEventListener('click', () => {
            if (!isRendering) updateFormatUI(btn.dataset.format);
        });
    });

    const cleanup = () => {
        if (isRendering) return;
        dialog.close();
        dialog.remove();
    };

    cancelBtn.addEventListener('click', cleanup);
    dialog.addEventListener('click', (e) => {
        if (e.target === dialog) cleanup();
    });
    dialog.addEventListener('cancel', (e) => {
        if (isRendering) e.preventDefault();
        else dialog.remove();
    });

    dialog.querySelector('form').addEventListener('submit', async (e) => {
        e.preventDefault();
        if (isRendering) return;
        const rawName = nameInput.value.trim() || defaultBaseName;
        const bpm = Math.max(20, Math.min(300, parseInt(bpmInput.value, 10) || defaultBpm));

        isRendering = true;
        submitBtn.disabled = true;
        cancelBtn.disabled = true;
        submitBtn.textContent = 'Rendering…';

        try {
            const res = await exportTuneAudio({
                tuneAbc,
                name: rawName,
                bpm,
                format: selectedFormat
            });
            isRendering = false;
            dialog.close();
            dialog.remove();
            showStudioToast(`Saved ${res.filename}`);
        } catch (err) {
            isRendering = false;
            submitBtn.disabled = false;
            cancelBtn.disabled = false;
            submitBtn.textContent = 'Download';
            showStudioToast(err?.message || 'Could not export audio', 3400);
        }
    });

    document.body.appendChild(dialog);
    dialog.showModal();
    nameInput.focus();
    nameInput.select();
}

/**
 * Opens the score-level "Export music" modal dialog (song checklist with per-song editable BPM + Name .zip + MP3/WAV).
 */
export function openExportMusicDialog({ fileName, tunes = [] }) {
    const shortName = String(fileName || 'songs').replace(/\.abc$/i, '');
    const defaultZipBase = sanitizeExportFilename(shortName, 'zip').replace(/\.zip$/, '');
    const preparedTunes = tunes.map((t, idx) => ({
        index: idx,
        title: t.title || `Song ${idx + 1}`,
        abc: t.abc,
        bpm: resolveTuneBpm(t.abc)
    }));

    const dialog = document.createElement('dialog');
    dialog.className = 'studio-modal-dialog audio-export-dialog audio-export-folder-dialog';
    dialog.innerHTML = `
        <form method="dialog" class="dialog-form audio-export-form">
            <h2>Export music</h2>

            <div class="export-field">
                <label for="export-zip-name">Name</label>
                <div class="export-input-pill">
                    <input id="export-zip-name" type="text" required autocomplete="off" />
                    <span class="export-suffix">.zip</span>
                </div>
            </div>

            <div class="export-select-all-row">
                <label class="export-select-all-label">
                    <input type="checkbox" id="export-music-select-all" checked />
                    <span>Select all</span>
                </label>
                <span id="export-music-count"></span>
            </div>
            <div class="export-scores-box export-music-list" id="export-music-list"></div>

            <div class="export-footer-bar">
                <div class="export-format-toggle" role="radiogroup" aria-label="Audio format">
                    <button type="button" class="export-fmt-btn active" data-format="mp3" aria-checked="true" role="radio">MP3</button>
                    <button type="button" class="export-fmt-btn" data-format="wav" aria-checked="false" role="radio">WAV</button>
                    <button type="button" class="export-fmt-btn" data-format="mid" aria-checked="false" role="radio">MIDI</button>
                </div>
                <div class="dialog-actions">
                    <button type="button" class="btn-cancel">Cancel</button>
                    <button type="submit" class="btn-primary export-submit-btn">Download</button>
                </div>
            </div>
        </form>
    `;

    const nameInput = dialog.querySelector('#export-zip-name');
    const selectAllCb = dialog.querySelector('#export-music-select-all');
    const countEl = dialog.querySelector('#export-music-count');
    const listEl = dialog.querySelector('#export-music-list');
    const fmtBtns = dialog.querySelectorAll('.export-fmt-btn');
    const cancelBtn = dialog.querySelector('.btn-cancel');
    const submitBtn = dialog.querySelector('.export-submit-btn');

    nameInput.value = defaultZipBase;
    let selectedFormat = 'mp3';
    let isRendering = false;
    const rows = [];

    const updateSelectionUI = () => {
        let count = 0;
        for (const r of rows) {
            r.rowEl.classList.toggle('is-unchecked', !r.cb.checked);
            r.bpmInput.disabled = isRendering || !r.cb.checked;
            if (r.cb.checked) count++;
        }
        countEl.textContent = `${count} ${count === 1 ? 'song' : 'songs'}`;
        selectAllCb.checked = count > 0 && count === rows.length;
        submitBtn.disabled = isRendering || count === 0;
    };

    if (preparedTunes.length === 0) {
        listEl.innerHTML = `<div style="padding:10px 0;color:#6B6458;font-size:13px;">No songs found in this score.</div>`;
    } else {
        for (const tune of preparedTunes) {
            const rowEl = document.createElement('div');
            rowEl.className = 'export-music-row';

            const checkLabel = document.createElement('label');
            checkLabel.className = 'export-music-check';

            const cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.checked = true;
            cb.dataset.index = String(tune.index);
            cb.addEventListener('change', updateSelectionUI);

            const titleSpan = document.createElement('span');
            titleSpan.className = 'export-music-title';
            titleSpan.textContent = tune.title;
            checkLabel.append(cb, titleSpan);

            const bpmWrap = document.createElement('div');
            bpmWrap.className = 'export-row-bpm';

            const bpmInput = document.createElement('input');
            bpmInput.type = 'number';
            bpmInput.min = '20';
            bpmInput.max = '300';
            bpmInput.step = '1';
            bpmInput.value = String(tune.bpm);
            bpmInput.setAttribute('aria-label', `${tune.title} tempo in BPM`);
            bpmInput.addEventListener('click', (e) => e.stopPropagation());
            bpmInput.addEventListener('input', () => {
                const v = parseInt(bpmInput.value, 10);
                if (Number.isFinite(v) && v >= 20 && v <= 300) {
                    tune.bpm = v;
                }
            });

            const bpmUnit = document.createElement('span');
            bpmUnit.className = 'export-row-bpm-unit';
            bpmUnit.textContent = 'bpm';

            bpmWrap.append(bpmInput, bpmUnit);
            rowEl.append(checkLabel, bpmWrap);
            listEl.appendChild(rowEl);
            rows.push({ rowEl, cb, bpmInput, tune });
        }
    }
    updateSelectionUI();

    selectAllCb.addEventListener('change', () => {
        if (isRendering) return;
        rows.forEach((r) => { r.cb.checked = selectAllCb.checked; });
        updateSelectionUI();
    });

    fmtBtns.forEach((btn) => {
        btn.addEventListener('click', () => {
            if (isRendering) return;
            selectedFormat = normalizeAudioFormat(btn.dataset.format);
            fmtBtns.forEach((b) => {
                const isActive = b.dataset.format === selectedFormat;
                b.classList.toggle('active', isActive);
                b.setAttribute('aria-checked', isActive ? 'true' : 'false');
            });
        });
    });

    const cleanup = () => {
        if (isRendering) return;
        dialog.close();
        dialog.remove();
    };

    cancelBtn.addEventListener('click', cleanup);
    dialog.addEventListener('click', (e) => {
        if (e.target === dialog) cleanup();
    });
    dialog.addEventListener('cancel', (e) => {
        if (isRendering) e.preventDefault();
        else dialog.remove();
    });

    dialog.querySelector('form').addEventListener('submit', async (e) => {
        e.preventDefault();
        if (isRendering) return;

        const chosen = rows
            .filter((r) => r.cb.checked)
            .map((r) => {
                const entered = parseInt(r.bpmInput.value, 10);
                const bpm = Number.isFinite(entered) && entered >= 20 && entered <= 300 ? entered : r.tune.bpm;
                return { title: r.tune.title, abc: r.tune.abc, bpm };
            });
        if (chosen.length === 0) return;

        const rawZipName = nameInput.value.trim() || defaultZipBase;

        isRendering = true;
        submitBtn.disabled = true;
        cancelBtn.disabled = true;
        rows.forEach((r) => { r.cb.disabled = true; r.bpmInput.disabled = true; });
        submitBtn.textContent = `Rendering 1/${chosen.length}…`;

        try {
            const res = await exportScoreMusicZip({
                tunes: chosen,
                zipName: rawZipName,
                overrideBpm: null,
                format: selectedFormat,
                onProgress: ({ stage, current, total }) => {
                    submitBtn.textContent = stage === 'zipping'
                        ? 'Zipping…'
                        : `Rendering ${current}/${total}…`;
                }
            });
            isRendering = false;
            dialog.close();
            dialog.remove();
            showStudioToast(`Saved ${res.filename} (${res.count} ${res.count === 1 ? 'song' : 'songs'})`);
        } catch (err) {
            isRendering = false;
            cancelBtn.disabled = false;
            rows.forEach((r) => { r.cb.disabled = false; });
            submitBtn.textContent = 'Download';
            updateSelectionUI();
            showStudioToast(err?.message || 'Could not export music', 3400);
        }
    });

    document.body.appendChild(dialog);
    dialog.showModal();
    nameInput.focus();
    nameInput.select();
}

/**
 * Renders all selected score folders into a single ZIP with one subfolder per score file.
 */
export async function exportLibraryMusicZip({ folders, zipName = 'piano-studio-music', format = 'mp3', onProgress = null }) {
    if (typeof window === 'undefined' || !window.JSZip) {
        throw new Error('ZIP library is not loaded');
    }
    const nonEmptyFolders = (folders || []).filter((f) => Array.isArray(f.tunes) && f.tunes.length > 0);
    if (nonEmptyFolders.length === 0) {
        throw new Error('Select at least one score with songs to export');
    }

    const safeFormat = normalizeAudioFormat(format);
    const finalZipName = sanitizeExportFilename(zipName, 'zip');
    const zip = new window.JSZip();
    const totalSongs = nonEmptyFolders.reduce((sum, f) => sum + f.tunes.length, 0);
    const usedFolders = new Set();
    let renderedCount = 0;

    for (const folder of nonEmptyFolders) {
        const rawFolder = sanitizeFolderName(folder.folderName);
        const uniqueFolder = deduplicateZipEntryName(rawFolder, usedFolders);
        const subZip = zip.folder(uniqueFolder);
        const usedSongs = new Set();

        for (const tune of folder.tunes) {
            renderedCount++;
            if (onProgress) {
                onProgress({ stage: 'rendering', current: renderedCount, total: totalSongs, title: tune.title });
            }
            const targetBpm = tune.bpm || resolveTuneBpm(tune.abc);
            const { blob } = await renderAndEncodeTuneBlob({
                tuneAbc: tune.abc,
                bpm: targetBpm,
                format: safeFormat
            });
            const rawEntry = sanitizeExportFilename(tune.title, safeFormat);
            const uniqueEntry = deduplicateZipEntryName(rawEntry, usedSongs);
            subZip.file(uniqueEntry, blob);
        }
    }

    if (onProgress) onProgress({ stage: 'zipping', current: totalSongs, total: totalSongs });
    const zipBlob = await zip.generateAsync({ type: 'blob' });
    triggerBlobDownload(zipBlob, finalZipName);
    return {
        filename: finalZipName,
        folderCount: nonEmptyFolders.length,
        songCount: totalSongs,
        format: safeFormat
    };
}

/**
 * Opens the library-level "Export music" modal dialog (score folder checklist + Name .zip + MP3/WAV).
 */
export function openExportAllMusicDialog({ scoreFiles = [], getFileContent, parseTunes }) {
    const preparedFolders = scoreFiles.map((fileName, idx) => {
        const rawAbc = getFileContent(fileName) || '';
        const tunesAbc = parseTunes(rawAbc);
        const tunes = tunesAbc.map((abc, tIdx) => {
            const m = abc.match(/^T:\s*(.+)$/m);
            return {
                title: m ? m[1].trim() : `Song ${tIdx + 1}`,
                abc,
                bpm: resolveTuneBpm(abc)
            };
        });
        return {
            index: idx,
            fileName,
            folderName: fileName.replace(/\.abc$/i, ''),
            tunes
        };
    }).filter((f) => f.tunes.length > 0);

    const dialog = document.createElement('dialog');
    dialog.className = 'studio-modal-dialog audio-export-dialog audio-export-folder-dialog';
    dialog.innerHTML = `
        <form method="dialog" class="dialog-form audio-export-form">
            <h2>Export music</h2>

            <div class="export-field">
                <label for="export-all-zip-name">Name</label>
                <div class="export-input-pill">
                    <input id="export-all-zip-name" type="text" required autocomplete="off" />
                    <span class="export-suffix">.zip</span>
                </div>
            </div>

            <div class="export-select-all-row">
                <label class="export-select-all-label">
                    <input type="checkbox" id="export-all-select-all" checked />
                    <span>Select all</span>
                </label>
                <span id="export-all-count"></span>
            </div>
            <div class="export-scores-box export-music-list" id="export-all-list"></div>

            <div class="export-footer-bar">
                <div class="export-format-toggle" role="radiogroup" aria-label="Audio format">
                    <button type="button" class="export-fmt-btn active" data-format="mp3" aria-checked="true" role="radio">MP3</button>
                    <button type="button" class="export-fmt-btn" data-format="wav" aria-checked="false" role="radio">WAV</button>
                    <button type="button" class="export-fmt-btn" data-format="mid" aria-checked="false" role="radio">MIDI</button>
                </div>
                <div class="dialog-actions">
                    <button type="button" class="btn-cancel">Cancel</button>
                    <button type="submit" class="btn-primary export-submit-btn">Download</button>
                </div>
            </div>
        </form>
    `;

    const nameInput = dialog.querySelector('#export-all-zip-name');
    const selectAllCb = dialog.querySelector('#export-all-select-all');
    const countEl = dialog.querySelector('#export-all-count');
    const listEl = dialog.querySelector('#export-all-list');
    const fmtBtns = dialog.querySelectorAll('.export-fmt-btn');
    const cancelBtn = dialog.querySelector('.btn-cancel');
    const submitBtn = dialog.querySelector('.export-submit-btn');

    nameInput.value = 'piano-studio-music';
    let selectedFormat = 'mp3';
    let isRendering = false;
    const rows = [];

    const updateSelectionUI = () => {
        let folderCount = 0;
        let songCount = 0;
        for (const r of rows) {
            r.rowEl.classList.toggle('is-unchecked', !r.cb.checked);
            if (r.cb.checked) {
                folderCount++;
                songCount += r.folder.tunes.length;
            }
        }
        countEl.textContent = `${folderCount} ${folderCount === 1 ? 'folder' : 'folders'} · ${songCount} ${songCount === 1 ? 'song' : 'songs'}`;
        selectAllCb.checked = folderCount > 0 && folderCount === rows.length;
        submitBtn.disabled = isRendering || songCount === 0;
    };

    if (preparedFolders.length === 0) {
        listEl.innerHTML = `<div style="padding:10px 0;color:#6B6458;font-size:13px;">No songs available to export.</div>`;
    } else {
        for (const folder of preparedFolders) {
            const rowEl = document.createElement('div');
            rowEl.className = 'export-music-row';

            const checkLabel = document.createElement('label');
            checkLabel.className = 'export-music-check';

            const cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.checked = true;
            cb.addEventListener('change', updateSelectionUI);

            const titleSpan = document.createElement('span');
            titleSpan.className = 'export-music-title';
            titleSpan.textContent = folder.folderName;
            checkLabel.append(cb, titleSpan);

            const badge = document.createElement('span');
            badge.className = 'export-tune-count';
            badge.textContent = `${folder.tunes.length} ${folder.tunes.length === 1 ? 'song' : 'songs'}`;

            rowEl.append(checkLabel, badge);
            listEl.appendChild(rowEl);
            rows.push({ rowEl, cb, folder });
        }
    }
    updateSelectionUI();

    selectAllCb.addEventListener('change', () => {
        if (isRendering) return;
        rows.forEach((r) => { r.cb.checked = selectAllCb.checked; });
        updateSelectionUI();
    });

    fmtBtns.forEach((btn) => {
        btn.addEventListener('click', () => {
            if (isRendering) return;
            selectedFormat = normalizeAudioFormat(btn.dataset.format);
            fmtBtns.forEach((b) => {
                const isActive = b.dataset.format === selectedFormat;
                b.classList.toggle('active', isActive);
                b.setAttribute('aria-checked', isActive ? 'true' : 'false');
            });
        });
    });

    const cleanup = () => {
        if (isRendering) return;
        dialog.close();
        dialog.remove();
    };

    cancelBtn.addEventListener('click', cleanup);
    dialog.addEventListener('click', (e) => {
        if (e.target === dialog) cleanup();
    });
    dialog.addEventListener('cancel', (e) => {
        if (isRendering) e.preventDefault();
        else dialog.remove();
    });

    dialog.querySelector('form').addEventListener('submit', async (e) => {
        e.preventDefault();
        if (isRendering) return;

        const chosenFolders = rows.filter((r) => r.cb.checked).map((r) => r.folder);
        const totalSongs = chosenFolders.reduce((sum, f) => sum + f.tunes.length, 0);
        if (totalSongs === 0) return;

        const rawZipName = nameInput.value.trim() || 'piano-studio-music';

        isRendering = true;
        submitBtn.disabled = true;
        cancelBtn.disabled = true;
        rows.forEach((r) => { r.cb.disabled = true; });
        submitBtn.textContent = `Rendering 1/${totalSongs}…`;

        try {
            const res = await exportLibraryMusicZip({
                folders: chosenFolders,
                zipName: rawZipName,
                format: selectedFormat,
                onProgress: ({ stage, current, total }) => {
                    submitBtn.textContent = stage === 'zipping'
                        ? 'Zipping…'
                        : `Rendering ${current}/${total}…`;
                }
            });
            isRendering = false;
            dialog.close();
            dialog.remove();
            showStudioToast(`Saved ${res.filename} (${res.folderCount} ${res.folderCount === 1 ? 'folder' : 'folders'}, ${res.songCount} ${res.songCount === 1 ? 'song' : 'songs'})`);
        } catch (err) {
            isRendering = false;
            cancelBtn.disabled = false;
            rows.forEach((r) => { r.cb.disabled = false; });
            submitBtn.textContent = 'Download';
            updateSelectionUI();
            showStudioToast(err?.message || 'Could not export music', 3400);
        }
    });

    document.body.appendChild(dialog);
    dialog.showModal();
    nameInput.focus();
    nameInput.select();
}
