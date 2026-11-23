/**
 * Piano Studio - SVG Measure-Range Practice Loop
 *
 * Injects faint clickable measure numbers and soft amber highlight rectangles
 * directly inside #paper svg (in viewBox coordinates) so they scale cleanly
 * across desktop, compact, mobile, Focus Mode, and any zoom level (50%-300%).
 */

import { state, setMeasureLoop, clearMeasureLoop } from './state.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

let measures = [];          // [{ num, lineIndex, measureInLine, leftX, rightX, topY, bottomY, startMs, endMs, startFraction, endFraction }]
let lineMeasureToGlobalNum = new Map(); // "L:M" -> 1-based measureNum
let totalScoreMs = 0;
const changeListeners = new Set();

export function subscribeMeasureLoopChange(fn) {
    if (typeof fn === 'function') changeListeners.add(fn);
}

function notifyChange() {
    const range = getActiveMeasureRange();
    changeListeners.forEach(fn => {
        try { fn(range); } catch (e) { console.warn('Measure loop listener error:', e); }
    });
}

function getElementBoxInSvgSpace(el, svg) {
    if (!el || !svg) return null;
    try {
        const elRect = el.getBoundingClientRect();
        const svgRect = svg.getBoundingClientRect();
        if (elRect.width > 0 && elRect.height > 0 && svgRect.width > 0 && svgRect.height > 0) {
            const vb = (svg.viewBox && svg.viewBox.baseVal && svg.viewBox.baseVal.width > 0)
                ? svg.viewBox.baseVal
                : { x: 0, y: 0, width: svgRect.width, height: svgRect.height };

            const sx = vb.width / svgRect.width;
            const sy = vb.height / svgRect.height;
            return {
                x: vb.x + (elRect.left - svgRect.left) * sx,
                y: vb.y + (elRect.top - svgRect.top) * sy,
                width: elRect.width * sx,
                height: elRect.height * sy
            };
        }
    } catch (e) {}

    try {
        if (typeof el.getBBox === 'function') {
            const b = el.getBBox();
            if (b && (b.width > 0 || b.height > 0)) {
                return { x: b.x, y: b.y, width: b.width, height: b.height };
            }
        }
    } catch (e) {}

    return null;
}

function parseLineAndMeasure(el) {
    let cur = el;
    let line = null;
    let measure = null;
    for (let depth = 0; cur && depth < 4; depth++, cur = cur.parentElement) {
        const cls = typeof cur.className === 'string'
            ? cur.className
            : (cur.className && typeof cur.className.baseVal === 'string' ? cur.className.baseVal : '');
        if (!cls) continue;
        if (line === null) {
            const lm = cls.match(/\babcjs-l(\d+)\b/);
            if (lm) line = parseInt(lm[1], 10);
        }
        if (measure === null) {
            const mm = cls.match(/\babcjs-m(\d+)\b/);
            if (mm) measure = parseInt(mm[1], 10);
        }
        if (line !== null && measure !== null) break;
    }
    return { line, measure };
}

/**
 * Extracts per-system staff bounds and per-measure barline-to-barline geometry.
 */
