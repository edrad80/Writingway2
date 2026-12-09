// Server-side AI proxy. Provider keys live in environment variables and never
// reach the browser; the client sends the provider request body and we add auth.
//
// To serve another provider from the hosted proxy:
//   1. add an entry to PROVIDERS below: its API url, the environment variable
//      holding its key, and how the key is sent as a header,
//   2. set that environment variable in the Vercel project (Production and
//      Preview), and
//   3. add the provider id to HOSTED_PROVIDERS in src/modules/ai-settings.js,
//      which is what tells the client to route this provider's calls through the
//      proxy and to stop asking the writer for a key.
// The key is read from the environment on every request, so adding or rotating a
// provider never touches the rest of this file.
const { requireAuth } = require('./_lib/auth');
const { handler, readJson, HttpError } = require('./_lib/http');

const PROVIDERS = {
    anthropic: {
        url: 'https://api.anthropic.com/v1/messages',
        key: () => process.env.ANTHROPIC_API_KEY,
        headers: key => ({ 'Content-Type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' })
    },
    deepseek: {
        url: 'https://api.deepseek.com/chat/completions',
        key: () => process.env.DEEPSEEK_API_KEY,
        headers: key => ({ 'Content-Type': 'application/json', 'Authorization': `Bearer ${key}` })
    },
    kimi: {
        url: 'https://api.moonshot.ai/v1/chat/completions',
        key: () => process.env.KIMI_API_KEY,
        headers: key => ({ 'Content-Type': 'application/json', 'Authorization': `Bearer ${key}` })
    }
};

module.exports = handler(async (req, res) => {
    requireAuth(req);
    if (req.method !== 'POST') throw new HttpError(405, 'Method not allowed');

    const { provider, body } = await readJson(req);
    const config = PROVIDERS[provider];
    if (!config) throw new HttpError(400, `Unsupported provider: ${provider}`);
    const key = config.key();
    if (!key) throw new HttpError(503, `${provider} is not configured on the server`);

    const upstream = await fetch(config.url, {
        method: 'POST',
        headers: config.headers(key),
        body: JSON.stringify(body || {})
    });

    res.statusCode = upstream.status;
    res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/json');
    res.setHeader('Cache-Control', 'no-store');

    if (!upstream.body) {
        res.end(await upstream.text());
        return;
    }
    const reader = upstream.body.getReader();
    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        res.write(Buffer.from(value));
    }
    res.end();
});
