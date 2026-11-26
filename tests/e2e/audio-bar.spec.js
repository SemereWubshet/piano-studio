import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startE2EEnvironment } from '../helpers/e2e-harness.js';

const AUDIO_PROFILES = [
    { name: 'Default Desktop', viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false, isCompactWidth: false, isNarrow: false },
    { name: 'Compact', viewport: { width: 700, height: 800 }, isMobile: false, hasTouch: false, isCompactWidth: true, isNarrow: false },
    { name: 'Mobile Portrait', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, isCompactWidth: true, isNarrow: true },
    { name: 'Narrow Mobile (Fold)', viewport: { width: 344, height: 882 }, isMobile: true, hasTouch: true, isCompactWidth: true, isNarrow: true },
    { name: 'Mobile Landscape', viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, isCompactWidth: false, isNarrow: false }
];

describe('Audio Bar & Seeker Integrity (All Modes)', () => {
    let env;

    before(async () => {
        env = await startE2EEnvironment();
    });

    after(async () => {
        await env?.close();
    });

    for (const profile of AUDIO_PROFILES) {
        it(`keeps all audio bar controls & seeker aligned without clipping in ${profile.name}`, async () => {
            const session = await env.openPage({
                viewport: profile.viewport,
                isMobile: profile.isMobile,
                hasTouch: profile.hasTouch
            });

            try {
                const { page } = session;
                const barBox = await page.locator('#audio-bar').boundingBox();
                assert.ok(barBox && barBox.width > 200 && barBox.height > 40);

                const requiredSelectors = [
                    '.bpm-pill',
                    '.abcjs-midi-reset',
                    '.abcjs-midi-start',
                    '.abcjs-midi-loop',
                    '.abcjs-midi-progress-background',
                    '#lead-in-container'
                ];

                for (const sel of requiredSelectors) {
                    const loc = page.locator(sel).first();
                    assert.equal(await loc.isVisible(), true, `${sel} should be visible in ${profile.name}`);
                    const box = await loc.boundingBox();
                    assert.ok(box && box.width > 0 && box.height > 0, `${sel} missing bounding box in ${profile.name}`);
                    assert.ok(
                        box.x >= barBox.x - 2 && box.x + box.width <= barBox.x + barBox.width + 2,
                        `${sel} overflows #audio-bar horizontally in ${profile.name}: control=[${box.x}, ${box.x + box.width}], bar=[${barBox.x}, ${barBox.x + barBox.width}]`
                    );
                }

                const trackBox = await page.locator('.abcjs-midi-progress-background').boundingBox();
                assert.ok(trackBox.width >= 100, `Seeker track too narrow (${trackBox.width}px) in ${profile.name}`);

                if (profile.isCompactWidth) {
                    assert.equal(await page.locator('.abcjs-midi-clock').isVisible(), false);
                    assert.ok(
                        trackBox.y <= barBox.y + 8,
                        `Expected top-edge seeker in ${profile.name}, got track.y=${trackBox.y}, bar.y=${barBox.y}`
                    );
                } else {
                    assert.equal(await page.locator('.abcjs-midi-clock').isVisible(), true);
                    const total = await page.locator('.abcjs-midi-clock').getAttribute('data-total');
                    if (total) {
                        assert.match(total, /^\d+:\d{2}$/);
                    }
                }

                if (profile.isNarrow) {
                    assert.equal(await page.locator('.bpm-pill .bpm-eq').isVisible(), false);
                }

                session.assertHealthy();
            } finally {
                await session.close();
            }
        });
    }

    for (const mode of [
        { name: 'Default Desktop', viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false },
        { name: 'Mobile Portrait', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }
    ]) {
        it(`supports seeker click & drag, BPM sync, repeat, lead-in, and play/pause in ${mode.name}`, async () => {
            const session = await env.openPage({
                viewport: mode.viewport,
                isMobile: mode.isMobile,
                hasTouch: mode.hasTouch
            });

            try {
                const { page } = session;

                // 1. Seeker click & drag updates indicator position without errors
                const track = page.locator('.abcjs-midi-progress-background');
                const trackBox = await track.boundingBox();
                assert.ok(trackBox && trackBox.width >= 100);

                const startX = trackBox.x + trackBox.width * 0.2;
                const endX = trackBox.x + trackBox.width * 0.75;
                const centerY = trackBox.y + trackBox.height / 2;

                await page.mouse.click(trackBox.x + trackBox.width * 0.5, centerY);
                const leftAfterClick = await page.locator('.abcjs-midi-progress-indicator').evaluate(el => parseFloat(el.style.left || '0'));
                assert.ok(leftAfterClick >= 40 && leftAfterClick <= 60, `Expected ~50% after click, got ${leftAfterClick}%`);

                await page.mouse.move(startX, centerY);
                await page.mouse.down();
                await page.mouse.move(endX, centerY, { steps: 6 });
                await page.mouse.up();
                const leftAfterDrag = await page.locator('.abcjs-midi-progress-indicator').evaluate(el => parseFloat(el.style.left || '0'));
                assert.ok(leftAfterDrag >= 65 && leftAfterDrag <= 85, `Expected ~75% after drag, got ${leftAfterDrag}%`);

                // 2. BPM pill syncs to .abcjs-midi-tempo
                const bpmInput = page.locator('.bpm-pill input');
                const initialWarp = await page.locator('.abcjs-midi-tempo').inputValue();
                await bpmInput.fill('150');
                await bpmInput.dispatchEvent('change');
                const updatedWarp = await page.locator('.abcjs-midi-tempo').inputValue();
                assert.notEqual(updatedWarp, initialWarp);

                // 3. Lead-in +/- steppers and instant playback when set to 0
                await page.locator('#lead-in-input').fill('0');
                await page.locator('#lead-in-input').dispatchEvent('change');
                await page.locator('#lead-in-plus').click();
                assert.equal(await page.locator('#lead-in-input').inputValue(), '1');
                await page.locator('#lead-in-minus').click();
                assert.equal(await page.locator('#lead-in-input').inputValue(), '0');

                // 4. Repeat toggle (R) and Play / Pause (P) + Reset
                await page.keyboard.press('r');
                assert.equal(await page.locator('.abcjs-midi-loop').evaluate(el => el.classList.contains('abcjs-pushed')), true);

                await page.keyboard.press('p');
                await page.waitForSelector('.abcjs-midi-start.abcjs-pushed', { timeout: 3000 });
                await page.keyboard.press('p');
                await page.locator('.abcjs-midi-reset').click();

                session.assertHealthy();
            } finally {
                await session.close();
            }
        });
    }
});
