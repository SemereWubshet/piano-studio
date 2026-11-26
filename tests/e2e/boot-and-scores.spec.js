import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startE2EEnvironment } from '../helpers/e2e-harness.js';

describe('Boot, Score Navigation & Shortcuts Dialog', () => {
    let env;

    before(async () => {
        env = await startE2EEnvironment();
    });

    after(async () => {
        await env?.close();
    });

    it('renders scores, switches multi-tune files, persists selection on reload, and opens shortcuts dialog', async () => {
        const session = await env.openPage();

        try {
            const { page } = session;

            // Sidebar should list both sample and fixture_multi
            const sidebarText = await page.locator('#file-list').innerText();
            assert.match(sidebarText, /sample/);
            assert.match(sidebarText, /fixture_multi/);

            // Expand fixture_multi if not already expanded and select "Fixture Etude"
            const fixtureHeader = page.locator('.score-header', { hasText: 'fixture_multi' });
            const tuneList = fixtureHeader.locator('..').locator('.tune-list');
            if (!(await tuneList.evaluate(el => el.classList.contains('open')))) {
                await fixtureHeader.click();
            }

            await page.locator('.tune-item-row', { hasText: 'Fixture Etude' }).click();
            assert.equal(await page.locator('#active-score-title').textContent(), 'Fixture Etude');
            assert.equal(await page.locator('#active-score-composer').textContent(), 'Test Composer');
            assert.equal(await page.locator('#active-score-composer').isVisible(), true);

            // Reload and confirm localStorage restores active tune
            await page.reload({ waitUntil: 'domcontentloaded' });
            await page.waitForSelector('#paper svg', { state: 'visible' });
            assert.equal(await page.locator('#active-score-title').textContent(), 'Fixture Etude');

            // Shortcuts dialog toggles cleanly via the sidebar menu ("Keyboard shortcuts")
            assert.equal(await page.locator('#shortcuts-dialog').evaluate(el => el.classList.contains('hidden')), true);
            await page.locator('#btn-backup-menu').click();
            await page.locator('.sidebar-context-menu button', { hasText: 'Keyboard shortcuts' }).click();
            assert.equal(await page.locator('#shortcuts-dialog').evaluate(el => el.classList.contains('hidden')), false);
            assert.equal(await page.locator('#shortcuts-dialog').isVisible(), true);
            await page.locator('#btn-backup-menu').click();
            await page.locator('.sidebar-context-menu button', { hasText: 'Keyboard shortcuts' }).click();
            assert.equal(await page.locator('#shortcuts-dialog').evaluate(el => el.classList.contains('hidden')), true);

            session.assertHealthy();
        } finally {
            await session.close();
        }
    });
});
