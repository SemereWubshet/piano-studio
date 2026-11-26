import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startE2EEnvironment } from '../helpers/e2e-harness.js';

const VIEWPORT_PROFILES = [
    { name: 'Default Desktop', viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false, compact: false },
    { name: 'Compact', viewport: { width: 700, height: 800 }, isMobile: false, hasTouch: false, compact: true },
    { name: 'Mobile Portrait', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, compact: true },
    { name: 'Narrow Mobile (Fold)', viewport: { width: 344, height: 882 }, isMobile: true, hasTouch: true, compact: true },
    { name: 'Mobile Landscape', viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, compact: false }
];

describe('Responsive Layouts & Rendering (Default, Compact, Mobile)', () => {
    let env;

    before(async () => {
        env = await startE2EEnvironment();
    });

    after(async () => {
        await env?.close();
    });

    for (const profile of VIEWPORT_PROFILES) {
        it(`renders cleanly without overflow in ${profile.name} (${profile.viewport.width}x${profile.viewport.height})`, async () => {
            const session = await env.openPage({
                viewport: profile.viewport,
                isMobile: profile.isMobile,
                hasTouch: profile.hasTouch
            });

            try {
                const { page } = session;

                const svgBox = await page.locator('#paper svg').first().boundingBox();
                assert.ok(svgBox && svgBox.width > 100 && svgBox.height > 40, `Expected visible SVG sheet in ${profile.name}, got ${JSON.stringify(svgBox)}`);

                const overflow = await page.evaluate(() => ({
                    scrollWidth: document.documentElement.scrollWidth,
                    innerWidth: window.innerWidth
                }));
                assert.ok(
                    overflow.scrollWidth <= overflow.innerWidth + 1,
                    `Horizontal overflow in ${profile.name}: scrollWidth=${overflow.scrollWidth} > innerWidth=${overflow.innerWidth}`
                );

                const topBarBox = await page.locator('#top-bar').boundingBox();
                const audioBarBox = await page.locator('#audio-bar').boundingBox();
                assert.ok(topBarBox && topBarBox.height > 0 && topBarBox.y >= 0);
                assert.ok(audioBarBox && audioBarBox.height > 0 && audioBarBox.y + audioBarBox.height <= profile.viewport.height + 2);

                if (profile.compact) {
                    assert.equal(await page.locator('#btn-mobile-more').isVisible(), true);
                    assert.equal(await page.locator('#btn-expand-sidebar').isVisible(), true);

                    // Open mobile options menu and dismiss by clicking outside
                    await page.locator('#btn-mobile-more').click();
                    await page.waitForSelector('.mobile-options-menu', { state: 'visible' });
                    await page.locator('#paper').click({ position: { x: 20, y: 20 } });
                    assert.equal(await page.locator('.mobile-options-menu').count(), 0);

                    // Open overlay sidebar drawer
                    await page.locator('#btn-expand-sidebar').click();
                    assert.equal(await page.locator('#sidebar').evaluate(el => el.classList.contains('mobile-open')), true);
                } else if (profile.name === 'Default Desktop') {
                    assert.equal(await page.locator('#btn-toggle-editor').isVisible(), true);
                    assert.equal(await page.locator('#btn-toggle-focus').isVisible(), true);
                    assert.equal(await page.locator('#btn-toggle-keyboard').isVisible(), true);
                    assert.equal(await page.locator('#btn-mobile-more').isVisible(), false);
                }

                session.assertHealthy();
            } finally {
                await session.close();
            }
        });
    }
});
