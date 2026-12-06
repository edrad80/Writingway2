// Small helpers shared by the API handlers. Handlers use the plain Node
// request/response API so they run unchanged on Vercel and in dev-server.js.
const MAX_BODY = 4 * 1024 * 1024;

class HttpError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}

async function readJson(req) {
    if (req.body !== undefined) {
        if (typeof req.body === 'string') return JSON.parse(req.body || '{}');
        if (Buffer.isBuffer(req.body)) return JSON.parse(req.body.toString('utf8') || '{}');
        return req.body || {};
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
        size += chunk.length;
        if (size > MAX_BODY) throw new HttpError(413, 'Request is too large');
        chunks.push(chunk);
    }
    const text = Buffer.concat(chunks).toString('utf8');
    try {
        return JSON.parse(text || '{}');
    } catch {
        throw new HttpError(400, 'Invalid JSON');
    }
}

function sendJson(res, status, payload) {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(payload));
}

function query(req) {
    return Object.fromEntries(new URL(req.url, 'http://localhost').searchParams);
}

function handler(fn) {
    return async (req, res) => {
        try {
            await fn(req, res);
        } catch (error) {
            if (res.headersSent) {
                res.end();
                return;
            }
            const status = error.status || 500;
            if (status >= 500) console.error(error);
            sendJson(res, status, { ok: false, error: status >= 500 ? 'Server error' : error.message });
        }
    };
}

module.exports = { HttpError, readJson, sendJson, query, handler };
