import fs from 'node:fs';
import path from 'node:path';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startE2EEnvironment } from '../helpers/e2e-harness.js';

describe('ABC Score Editor', () => {
    let env;

    before(async () => {
        env = await startE2EEnvironment();
    });

    after(async () => {
        await env?.close();
    });

    it('opens with E, suppresses global shortcuts while typing, and saves changes to isolated temp file', async () => {
        const session = await env.openPage();

        try {
            const { page } = session;

            // Select Fixture Prelude in fixture_multi.abc so we never edit sample.abc
            const fixtureHeader = page.locator('.score-header', { hasText: 'fixture_multi' });
            const tuneList = fixtureHeader.locator('..').locator('.tune-list');
            if (!(await tuneList.evaluate(el => el.classList.contains('open')))) {
                await fixtureHeader.click();
            }
            await page.locator('.tune-item-row', { hasText: 'Fixture Prelude' }).click();

            // Open editor via shortcut E
            await page.keyboard.press('e');
            assert.equal(await page.locator('#editor-drawer').evaluate(el => el.classList.contains('open')), true);
            assert.equal(await page.locator('#abc-source').isVisible(), true);

            // Focus textarea and type F and K — must NOT trigger Focus Mode or Piano Tray
            await page.locator('#abc-source').focus();
            await page.keyboard.type('% FK\n');
            assert.equal(await page.evaluate(() => document.body.classList.contains('focus-mode')), false);
            assert.equal(await page.locator('#piano-dock').evaluate(el => el.classList.contains('open')), false);

            // Modify tune title and click Apply (#btn-save)
            const currentAbc = await page.locator('#abc-source').inputValue();
            const updatedAbc = currentAbc.replace(/^T:.*$/m, 'T:Edited Tune Title');
            await page.locator('#abc-source').fill(updatedAbc);
            await page.locator('#btn-save').click();

            await page.waitForFunction(() => {
                const text = document.getElementById('paper')?.textContent || '';
                return text.includes('Edited Tune Title');
            });

            const diskText = fs.readFileSync(path.join(env.scoresDir, 'fixture_multi.abc'), 'utf8');
            assert.match(diskText, /T:Edited Tune Title/);
            // Tune 2 must remain intact
            assert.match(diskText, /T:Fixture Etude/);

            session.assertHealthy();
        } finally {
            await session.close();
        }
    });
});