function extractMeasureGeometry(svg) {
    const systems = new Map(); // lineIndex -> { topY, bottomY, leftX, rightX }

    const staffEls = svg.querySelectorAll('.abcjs-staff, .abcjs-staff-wrapper');
    staffEls.forEach(el => {
        const box = getElementBoxInSvgSpace(el, svg);
        if (!box || box.width < 25 || box.height < 4) return;
        const { line } = parseLineAndMeasure(el);
        const key = line !== null ? line : 0;
        const sys = systems.get(key) || { topY: Infinity, bottomY: -Infinity, leftX: Infinity, rightX: -Infinity };
        sys.topY = Math.min(sys.topY, box.y);
        sys.bottomY = Math.max(sys.bottomY, box.y + box.height);
        sys.leftX = Math.min(sys.leftX, box.x);
        sys.rightX = Math.max(sys.rightX, box.x + box.width);
        systems.set(key, sys);
    });

    if (systems.size === 0) return [];

    // Group barlines and musical elements by (lineIndex, measureInLine)
    const buckets = new Map(); // "L:M" -> { line, m, barXs: [], minNoteX, maxNoteX }
    const taggedEls = svg.querySelectorAll('[class*="abcjs-m"]');
    taggedEls.forEach(el => {
        const { line, measure } = parseLineAndMeasure(el);
        if (line === null || measure === null) return;
        const box = getElementBoxInSvgSpace(el, svg);
        if (!box) return;

        const key = `${line}:${measure}`;
        let bucket = buckets.get(key);
        if (!bucket) {
            bucket = { line, m: measure, barXs: [], minNoteX: Infinity, maxNoteX: -Infinity };
            buckets.set(key, bucket);
        }

        const cls = typeof el.className === 'string' ? el.className : (el.className?.baseVal || '');
        if (/\babcjs-bar\b/.test(cls)) {
            bucket.barXs.push(box.x + box.width / 2);
        } else if (/\babcjs-(note|rest)\b/.test(cls)) {
            bucket.minNoteX = Math.min(bucket.minNoteX, box.x);
            bucket.maxNoteX = Math.max(bucket.maxNoteX, box.x + box.width);
        }
    });

    // Organize buckets by system lineIndex
    const byLine = new Map();
    buckets.forEach(b => {
        if (!byLine.has(b.line)) byLine.set(b.line, []);
        byLine.get(b.line).push(b);
    });

    const sortedLines = Array.from(byLine.keys()).sort((a, b) => a - b);
    const result = [];
    let globalNum = 1;

    sortedLines.forEach(lineIdx => {
        const sys = systems.get(lineIdx) || Array.from(systems.values())[0];
        if (!sys || !isFinite(sys.topY)) return;

        const lineBuckets = byLine.get(lineIdx).sort((a, b) => a.m - b.m);
        // Filter out empty trailing phantom buckets (no notes/rests and no barlines)
        const validBuckets = lineBuckets.filter(b => b.barXs.length > 0 || isFinite(b.minNoteX));

        let prevRightX = sys.leftX;
        validBuckets.forEach((b, idx) => {
            const isFirst = idx === 0;
            const isLast = idx === validBuckets.length - 1;
            const leftX = isFirst ? sys.leftX : prevRightX;

            let rightX;
            if (b.barXs.length > 0) {
                // Closing barline is the rightmost barline tagged with this measure
                rightX = Math.max(...b.barXs);
                if (isLast && Math.abs(sys.rightX - rightX) < 12) {
                    rightX = sys.rightX;
                }
            } else if (isLast) {
                rightX = sys.rightX;
            } else {
                const next = validBuckets[idx + 1];
                const currEnd = isFinite(b.maxNoteX) ? b.maxNoteX : leftX + 40;
                const nextStart = next && isFinite(next.minNoteX) ? next.minNoteX : currEnd + 16;
                rightX = (currEnd + nextStart) / 2;
            }

            if (rightX <= leftX + 6) {
                rightX = isLast ? sys.rightX : leftX + 24;
            }

            result.push({
                num: globalNum++,
                lineIndex: lineIdx,
                measureInLine: b.m,
                leftX,
                rightX,
                topY: sys.topY,
                bottomY: sys.bottomY,
                startMs: null,
                endMs: null,
                startFraction: 0,
                endFraction: 1
            });

            prevRightX = rightX;
        });
    });

    return result;
}

/**
 * Populates tempo-independent startMs/endMs and normalized fractions for every measure.
 */
