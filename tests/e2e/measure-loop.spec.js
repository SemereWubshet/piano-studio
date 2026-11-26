import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startE2EEnvironment } from '../helpers/e2e-harness.js';

describe('Measure-Range Practice Loop', () => {
    let env;

    before(async () => {
        env = await startE2EEnvironment();
    });

    after(async () => {
        await env?.close();
    });

    it('renders clickable measure numbers, highlights selected range, and clears on Esc', async () => {
        const session = await env.openPage();

        try {
            const { page } = session;

            // Select Fixture Prelude (4 measures)
            const fixtureHeader = page.locator('.score-header', { hasText: 'fixture_multi' });
            const tuneList = fixtureHeader.locator('..').locator('.tune-list');
            if (!(await tuneList.evaluate(el => el.classList.contains('open')))) {
                await fixtureHeader.click();
            }
            await page.locator('.tune-item-row', { hasText: 'Fixture Prelude' }).click();

            await page.waitForSelector('#measure-numbers-layer .measure-num-btn');
            const measureBtns = page.locator('#measure-numbers-layer .measure-num-btn');
            assert.ok((await measureBtns.count()) >= 4, 'Expected at least 4 measure pills');

            // Click measure 1 and measure 2
            await measureBtns.nth(0).click();
            await measureBtns.nth(1).click();

            const highlightRects = await page.locator('#measure-highlight-layer rect').count();
            assert.ok(highlightRects >= 1, 'Expected measure loop highlight rect(s)');

            // Esc clears the measure loop
            await page.keyboard.press('Escape');
            assert.equal(await page.locator('#measure-highlight-layer rect').count(), 0);

            session.assertHealthy();
        } finally {
            await session.close();
        }
    });
});
