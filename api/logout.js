// Clears the session cookie.
const { clearCookie } = require('./_lib/auth');
const { handler, sendJson } = require('./_lib/http');

module.exports = handler(async (req, res) => {
    res.setHeader('Set-Cookie', clearCookie(req));
    sendJson(res, 200, { ok: true });
});