function attachMeasureTimings(measureList, visualObj) {
    totalScoreMs = 0;
    if (!visualObj || measureList.length === 0) return;

    const lineMeasureToIdx = new Map();
    lineMeasureToGlobalNum.clear();
    measureList.forEach((m, idx) => {
        const key = `${m.lineIndex}:${m.measureInLine}`;
        lineMeasureToIdx.set(key, idx);
        lineMeasureToGlobalNum.set(key, m.num);
    });

    const baseMsPerMeasure = (typeof visualObj.millisecondsPerMeasure === 'function')
        ? (visualObj.millisecondsPerMeasure() || 2000)
        : 2000;

    let rawTimings = visualObj.noteTimings;
    if ((!rawTimings || rawTimings.length === 0) && window.ABCJS && ABCJS.TimingCallbacks) {
        try {
            const tc = new ABCJS.TimingCallbacks(visualObj, { eventCallback: () => {} });
            rawTimings = tc.noteTimings;
        } catch (e) {}
    }

    if (rawTimings && rawTimings.length > 0) {
        // Snapshot immutable 100%-tempo base milliseconds before any user tempo/warp changes
        rawTimings.forEach(ev => {
            if (!ev || typeof ev.milliseconds !== 'number') return;
            if (typeof ev._baseMs !== 'number') {
                ev._baseMs = ev.milliseconds;
            }
            const evStart = ev._baseMs;
            let evDur = 0;
            if (typeof ev.duration === 'number' && ev.duration > 0) {
                evDur = ev.duration <= 4.0 ? ev.duration * baseMsPerMeasure : ev.duration;
            }
            totalScoreMs = Math.max(totalScoreMs, evStart);

            if (!ev.elements) return;
            let matchedIdx = null;
            for (const noteArr of ev.elements) {
                if (!Array.isArray(noteArr)) continue;
                for (const node of noteArr) {
                    const { line, measure } = parseLineAndMeasure(node);
                    if (line !== null && measure !== null) {
                        const idx = lineMeasureToIdx.get(`${line}:${measure}`);
                        if (idx !== undefined) {
                            matchedIdx = idx;
                            break;
                        }
                    }
                }
                if (matchedIdx !== null) break;
            }

            if (matchedIdx !== null) {
                const m = measureList[matchedIdx];
                m.startMs = m.startMs === null ? evStart : Math.min(m.startMs, evStart);
                m.endMs = m.endMs === null ? (evStart + evDur) : Math.max(m.endMs, evStart + evDur);
            }
        });
    }

    if (totalScoreMs <= 0 && typeof visualObj.getTotalTime === 'function') {
        const totalSec = visualObj.getTotalTime();
        if (totalSec > 0) totalScoreMs = totalSec * 1000;
    }
    if (totalScoreMs <= 0) {
        totalScoreMs = measureList.length * baseMsPerMeasure;
    }

    // Fill missing/rest-only measures and snap contiguous boundaries
    for (let i = 0; i < measureList.length; i++) {
        const m = measureList[i];
        if (m.startMs === null) {
            m.startMs = i === 0 ? 0 : (measureList[i - 1].endMs ?? (i * baseMsPerMeasure));
        }
        if (m.endMs === null || m.endMs <= m.startMs) {
            m.endMs = Math.min(totalScoreMs, m.startMs + baseMsPerMeasure);
        }
    }

    // Extend each measure's endMs to the exact start of the next measure so trailing beats/rests ring out
    for (let i = 0; i < measureList.length; i++) {
        const m = measureList[i];
        const next = measureList[i + 1];
        if (next && next.startMs > m.startMs) {
            m.endMs = next.startMs;
        } else if (!next) {
            m.endMs = Math.max(m.endMs, totalScoreMs);
        }
        m.startFraction = totalScoreMs > 0 ? Math.max(0, Math.min(0.999, m.startMs / totalScoreMs)) : 0;
        m.endFraction = totalScoreMs > 0 ? Math.max(0, Math.min(1, m.endMs / totalScoreMs)) : 1;
    }
}

/**
 * Handles click/tap on a measure number button (Option A contiguous selection).
 */
