import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import http from 'node:http';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright-core';

const ROOT = process.cwd();

const MULTI_TUNE_FIXTURE = `X:1
T:Fixture Prelude
M:4/4
L:1/4
Q:100
K:C
C D E F | G A B c | c B A G | F E D C |]

X:2
T:Fixture Etude
C:Test Composer
M:4/4
L:1/4
Q:120
K:C
E G c G | F A d A | G B d B | c2 C2 |]
`;

function getFreePort() {
    return new Promise((resolve, reject) => {
        const srv = net.createServer();
        srv.unref();
        srv.on('error', reject);
        srv.listen(0, '127.0.0.1', () => {
            const { port } = srv.address();
            srv.close(() => resolve(port));
        });
    });
}

function httpGetStatus(url) {
    return new Promise((resolve) => {
        const req = http.get(url, { timeout: 1500 }, (res) => {
            res.resume();
            resolve(res.statusCode || 0);
        });
        req.on('error', () => resolve(0));
        req.on('timeout', () => {
            req.destroy();
            resolve(0);
        });
    });
}

async function waitForServer(baseUrl, timeoutMs = 10000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        const status = await httpGetStatus(`${baseUrl}/heartbeat`);
        if (status === 200) return;
        await new Promise(r => setTimeout(r, 100));
    }
    throw new Error(`Timed out waiting for test server at ${baseUrl}`);
}

function resolveBrowserExecutable() {
    const candidates = [
        process.env.PIANO_STUDIO_BROWSER,
        '/usr/bin/brave-browser',
        '/opt/brave.com/brave/brave-browser',
        '/usr/bin/google-chrome',
        '/usr/bin/chromium',
        '/usr/bin/chromium-browser'
    ].filter(Boolean);

    for (const candidate of candidates) {
        if (fs.existsSync(candidate)) {
            return candidate;
        }
    }
    throw new Error(`No Chromium/Brave executable found. Checked: ${candidates.join(', ')}`);
}

/**
 * Starts an isolated Python backend pointing to a temporary scores folder
 * (never touching the user's personal scores/) and launches headless Brave.
 */
export async function startE2EEnvironment() {
    const port = await getFreePort();
    const baseUrl = `http://127.0.0.1:${port}`;

    const scoresDir = fs.mkdtempSync(path.join(os.tmpdir(), 'piano-studio-e2e-'));
    const sampleSrc = path.join(ROOT, 'scores', 'sample.abc');
    fs.copyFileSync(sampleSrc, path.join(scoresDir, 'sample.abc'));
    fs.writeFileSync(path.join(scoresDir, 'fixture_multi.abc'), MULTI_TUNE_FIXTURE, 'utf8');

    const serverProc = spawn('python3', [path.join(ROOT, 'launcher.py')], {
        cwd: ROOT,
        env: {
            ...process.env,
            PIANO_STUDIO_PORT: String(port),
            PIANO_STUDIO_SCORES_DIR: scoresDir
        },
        stdio: ['ignore', 'pipe', 'pipe']
    });

    let serverStderr = '';
    serverProc.stderr.on('data', chunk => {
        serverStderr += chunk.toString();
    });

    try {
        await waitForServer(baseUrl);
    } catch (err) {
        serverProc.kill('SIGTERM');
        fs.rmSync(scoresDir, { recursive: true, force: true });
        throw new Error(`${err.message}\nServer stderr: ${serverStderr}`);
    }

    const executablePath = resolveBrowserExecutable();
    const browser = await chromium.launch({
        executablePath,
        headless: true,
        args: [
            '--no-first-run',
            '--no-default-browser-check',
            '--autoplay-policy=no-user-gesture-required'
        ]
    });

    async function openPage({
        viewport = { width: 1280, height: 800 },
        isMobile = false,
        hasTouch = false,
        waitForAudio = true,
        resetStorage = true
    } = {}) {
        const context = await browser.newContext({ viewport, isMobile, hasTouch });
        const page = await context.newPage();

        const pageErrors = [];
        const consoleErrors = [];
        const failedLocalRequests = [];

        page.on('pageerror', (err) => {
            pageErrors.push(err?.stack || err?.message || String(err));
        });

        page.on('console', (msg) => {
            if (msg.type() !== 'error') return;
            const text = msg.text();
            // Ignore third-party font/sampler network noise if offline or blocked, keep all app errors
            if (text.includes('fonts.googleapis.com') || text.includes('fonts.gstatic.com')) return;
            consoleErrors.push(text);
        });

        page.on('response', (res) => {
            const url = res.url();
            if (url.startsWith(baseUrl) && res.status() >= 400) {
                failedLocalRequests.push(`${res.status()} ${url}`);
            }
        });

        await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
        if (resetStorage) {
            await page.evaluate(() => localStorage.clear());
            await page.reload({ waitUntil: 'domcontentloaded' });
        }

        await page.waitForSelector('#paper svg', { state: 'visible', timeout: 15000 });
        if (waitForAudio) {
            await page.waitForSelector('.abcjs-inline-audio .abcjs-midi-start[data-leadin-attached="true"]', {
                state: 'visible',
                timeout: 15000
            });
            // Let decorateAudioBar attach .bpm-pill and clock totals
            await page.waitForSelector('.bpm-pill input', { state: 'visible', timeout: 10000 });
        }

        function assertHealthy() {
            assert.deepEqual(pageErrors, [], `Uncaught page errors:\n${pageErrors.join('\n')}`);
            assert.deepEqual(consoleErrors, [], `Console errors:\n${consoleErrors.join('\n')}`);
            assert.deepEqual(failedLocalRequests, [], `Failed local HTTP requests:\n${failedLocalRequests.join('\n')}`);
        }

        async function close() {
            await context.close();
        }

        return { page, context, assertHealthy, close };
    }

    async function close() {
        try {
            await browser.close();
        } finally {
            serverProc.kill('SIGTERM');
            fs.rmSync(scoresDir, { recursive: true, force: true });
        }
    }

    return { baseUrl, scoresDir, openPage, close };
}
