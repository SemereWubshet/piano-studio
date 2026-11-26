import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startE2EEnvironment } from '../helpers/e2e-harness.js';

describe('Zoom & Focus Mode', () => {
    let env;

    before(async () => {
        env = await startE2EEnvironment();
    });

    after(async () => {
        await env?.close();
    });

    it('synchronizes zoom controls (+, -, 0, pill buttons) and toggles Focus Mode (F / Esc)', async () => {
        const session = await env.openPage();

        try {
            const { page } = session;

            assert.equal(await page.locator('#zoom-level-text').textContent(), '100%');
            assert.equal(await page.locator('#focus-zoom-level').textContent(), '100%');

            await page.locator('#btn-zoom-in').click();
            await page.waitForFunction(() => document.getElementById('zoom-level-text')?.textContent === '105%');
            assert.equal(await page.locator('#zoom-level-text').textContent(), '105%');
            assert.equal(await page.locator('#focus-zoom-level').textContent(), '105%');

            await page.locator('#btn-zoom-out').click();
            await page.waitForFunction(() => document.getElementById('zoom-level-text')?.textContent === '100%');
            assert.equal(await page.locator('#zoom-level-text').textContent(), '100%');

            await page.keyboard.press('=');
            await page.waitForFunction(() => document.getElementById('zoom-level-text')?.textContent === '105%');
            assert.equal(await page.locator('#zoom-level-text').textContent(), '105%');

            await page.keyboard.press('0');
            await page.waitForFunction(() => document.getElementById('zoom-level-text')?.textContent === '100%');
            assert.equal(await page.locator('#zoom-level-text').textContent(), '100%');

            // Enter Focus Mode with F
            await page.keyboard.press('f');
            assert.equal(await page.evaluate(() => document.body.classList.contains('focus-mode')), true);
            assert.equal(await page.locator('#focus-controls').isVisible(), true);

            // Exit Focus Mode with Esc
            await page.keyboard.press('Escape');
            assert.equal(await page.evaluate(() => document.body.classList.contains('focus-mode')), false);

            session.assertHealthy();
        } finally {
            await session.close();
        }
    });

    it('supports two-finger touchscreen pinch-to-zoom in Normal and Focus modes on mobile', async () => {
        const session = await env.openPage({
            viewport: { width: 390, height: 844 },
            isMobile: true,
            hasTouch: true
        });

        async function dispatchPinch(page, startDist, endDist) {
            await page.evaluate(({ startD, endD }) => {
                const wrapper = document.getElementById('sheet-wrapper');
                const rect = wrapper.getBoundingClientRect();
                const cx = rect.left + rect.width / 2;
                const cy = rect.top + rect.height / 2;

                const makeTouches = (dist) => {
                    const half = dist / 2;
                    return [
                        new Touch({ identifier: 1, target: wrapper, clientX: cx - half, clientY: cy, pageX: cx - half, pageY: cy }),
                        new Touch({ identifier: 2, target: wrapper, clientX: cx + half, clientY: cy, pageX: cx + half, pageY: cy })
                    ];
                };

                const startTouches = makeTouches(startD);
                wrapper.dispatchEvent(new TouchEvent('touchstart', {
                    bubbles: true,
                    cancelable: true,
                    touches: startTouches,
                    targetTouches: startTouches,
                    changedTouches: startTouches
                }));

                const moveTouches = makeTouches(endD);
                wrapper.dispatchEvent(new TouchEvent('touchmove', {
                    bubbles: true,
                    cancelable: true,
                    touches: moveTouches,
                    targetTouches: moveTouches,
                    changedTouches: moveTouches
                }));

                wrapper.dispatchEvent(new TouchEvent('touchend', {
                    bubbles: true,
                    cancelable: true,
                    touches: [],
                    targetTouches: [],
                    changedTouches: moveTouches
                }));
            }, { startD: startDist, endD: endDist });
        }

        try {
            const { page } = session;

            // Normal mode: pinch out (100px -> 160px) should zoom in to 160%
            assert.equal(await page.locator('#zoom-level-text').textContent(), '100%');
            await dispatchPinch(page, 100, 160);
            assert.equal(await page.locator('#zoom-level-text').textContent(), '160%');

            // Pinch in (160px -> 100px) should zoom back to 100%
            await dispatchPinch(page, 160, 100);
            assert.equal(await page.locator('#zoom-level-text').textContent(), '100%');

            // Enter Focus Mode via mobile options menu and pinch out again
            await page.locator('#btn-mobile-more').click();
            await page.locator('#sheet-row-focus').click();
            assert.equal(await page.evaluate(() => document.body.classList.contains('focus-mode')), true);

            await dispatchPinch(page, 100, 150);
            assert.equal(await page.locator('#focus-zoom-level').textContent(), '150%');

            session.assertHealthy();
        } finally {
            await session.close();
        }
    });
});
