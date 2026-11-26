import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createMockReq, createMockRes } from '../helpers/mock-http.js';

import {
    verifyPassphrase,
    createSessionToken,
    verifySessionToken,
    parseCookies,
    getOwnerSession,
    setSessionCookie,
    clearSessionCookie
} from '../../api/_lib/auth.js';
import authHandler from '../../api/auth.js';

function withEnv(vars, fn) {
    const prev = {};
    for (const key of Object.keys(vars)) {
        prev[key] = process.env[key];
        if (vars[key] === undefined) {
            delete process.env[key];
        } else {
            process.env[key] = vars[key];
        }
    }
    return Promise.resolve()
        .then(fn)
        .finally(() => {
            for (const key of Object.keys(vars)) {
                if (prev[key] === undefined) delete process.env[key];
                else process.env[key] = prev[key];
            }
        });
}

test('verifyPassphrase validates exact passphrase and rejects wrong or missing inputs', async () => {
    await withEnv({ OWNER_PASSPHRASE: 'correct-horse-battery' }, () => {
        assert.equal(verifyPassphrase('correct-horse-battery'), true);
        assert.equal(verifyPassphrase('wrong-passphrase'), false);
        assert.equal(verifyPassphrase(null), false);
        assert.equal(verifyPassphrase(12345), false);
    });

    await withEnv({ OWNER_PASSPHRASE: undefined }, () => {
        assert.equal(verifyPassphrase('anything'), false);
    });
});

test('createSessionToken and verifySessionToken handle valid, tampered, malformed, and expired tokens', async () => {
    await withEnv({ OWNER_PASSPHRASE: 'pass', SESSION_SECRET: 'test-secret-key' }, () => {
        const token = createSessionToken();
        const session = verifySessionToken(token);
        assert.equal(session?.role, 'owner');
        assert.ok(session.exp > Math.floor(Date.now() / 1000));

        // Tamper signature
        const [payload, sig] = token.split('.');
        const flippedSig = (sig[0] === 'a' ? 'b' : 'a') + sig.slice(1);
        assert.equal(verifySessionToken(`${payload}.${flippedSig}`), null);

        // Malformed
        assert.equal(verifySessionToken('not-a-token'), null);
        assert.equal(verifySessionToken(null), null);

        // Expired token signed with valid secret
        const expiredPayload = Buffer.from(JSON.stringify({ role: 'owner', exp: 1000 })).toString('base64url');
        const expiredSig = crypto.createHmac('sha256', 'test-secret-key').update(expiredPayload).digest('base64url');
        assert.equal(verifySessionToken(`${expiredPayload}.${expiredSig}`), null);
    });
});

test('parseCookies, getOwnerSession, setSessionCookie, and clearSessionCookie work properly', async () => {
    await withEnv({ OWNER_PASSPHRASE: 'pass', SESSION_SECRET: 'cookie-secret', NODE_ENV: 'test', VERCEL: undefined }, () => {
        const token = createSessionToken();
        const req = createMockReq({
            headers: { cookie: `foo=bar; piano_owner_session=${encodeURIComponent(token)}` }
        });

        assert.deepEqual(parseCookies(req), { foo: 'bar', piano_owner_session: token });
        assert.equal(getOwnerSession(req)?.role, 'owner');

        const res1 = createMockRes();
        setSessionCookie(res1, token);
        assert.match(res1.getHeader('set-cookie'), /piano_owner_session=/);
        assert.match(res1.getHeader('set-cookie'), /HttpOnly/);
        assert.match(res1.getHeader('set-cookie'), /SameSite=Strict/);

        const res2 = createMockRes();
        clearSessionCookie(res2);
        assert.match(res2.getHeader('set-cookie'), /Max-Age=0/);
    });
});

test('api/auth handler handles GET, POST login/logout, 401, and 405', async () => {
    await withEnv({
        OWNER_PASSPHRASE: 'piano-secret',
        SESSION_SECRET: 'piano-secret',
        UPSTASH_REDIS_REST_URL: undefined,
        UPSTASH_REDIS_REST_TOKEN: undefined
    }, async () => {
        // Unauthenticated GET
        const getUnauthRes = createMockRes();
        await authHandler(createMockReq({ method: 'GET' }), getUnauthRes);
        assert.equal(getUnauthRes.statusCode, 200);
        assert.deepEqual(getUnauthRes.body, { authenticated: false });

        // Wrong method
        const delRes = createMockRes();
        await authHandler(createMockReq({ method: 'DELETE' }), delRes);
        assert.equal(delRes.statusCode, 405);
        assert.equal(delRes.getHeader('allow'), 'GET, POST');

        // Wrong passphrase -> 401
        const badLoginRes = createMockRes();
        await authHandler(createMockReq({ method: 'POST', body: { passphrase: 'nope' } }), badLoginRes);
        assert.equal(badLoginRes.statusCode, 401);

        // Valid login -> 200 + Set-Cookie
        const goodLoginRes = createMockRes();
        await authHandler(createMockReq({ method: 'POST', body: { passphrase: 'piano-secret' } }), goodLoginRes);
        assert.equal(goodLoginRes.statusCode, 200);
        assert.deepEqual(goodLoginRes.body, { ok: true, authenticated: true });
        const setCookie = goodLoginRes.getHeader('set-cookie');
        assert.match(setCookie, /piano_owner_session=/);

        // Authenticated GET using the issued cookie
        const cookiePair = setCookie.split(';')[0];
        const getAuthRes = createMockRes();
        await authHandler(createMockReq({ method: 'GET', headers: { cookie: cookiePair } }), getAuthRes);
        assert.equal(getAuthRes.statusCode, 200);
        assert.deepEqual(getAuthRes.body, { authenticated: true });

        // Logout clears cookie
        const logoutRes = createMockRes();
        await authHandler(createMockReq({ method: 'POST', query: { action: 'logout' } }), logoutRes);
        assert.equal(logoutRes.statusCode, 200);
        assert.deepEqual(logoutRes.body, { ok: true, authenticated: false });
        assert.match(logoutRes.getHeader('set-cookie'), /Max-Age=0/);
    });
});
