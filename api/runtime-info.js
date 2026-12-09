// Reports the hosted runtime capabilities the client needs at startup.
const { handler, sendJson } = require('./_lib/http');

module.exports = handler(async (req, res) => {
    sendJson(res, 200, {
        hosted: true,
        platform: 'vercel',
        arch: '',
        localAIAvailable: false,
        hasGGUFModels: false,
        ggufModels: [],
        hasLlamaServer: false,
        llamaInstallChoices: [],
        llamaSetupRecommended: false,
        providerKeys: {
            anthropic: !!process.env.ANTHROPIC_API_KEY,
            deepseek: !!process.env.DEEPSEEK_API_KEY,
            kimi: !!process.env.KIMI_API_KEY
        }
    });
});
