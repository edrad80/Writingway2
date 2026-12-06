// Reports whether the caller holds a valid session.
const { isAuthenticated, required } = require('./_lib/auth');
const { handler, sendJson } = require('./_lib/http');

module.exports = handler(async (req, res) => {
    sendJson(res, 200, { ok: true, required: required(), authenticated: isAuthenticated(req) });
});
