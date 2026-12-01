import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startE2EEnvironment } from '../helpers/e2e-harness.js';

describe('61-Key Piano, Voices, Sustain, Wait Mode & Timing Coach', () => {
    let env;

    before(async () => {
        env = await startE2EEnvironment();
    });

    after(async () => {
        await env?.close();
    });

    it('toggles 61-key tray, switches voice & sustain, and exercises Wait Mode & Timing Coach with synthetic MIDI', async () => {
        const session = await env.openPage();

        try {
            const { page } = session;

            // 1. Switch piano voice via dropdown BEFORE clicking a key (avoids smplr CDN sample fetch)
            await page.locator('#btn-piano-voice').click();
            await page.waitForSelector('#voice-dropdown-menu:not(.hidden)');
            await page.locator('.voice-option[data-value="upright_warm"]').click();
            assert.equal(await page.locator('#current-voice-label').textContent(), 'Warm Upright');

            // 2. Toggle piano tray with K, verify 61 keys (C2=36..C7=96), and click C4
            await page.keyboard.press('k');
            assert.equal(await page.locator('#piano-dock').evaluate(el => el.classList.contains('open')), true);
            assert.equal(await page.locator('#piano-keyboard .piano-key').count(), 61);
            await page.locator('#piano-keyboard .piano-key[data-midi="60"]').click();

            // 3. Toggle sustain pedal
            const sustainBtn = page.locator('#btn-toggle-sustain');
            const initialSustain = await sustainBtn.evaluate(el => el.classList.contains('active'));
            await sustainBtn.click();
            assert.equal(await sustainBtn.evaluate(el => el.classList.contains('active')), !initialSustain);

            // 4. Toggle Timing Coach (T)
            await page.keyboard.press('t');
            await page.keyboard.press('t');

            // 5. Toggle Wait Mode (W) immediately without needing to press Play first
            await page.keyboard.press('w');
            const waitText = await page.locator('#wait-mode-label').textContent();
            assert.match(waitText || '', /^Wait:\s*1\/\d+/);
            assert.ok((await page.locator('#piano-keyboard .piano-key.wait-target').count()) >= 1);

            const targetMidi = await page.locator('#piano-keyboard .piano-key.wait-target').first().getAttribute('data-midi');
            await page.evaluate((midi) => {
                return import('./js/midi-engine.js').then((mod) => {
                    mod.dispatchMidiNote(Number(midi), 95, true, 'usb');
                    mod.dispatchMidiNote(Number(midi), 0, false, 'usb');
                });
            }, targetMidi);

            // Turn Wait Mode off
            await page.keyboard.press('w');
            assert.equal(await page.locator('#wait-mode-label').textContent(), 'Wait');

            session.assertHealthy();
        } finally {
            await session.close();
        }
    });

    it('respects selected BPM tempo in Timing Coach silent runner and engraves timing marks', async () => {
        const session = await env.openPage();

        try {
            const { page } = session;

            // Use physical-model voice to avoid external CDN sample downloads
            await page.locator('#btn-piano-voice').click();
            await page.waitForSelector('#voice-dropdown-menu:not(.hidden)');
            await page.locator('.voice-option[data-value="upright_warm"]').click();

            // Enable Timing Mode (T)
            await page.keyboard.press('t');

            // Change tempo from 100 BPM to 50 BPM (half speed: quarter note = 1200ms instead of 600ms)
            const bpmInput = page.locator('.bpm-pill input');
            await bpmInput.fill('50');
            await bpmInput.dispatchEvent('change');
            await bpmInput.blur();

            // Trigger first note (C4 = MIDI 60) via synthetic MIDI to auto-start silent tempo runner
            await page.evaluate(() => {
                return import('./js/midi-engine.js').then((mod) => {
                    mod.dispatchMidiNote(60, 95, true, 'usb');
                    mod.dispatchMidiNote(60, 0, false, 'usb');
                });
            });

            // Timing mark should be engraved on the SVG overlay immediately
            await page.waitForSelector('#paper svg #timing-overlay-layer circle.timing-mark', { timeout: 3000 });
            const initialSelectedIndex = await page.evaluate(() => {
                const notes = Array.from(document.querySelectorAll('#paper svg .abcjs-note'));
                return notes.findIndex(n => n.classList.contains('abcjs-note_selected'));
            });
            assert.equal(initialSelectedIndex, 0, 'Expected first note highlighted at t=0');

            // At 700ms: past 100%-tempo beat 2 (600ms), well before 50%-tempo beat 2 (1200ms)
            await page.waitForTimeout(700);
            const midSelectedIndex = await page.evaluate(() => {
                const notes = Array.from(document.querySelectorAll('#paper svg .abcjs-note'));
                return notes.findIndex(n => n.classList.contains('abcjs-note_selected'));
            });
            assert.equal(midSelectedIndex, 0, `Expected note 0 still highlighted at 700ms under 50 BPM, got index ${midSelectedIndex}`);

            // After another 700ms (~1400ms total): should have advanced to note index 1
            await page.waitForTimeout(700);
            const laterSelectedIndex = await page.evaluate(() => {
                const notes = Array.from(document.querySelectorAll('#paper svg .abcjs-note'));
                return notes.findIndex(n => n.classList.contains('abcjs-note_selected'));
            });
            assert.ok(laterSelectedIndex >= 1, `Expected highlight to advance after 1200ms at 50 BPM, got index ${laterSelectedIndex}`);

            // Turn Timing Mode off cleanly
            await page.keyboard.press('t');
            session.assertHealthy();
        } finally {
            await session.close();
        }
    });
});
