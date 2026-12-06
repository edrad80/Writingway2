// Password login for the single-owner hosted app.
const { checkPassword, sessionCookie, required } = require('./_lib/auth');
const { handler, readJson, sendJson, HttpError } = require('./_lib/http');

module.exports = handler(async (req, res) => {
    if (req.method !== 'POST') throw new HttpError(405, 'Method not allowed');
    const { password } = await readJson(req);
    if (!required()) throw new HttpError(400, 'Sign-in is not enabled');
    if (!checkPassword(password)) throw new HttpError(401, 'Incorrect password');
    res.setHeader('Set-Cookie', sessionCookie(req));
    sendJson(res, 200, { ok: true });
});
