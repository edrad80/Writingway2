// Edge middleware: gates static files and API routes behind the session cookie.
// API routes verify the cookie again, so this is defense in depth.
export const config = { matcher: '/:path*' };

const encoder = new TextEncoder();

function base64url(bytes) {
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function sign(secret, value) {
    const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return base64url(new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(value))));
}

async function authenticated(request, password) {
    const cookie = (request.headers.get('cookie') || '').split(';')
        .map(part => part.trim()).find(part => part.startsWith('ww_session='));
    if (!cookie) return false;
    const value = decodeURIComponent(cookie.slice('ww_session='.length));
    const [expires, signature] = value.split('.');
    if (!expires || !signature || Number(expires) <= Date.now() / 1000) return false;
    const expected = await sign(process.env.SESSION_SECRET || password, expires);
    return signature.length === expected.length && signature === expected;
}

export default async function middleware(request) {
    const password = process.env.APP_PASSWORD || '';
    if (!password && !process.env.VERCEL) return;

    const url = new URL(request.url);
    if (['/login.html', '/api/login', '/favicon.ico'].includes(url.pathname)) return;
    if (await authenticated(request, password)) return;

    if (url.pathname.startsWith('/api/')) {
        return Response.json({ ok: false, error: 'Sign in required' }, { status: 401 });
    }
    return Response.redirect(new URL('/login.html', url), 302);
}
