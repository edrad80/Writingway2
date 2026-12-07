// The status line follows the provider the writer switches to: a deployment that
// holds one provider's key says so for the provider the app was left on, and says
// ready for the one it has, without a reload in between.
const assert = require('node:assert/strict');
const { run, openProject } = require('./browser-fixture');

run(async page => {
    // The header shows the status, so a project is open as usual.
    await openProject(page);
    // A hosted deployment that was given only DeepSeek's key, and an app left on
    // Anthropic. The provider's model list is stubbed, so nobody is called.
    await page.evaluate(() => {
        const app = window.__test.getApp();
        app.runtimeInfo = { hosted: true, providerKeys: { anthropic: false, deepseek: true } };
        app.aiMode = 'api';
        app.aiProvider = 'anthropic';
        app.aiApiKey = '';
        app.providerModels.deepseek = [
            { id: 'deepseek-chat', name: 'DeepSeek Chat', recommended: true },
            { id: 'deepseek-reasoner', name: 'DeepSeek Reasoner' }
        ];
        window.AI.refreshKeyStatus(app);
    });

    const status = () => page.evaluate(() => {
        const app = window.__test.getApp();
        return { status: app.aiStatus, text: app.aiStatusText, keyMissing: app.aiKeyMissing };
    });

    const before = await status();
    assert.equal(before.status, 'not-configured',
        'a provider the deployment holds no key for is not ready');
    assert.equal(before.text, 'Add an API key');
    assert.equal(before.keyMissing, true);

    // Switching provider answers the line without a reload.
    await page.evaluate(async () => {
        window.AISettings.fetchProviderModelsFor = async () => {};
        await window.__test.getApp().switchAIProvider('deepseek');
    });

    const after = await status();
    assert.equal(after.keyMissing, false,
        'the provider whose key the server holds needs nothing from the writer');
    assert.equal(after.status, 'ready');
    assert.equal(after.text, 'AI Ready (DeepSeek Chat)', 'and the line names the model it will use');

    // The status dot carries the same answer the line does.
    const dot = await page.evaluate(() => {
        const node = document.querySelector('.status-dot');
        return node ? node.className : null;
    });
    assert.match(dot || '', /ready/, 'the status dot reads ready too');

    // Save & Test Connection asks the server the same question, so a keyless
    // provider the deployment holds no key for is not reported ready there either.
    await page.evaluate(() => {
        window.__alerts = [];
        window.alert = message => window.__alerts.push(message);
        const app = window.__test.getApp();
        app.aiProvider = 'anthropic';
        app.aiModel = 'claude-sonnet-5-5';
    });
    await page.evaluate(async () => window.__test.getApp().saveAISettings());
    const saved = await status();
    assert.equal(saved.status, 'not-configured',
        'saving does not claim a readiness the server cannot honour');
    assert.equal(saved.text, 'Add an API key');
    const alerts = await page.evaluate(() => window.__alerts);
    assert.ok(alerts.some(message => /no API key is set for/.test(message)),
        'and the save names the provider whose key is missing');

    console.log('Provider status: the line answers for the provider switched to.');
});
