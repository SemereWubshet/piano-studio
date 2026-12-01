import fs from 'node:fs';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startE2EEnvironment } from '../helpers/e2e-harness.js';

const PROFILES = [
    { name: 'Default Desktop', viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false, overlaySidebar: false },
    { name: 'Compact', viewport: { width: 700, height: 800 }, isMobile: false, hasTouch: false, overlaySidebar: true },
    { name: 'Mobile Portrait', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, overlaySidebar: true }
];

describe('Tune Audio Export (Download song — MP3 & WAV)', () => {
    let env;

    before(async () => {
        env = await startE2EEnvironment();
    });

    after(async () => {
        await env?.close();
    });

    for (const profile of PROFILES) {
        it(`opens Download song modal cleanly and downloads WAV in ${profile.name}`, async () => {
            const session = await env.openPage({
                viewport: profile.viewport,
                isMobile: profile.isMobile,
                hasTouch: profile.hasTouch
            });

            try {
                const { page } = session;

                if (profile.overlaySidebar) {
                    await page.locator('#btn-expand-sidebar').click();
                    await page.waitForSelector('#sidebar.mobile-open');
                }

                // Hover/reveal tune options button on first tune and click it
                const firstTuneRow = page.locator('.tune-item-row').first();
                await firstTuneRow.hover();
                await firstTuneRow.locator('button[aria-label="Tune options"]').click({ force: true });

                await page.locator('.sidebar-context-menu button', { hasText: 'Download song' }).click();

                const dialog = page.locator('dialog.audio-export-dialog[open]');
                await dialog.waitFor({ state: 'visible' });

                // Modal fits cleanly inside viewport width
                const box = await dialog.boundingBox();
                assert.ok(box && box.x >= 0 && box.x + box.width <= profile.viewport.width + 1, `Modal overflowed in ${profile.name}: ${JSON.stringify(box)}`);

                // Defaults: MP3 selected, tempo populated
                assert.equal(await dialog.locator('#export-song-ext').textContent(), '.mp3');
                const bpmVal = Number(await dialog.locator('#export-song-bpm').inputValue());
                assert.ok(bpmVal >= 20 && bpmVal <= 300);

                // Switch to WAV, change tempo, and verify real file download
                await dialog.locator('.export-fmt-btn[data-format="wav"]').click();
                assert.equal(await dialog.locator('#export-song-ext').textContent(), '.wav');
                await dialog.locator('#export-song-bpm').fill('90');

                const [download] = await Promise.all([
                    page.waitForEvent('download', { timeout: 15000 }),
                    dialog.locator('.export-submit-btn').click()
                ]);

                assert.match(download.suggestedFilename(), /\.wav$/);
                const dlPath = await download.path();
                const bytes = fs.readFileSync(dlPath);
                assert.ok(bytes.byteLength > 1000, `Expected non-empty WAV file, got ${bytes.byteLength} bytes`);
                assert.equal(bytes.subarray(0, 4).toString('ascii'), 'RIFF');

                session.assertHealthy();
            } finally {
                await session.close();
            }
        });
    }

    it('exports a valid MP3 file on Desktop when MP3 (default) is selected', async () => {
        const session = await env.openPage();

        try {
            const { page } = session;
            const firstTuneRow = page.locator('.tune-item-row').first();
            await firstTuneRow.hover();
            await firstTuneRow.locator('button[aria-label="Tune options"]').click({ force: true });
            await page.locator('.sidebar-context-menu button', { hasText: 'Download song' }).click();

            const dialog = page.locator('dialog.audio-export-dialog[open]');
            await dialog.waitFor({ state: 'visible' });
            assert.equal(await dialog.locator('#export-song-ext').textContent(), '.mp3');

            const [download] = await Promise.all([
                page.waitForEvent('download', { timeout: 20000 }),
                dialog.locator('.export-submit-btn').click()
            ]);

            assert.match(download.suggestedFilename(), /\.mp3$/);
            const dlPath = await download.path();
            const bytes = fs.readFileSync(dlPath);
            assert.ok(bytes.byteLength > 1000, `Expected non-empty MP3 file, got ${bytes.byteLength} bytes`);

            session.assertHealthy();
        } finally {
            await session.close();
        }
    });

    it('exports a valid MIDI (.mid) file when MIDI format is selected', async () => {
        const session = await env.openPage();

        try {
            const { page } = session;
            const firstTuneRow = page.locator('.tune-item-row').first();
            await firstTuneRow.hover();
            await firstTuneRow.locator('button[aria-label="Tune options"]').click({ force: true });
            await page.locator('.sidebar-context-menu button', { hasText: 'Download song' }).click();

            const dialog = page.locator('dialog.audio-export-dialog[open]');
            await dialog.waitFor({ state: 'visible' });

            await dialog.locator('.export-fmt-btn[data-format="mid"]').click();
            assert.equal(await dialog.locator('#export-song-ext').textContent(), '.mid');

            const [download] = await Promise.all([
                page.waitForEvent('download', { timeout: 10000 }),
                dialog.locator('.export-submit-btn').click()
            ]);

            assert.match(download.suggestedFilename(), /\.mid$/);
            const dlPath = await download.path();
            const bytes = fs.readFileSync(dlPath);
            assert.ok(bytes.byteLength > 50, `Expected non-empty MIDI file, got ${bytes.byteLength} bytes`);
            // Standard MIDI header: "MThd"
            assert.equal(bytes.subarray(0, 4).toString('ascii'), 'MThd');

            session.assertHealthy();
        } finally {
            await session.close();
        }
    });

    it('exports a valid ZIP archive of songs from score-level Export music menu', async () => {
        const session = await env.openPage();

        try {
            const { page } = session;
            const scoreHeader = page.locator('.score-header', { hasText: 'fixture_multi' });
            await scoreHeader.hover();
            await scoreHeader.locator('button[aria-label="File options"]').click({ force: true });
            await page.locator('.sidebar-context-menu button', { hasText: 'Export music' }).click();

            const dialog = page.locator('dialog.audio-export-folder-dialog[open]');
            await dialog.waitFor({ state: 'visible' });

            // Both tunes in fixture_multi.abc should be checked by default with editable per-song BPM inputs
            assert.equal(await dialog.locator('#export-music-list input[type="checkbox"]:checked').count(), 2);
            assert.equal(await dialog.locator('#export-music-count').textContent(), '2 songs');

            const rowBpmInputs = dialog.locator('#export-music-list .export-row-bpm input');
            assert.equal(await rowBpmInputs.count(), 2);
            assert.equal(await rowBpmInputs.nth(0).inputValue(), '100');
            assert.equal(await rowBpmInputs.nth(1).inputValue(), '120');

            // Set drastically different BPMs (60 vs 180) and verify each exported file reflects its own tempo
            await rowBpmInputs.nth(0).fill('60');
            await rowBpmInputs.nth(1).fill('180');

            // Switch to WAV for fast verification and download ZIP
            await dialog.locator('.export-fmt-btn[data-format="wav"]').click();
            const [download] = await Promise.all([
                page.waitForEvent('download', { timeout: 25000 }),
                dialog.locator('.export-submit-btn').click()
            ]);

            assert.equal(download.suggestedFilename(), 'fixture_multi.zip');
            const dlPath = await download.path();
            const bytes = fs.readFileSync(dlPath);
            assert.ok(bytes.byteLength > 2000, `Expected non-empty ZIP archive, got ${bytes.byteLength} bytes`);
            // ZIP magic bytes: "PK"
            assert.equal(bytes.subarray(0, 2).toString('ascii'), 'PK');

            // Inspect entry sizes inside the ZIP: 60 BPM song (4 measures) must be > 2x larger than 180 BPM song (4 measures)
            const entrySizes = await page.evaluate(async (base64Zip) => {
                const bin = Uint8Array.from(atob(base64Zip), c => c.charCodeAt(0));
                const zip = await window.JSZip.loadAsync(bin);
                const sizes = {};
                for (const [name, f] of Object.entries(zip.files)) {
                    const data = await f.async('uint8array');
                    sizes[name] = data.byteLength;
                }
                return sizes;
            }, bytes.toString('base64'));

            assert.ok(entrySizes['Fixture-Prelude.wav'] > entrySizes['Fixture-Etude.wav'] * 2,
                `Expected 60 BPM song to be >2x larger than 180 BPM song, got ${JSON.stringify(entrySizes)}`);

            session.assertHealthy();
        } finally {
            await session.close();
        }
    });

    it('exports a library ZIP with nested score folders from the top backup menu', async () => {
        const session = await env.openPage();

        try {
            const { page } = session;
            await page.locator('#btn-backup-menu').click();
            await page.locator('.sidebar-context-menu button', { hasText: 'Export music' }).click();

            const dialog = page.locator('dialog.audio-export-folder-dialog[open]');
            await dialog.waitFor({ state: 'visible' });

            // Both score folders (fixture_multi and sample) should be checked by default
            assert.equal(await dialog.locator('#export-all-list input[type="checkbox"]:checked').count(), 2);
            assert.equal(await dialog.locator('#export-all-count').textContent(), '2 folders · 3 songs');

            await dialog.locator('.export-fmt-btn[data-format="wav"]').click();
            const [download] = await Promise.all([
                page.waitForEvent('download', { timeout: 25000 }),
                dialog.locator('.export-submit-btn').click()
            ]);

            assert.equal(download.suggestedFilename(), 'piano-studio-music.zip');
            const dlPath = await download.path();
            const bytes = fs.readFileSync(dlPath);
            assert.equal(bytes.subarray(0, 2).toString('ascii'), 'PK');

            const filePaths = await page.evaluate(async (base64Zip) => {
                const bin = Uint8Array.from(atob(base64Zip), c => c.charCodeAt(0));
                const zip = await window.JSZip.loadAsync(bin);
                return Object.keys(zip.files).filter(k => !zip.files[k].dir).sort();
            }, bytes.toString('base64'));

            assert.deepEqual(filePaths, [
                'fixture_multi/Fixture-Etude.wav',
                'fixture_multi/Fixture-Prelude.wav',
                'sample/Hot-Cross-Buns.wav'
            ]);

            session.assertHealthy();
        } finally {
            await session.close();
        }
    });
});
