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
});