function handleMeasureClick(measureNum) {
    const { startMeasure, endMeasure } = state.measureLoop;

    if (startMeasure === null || endMeasure === null) {
        setMeasureLoop(measureNum, measureNum);
    } else if (startMeasure === endMeasure) {
        if (measureNum === startMeasure) {
            clearMeasureLoop();
        } else {
            setMeasureLoop(Math.min(startMeasure, measureNum), Math.max(endMeasure, measureNum));
        }
    } else {
        if (measureNum === startMeasure) {
            // Shrink from left by 1 bar
            setMeasureLoop(startMeasure + 1, endMeasure);
        } else if (measureNum === endMeasure) {
            // Shrink from right by 1 bar
            setMeasureLoop(startMeasure, endMeasure - 1);
        } else if (measureNum < startMeasure || measureNum > endMeasure) {
            // Expand range to include clicked bar
            setMeasureLoop(Math.min(startMeasure, measureNum), Math.max(endMeasure, measureNum));
        } else {
            // Interior bar clicked: quick 1-tap clear
            clearMeasureLoop();
        }
    }

    renderMeasureLoopOverlay();
    notifyChange();
}

/**
 * Draws/updates the highlight rectangles (behind notes) and clickable measure numbers (on top).
 */
export function renderMeasureLoopOverlay() {
    const svg = document.querySelector('#paper svg');
    if (!svg) return;

    svg.querySelector('#measure-highlight-layer')?.remove();
    svg.querySelector('#measure-numbers-layer')?.remove();

    if (measures.length === 0) return;

    const { startMeasure, endMeasure } = state.measureLoop;
    const hasSelection = startMeasure !== null && endMeasure !== null;

    // 1. Highlight rectangles layer (inserted at bottom of SVG so music stays crisp on top)
    const highlightLayer = document.createElementNS(SVG_NS, 'g');
    highlightLayer.setAttribute('id', 'measure-highlight-layer');

    if (hasSelection) {
        // Group selected measures by system line so adjacent bars on the same line merge into one rectangle
        const selectedByLine = new Map();
        measures.forEach(m => {
            if (m.num >= startMeasure && m.num <= endMeasure) {
                if (!selectedByLine.has(m.lineIndex)) selectedByLine.set(m.lineIndex, []);
                selectedByLine.get(m.lineIndex).push(m);
            }
        });

        selectedByLine.forEach(lineMeasures => {
            const first = lineMeasures[0];
            const last = lineMeasures[lineMeasures.length - 1];
            const padTop = 31;
            const padBottom = 14;
            const rectY = Math.max(2, first.topY - padTop);
            const rectH = (first.bottomY - rectY) + padBottom;

            const rect = document.createElementNS(SVG_NS, 'rect');
            rect.setAttribute('class', 'measure-loop-highlight');
            rect.setAttribute('x', first.leftX.toFixed(2));
            rect.setAttribute('y', rectY.toFixed(2));
            rect.setAttribute('width', Math.max(12, last.rightX - first.leftX).toFixed(2));
            rect.setAttribute('height', Math.max(24, rectH).toFixed(2));
            rect.setAttribute('rx', '7');
            rect.setAttribute('ry', '7');
            highlightLayer.appendChild(rect);
        });
    }

    if (svg.firstChild) {
        svg.insertBefore(highlightLayer, svg.firstChild);
    } else {
        svg.appendChild(highlightLayer);
    }

    // 2. Clickable measure numbers layer (on top of SVG)
    const numbersLayer = document.createElementNS(SVG_NS, 'g');
    numbersLayer.setAttribute('id', 'measure-numbers-layer');

    measures.forEach(m => {
        const isSelected = hasSelection && m.num >= startMeasure && m.num <= endMeasure;
        const g = document.createElementNS(SVG_NS, 'g');
        g.setAttribute('class', isSelected ? 'measure-num-btn selected' : 'measure-num-btn');
        g.setAttribute('role', 'button');
        g.setAttribute('tabindex', '0');
        g.setAttribute('aria-label', `Measure ${m.num}${isSelected ? ' selected' : ''}`);

        const label = String(m.num);
        const pillW = label.length >= 3 ? 25 : (label.length === 2 ? 20 : 16);
        const pillH = 14;
        const pillX = m.leftX + 5;
        const pillY = Math.max(2, m.topY - 28);

        // Generous invisible touch/click target for mobile + desktop
        const hit = document.createElementNS(SVG_NS, 'rect');
        hit.setAttribute('class', 'measure-num-hit');
        hit.setAttribute('x', (pillX - 6).toFixed(2));
        hit.setAttribute('y', (pillY - 6).toFixed(2));
        hit.setAttribute('width', (pillW + 12).toFixed(2));
        hit.setAttribute('height', (pillH + 12).toFixed(2));
        hit.setAttribute('rx', '6');
        g.appendChild(hit);

        // Visible pill background (transparent when unselected, warm amber when selected)
        const pill = document.createElementNS(SVG_NS, 'rect');
        pill.setAttribute('class', 'measure-num-pill');
        pill.setAttribute('x', pillX.toFixed(2));
        pill.setAttribute('y', pillY.toFixed(2));
        pill.setAttribute('width', String(pillW));
        pill.setAttribute('height', String(pillH));
        pill.setAttribute('rx', '4');
        pill.setAttribute('ry', '4');
        g.appendChild(pill);

        // Measure number text (explicit stroke="none" prevents inheriting ABCJS's root svg stroke="currentColor")
        const text = document.createElementNS(SVG_NS, 'text');
        text.setAttribute('class', 'measure-num-text');
        text.setAttribute('stroke', 'none');
        text.setAttribute('x', (pillX + pillW / 2).toFixed(2));
        text.setAttribute('y', (pillY + pillH / 2 + 0.5).toFixed(2));
        text.setAttribute('text-anchor', 'middle');
        text.setAttribute('dominant-baseline', 'central');
        text.textContent = label;
        g.appendChild(text);

        g.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            handleMeasureClick(m.num);
        });

        g.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                e.stopPropagation();
                handleMeasureClick(m.num);
            }
        });

        numbersLayer.appendChild(g);
    });

    svg.appendChild(numbersLayer);
}

