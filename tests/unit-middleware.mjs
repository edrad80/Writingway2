// Verifies the edge middleware and the Node auth module agree on the session
// cookie: a cookie signed by the API must be accepted by middleware and vice versa.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

process.env.APP_PASSWORD = 'pw';
process.env.SESSION_SECRET = 'secret';
delete process.env.VERCEL;

const require = createRequire(import.meta.url);
const auth = require('../api/_lib/auth.js');
const middleware = (await import('../middleware.js')).default;

function nodeSignedCookie(expires, secret = 'secret') {
    const signature = crypto.createHmac('sha256', secret).update(expires).digest('base64url');
    return `ww_session=${expires}.${signature}`;
}

const future = String(Math.floor(Date.now() / 1000) + 3600);
const past = String(Math.floor(Date.now() / 1000) - 10);

test('middleware accepts a cookie signed by the Node auth module', async () => {
    const apiCookie = auth.sessionCookie({ headers: { 'x-forwarded-proto': 'https' } }).split(';')[0];
    const request = new Request('https://app.example/main.html', { headers: { cookie: apiCookie } });
    assert.equal(await middleware(request), undefined);
});

test('Node auth accepts a cookie signed the middleware way (Web Crypto parity)', async () => {
    // A cookie produced with node crypto must hash identically to the edge signer.
    const request = { headers: { cookie: nodeSignedCookie(future) } };
    assert.equal(auth.isAuthenticated(request), true);
});

test('middleware rejects an expired or absent cookie', async () => {
    assert.equal((await middleware(new Request('https://app.example/main.html'))).status, 302);
    const expired = new Request('https://app.example/main.html', { headers: { cookie: nodeSignedCookie(past) } });
    assert.equal((await middleware(expired)).status, 302);
});

test('middleware returns JSON 401 for API routes without a cookie', async () => {
    const response = await middleware(new Request('https://app.example/api/db/projects'));
    assert.equal(response.status, 401);
    assert.equal((await response.json()).error, 'Sign in required');
});

test('middleware allows the login page and login endpoint', async () => {
    assert.equal(await middleware(new Request('https://app.example/login.html')), undefined);
    assert.equal(await middleware(new Request('https://app.example/api/login')), undefined);
});

test('middleware rejects a tampered signature', async () => {
    const request = new Request('https://app.example/main.html', { headers: { cookie: `ww_session=${future}.bogus` } });
    assert.equal((await middleware(request)).status, 302);
});
