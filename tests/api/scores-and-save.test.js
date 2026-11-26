import test from 'node:test';
import assert from 'node:assert/strict';
import { createMockReq, createMockRes } from '../helpers/mock-http.js';

import scoresHandler from '../../api/scores.js';
import saveHandler from '../../api/save.js';

async function withMockedRedis(initialStore, fn) {
    const store = { ...initialStore };
    const prevFetch = globalThis.fetch;
    const prevEnv = {
        OWNER_PASSPHRASE: process.env.OWNER_PASSPHRASE,
        SESSION_SECRET: process.env.SESSION_SECRET,
        UPSTASH_REDIS_REST_URL: process.env.UPSTASH_REDIS_REST_URL,
        UPSTASH_REDIS_REST_TOKEN: process.env.UPSTASH_REDIS_REST_TOKEN
    };

    process.env.OWNER_PASSPHRASE = 'owner-pass';
    process.env.SESSION_SECRET = 'owner-secret';
    process.env.UPSTASH_REDIS_REST_URL = 'https://mock-redis.local';
    process.env.UPSTASH_REDIS_REST_TOKEN = 'mock-token';

    globalThis.fetch = async (_url, options) => {
        const [cmd, key, value] = JSON.parse(options.body);
        let result = null;
        if (cmd === 'GET') {
            result = store[key] ?? null;
        } else if (cmd === 'SET') {
            store[key] = value;
            result = 'OK';
        }
        return {
            ok: true,
            status: 200,
            async json() { return { result }; },
            async text() { return JSON.stringify({ result }); }
        };
    };

    try {
        await fn(store);
    } finally {
        globalThis.fetch = prevFetch;
        for (const [k, v] of Object.entries(prevEnv)) {
            if (v === undefined) delete process.env[k];
            else process.env[k] = v;
        }
    }
}

test('api/scores blocks direct ?blocked=1, rejects POST, and serves sample.abc when unauthenticated', async () => {
    const blockedRes = createMockRes();
    await scoresHandler(createMockReq({ method: 'GET', query: { blocked: '1' } }), blockedRes);
    assert.equal(blockedRes.statusCode, 403);

    const postRes = createMockRes();
    await scoresHandler(createMockReq({ method: 'POST' }), postRes);
    assert.equal(postRes.statusCode, 405);
    assert.equal(postRes.getHeader('allow'), 'GET');

    await withMockedRedis({}, async () => {
        const guestRes = createMockRes();
        await scoresHandler(createMockReq({ method: 'GET' }), guestRes);
        assert.equal(guestRes.statusCode, 200);
        assert.equal(guestRes.body.authenticated, false);
        assert.equal(guestRes.body.files.length, 1);
        assert.equal(guestRes.body.files[0].name, 'sample.abc');
        assert.match(guestRes.body.files[0].content, /Hot Cross Buns/);
    });
});

test('api/save enforces auth, HTTP methods, and filename validation', async () => {
    await withMockedRedis({}, async () => {
        // Unauthorized
        const unauthRes = createMockRes();
        await saveHandler(createMockReq({ method: 'POST', body: { filename: 'a.abc', content: 'X:1' } }), unauthRes);
        assert.equal(unauthRes.statusCode, 401);

        const authHeaders = { 'x-owner-passphrase': 'owner-pass' };

        // Method not allowed
        const delRes = createMockRes();
        await saveHandler(createMockReq({ method: 'DELETE', headers: authHeaders }), delRes);
        assert.equal(delRes.statusCode, 405);

        // Bad filenames rejected
        for (const badName of ['../evil.abc', 'dir/file.abc', 'dir\\file.abc', 'notes.txt', '.abc']) {
            const badRes = createMockRes();
            await saveHandler(createMockReq({
                method: 'POST',
                headers: authHeaders,
                body: { filename: badName, content: 'X:1' }
            }), badRes);
            assert.equal(badRes.statusCode, 400, `Expected 400 for "${badName}"`);
        }

        // Cannot delete sample.abc
        const sampleDelRes = createMockRes();
        await saveHandler(createMockReq({
            method: 'POST',
            query: { action: 'delete' },
            headers: authHeaders,
            body: { filename: 'sample.abc' }
        }), sampleDelRes);
        assert.equal(sampleDelRes.statusCode, 400);
    });
});

test('api/save handles pending edits, clear-pending, and push-scores sanitization', async () => {
    await withMockedRedis({}, async (store) => {
        const authHeaders = { 'x-owner-passphrase': 'owner-pass' };

        // Save pending edit
        const saveRes = createMockRes();
        await saveHandler(createMockReq({
            method: 'POST',
            headers: authHeaders,
            body: { filename: 'etude.abc', content: 'X:1\nT:Etude\nK:C\nC D E F |]\n' }
        }), saveRes);
        assert.equal(saveRes.statusCode, 200);
        assert.equal(saveRes.body.pending, true);

        // Fetch pending
        const listRes = createMockRes();
        await saveHandler(createMockReq({
            method: 'GET',
            query: { action: 'pending' },
            headers: authHeaders
        }), listRes);
        assert.equal(listRes.statusCode, 200);
        assert.ok(listRes.body.pending['etude.abc']);

        // Clear pending
        const clearRes = createMockRes();
        await saveHandler(createMockReq({
            method: 'POST',
            query: { action: 'clear-pending' },
            headers: authHeaders,
            body: { filenames: ['etude.abc'] }
        }), clearRes);
        assert.equal(clearRes.statusCode, 200);
        assert.deepEqual(clearRes.body.remaining, []);

        // Push scores filters out invalid keys
        const pushRes = createMockRes();
        await saveHandler(createMockReq({
            method: 'POST',
            query: { action: 'push-scores' },
            headers: authHeaders,
            body: {
                scores: {
                    'valid.abc': 'X:1\nT:Valid\nK:C\nC |]\n',
                    '../bad.abc': 'evil',
                    'bad.txt': 'ignored'
                }
            }
        }), pushRes);
        assert.equal(pushRes.statusCode, 200);
        assert.equal(pushRes.body.count, 1);
        assert.deepEqual(Object.keys(JSON.parse(store['piano:scores'])), ['valid.abc']);
    });
});