/**
 * Determines the 1-based global measure number of an ABCJS playback event from its SVG elements.
 * 100% independent of tempo warp or event millisecond scaling.
 */
export function getEventMeasureNumber(ev) {
    if (!ev || !ev.elements || lineMeasureToGlobalNum.size === 0) return null;
    for (const noteArr of ev.elements) {
        if (!Array.isArray(noteArr)) continue;
        for (const node of noteArr) {
            const { line, measure } = parseLineAndMeasure(node);
            if (line !== null && measure !== null) {
                const num = lineMeasureToGlobalNum.get(`${line}:${measure}`);
                if (num !== undefined) return num;
            }
        }
    }
    return null;
}

/**
 * Returns the active selected measure loop timing info, or null if no range is selected.
 */
export function getActiveMeasureRange() {
    const { startMeasure, endMeasure } = state.measureLoop;
    if (startMeasure === null || endMeasure === null || measures.length === 0) return null;

    const startM = measures.find(m => m.num === startMeasure);
    const endM = measures.find(m => m.num === endMeasure);
    if (!startM || !endM) return null;

    return {
        startMeasure,
        endMeasure,
        startMs: startM.startMs,
        endMs: endM.endMs,
        startFraction: startM.startFraction,
        endFraction: endM.endFraction,
        totalScoreMs
    };
}

export function clearActiveMeasureRange() {
    if (state.measureLoop.startMeasure === null) return;
    clearMeasureLoop();
    renderMeasureLoopOverlay();
    notifyChange();
}

/**
 * Initializes measure geometry, timings, and SVG overlays for the active score.
 */
export function setupMeasureLoopForScore(visualObj) {
    const svg = document.querySelector('#paper svg');
    if (!svg || !visualObj) {
        measures = [];
        totalScoreMs = 0;
        return;
    }

    measures = extractMeasureGeometry(svg);
    attachMeasureTimings(measures, visualObj);

    // Clamp or clear stale selection if tune changed length
    if (state.measureLoop.startMeasure !== null) {
        const maxM = measures.length;
        if (maxM === 0 || state.measureLoop.startMeasure > maxM) {
            clearMeasureLoop();
        } else if (state.measureLoop.endMeasure > maxM) {
            setMeasureLoop(state.measureLoop.startMeasure, maxM);
        }
    }

    renderMeasureLoopOverlay();
    notifyChange();
}
