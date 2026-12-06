// Single-password protection. A successful login sets an HMAC-signed,
// httpOnly cookie; every data and AI request must carry it.
const crypto = require('node:crypto');
const { HttpError } = require('./http');

const COOKIE = 'ww_session';
const MAX_AGE = 30 * 24 * 60 * 60;

function password() {
    return process.env.APP_PASSWORD || '';
}

function required() {
    // Fail closed on Vercel: a deployment without a password must not expose data.
    return !!password() || !!process.env.VERCEL;
}

function secret() {
    return process.env.SESSION_SECRET || password();
}

function sign(value) {
    return crypto.createHmac('sha256', secret()).update(value).digest('base64url');
}

function same(a, b) {
    const left = Buffer.from(String(a));
    const right = Buffer.from(String(b));
    return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function cookies(req) {
    return Object.fromEntries((req.headers.cookie || '').split(';').map(part => {
        const index = part.indexOf('=');
        return index < 0 ? [part.trim(), ''] : [part.slice(0, index).trim(), decodeURIComponent(part.slice(index + 1).trim())];
    }));
}

function isAuthenticated(req) {
    if (!required()) return true;
    if (!password()) return false;
    const [expires, signature] = (cookies(req)[COOKIE] || '').split('.');
    return !!expires && !!signature && Number(expires) > Date.now() / 1000 && same(signature, sign(expires));
}

function requireAuth(req) {
    if (required() && !password()) throw new HttpError(503, 'APP_PASSWORD is not configured');
    if (!isAuthenticated(req)) throw new HttpError(401, 'Sign in required');
}

function secureRequest(req) {
    return req.headers['x-forwarded-proto'] === 'https' || !!process.env.VERCEL;
}

function sessionCookie(req) {
    const expires = String(Math.floor(Date.now() / 1000) + MAX_AGE);
    const flags = `Path=/; HttpOnly; SameSite=Strict; Max-Age=${MAX_AGE}${secureRequest(req) ? '; Secure' : ''}`;
    return `${COOKIE}=${expires}.${sign(expires)}; ${flags}`;
}

function clearCookie(req) {
    return `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secureRequest(req) ? '; Secure' : ''}`;
}

function checkPassword(candidate) {
    const expected = password();
    const digest = value => crypto.createHash('sha256').update(String(value)).digest();
    return !!expected && crypto.timingSafeEqual(digest(candidate || ''), digest(expected));
}

module.exports = { required, isAuthenticated, requireAuth, sessionCookie, clearCookie, checkPassword };
