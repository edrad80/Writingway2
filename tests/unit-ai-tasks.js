// Per-feature AI selection: resolution rules, per-provider credentials, and the
// provider a feature's request actually reaches.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const vm = require('node:vm');

function loadApp(fetch) {
    const stored = new Map();
    const localStorage = {
        getItem: key => (stored.has(key) ? stored.get(key) : null),
        setItem: (key, value) => stored.set(key, String(value))
    };
    const sandbox = {
        window: {}, fetch, console, TextDecoder, URL, AbortSignal, alert: () => {},
        localStorage
    };
    sandbox.window.localStorage = localStorage;
    const context = vm.createContext(sandbox);
    for (const file of ['src/state/app-state.js', 'src/modules/ai-settings.js', 'src/generation.js']) {
        vm.runInContext(readFileSync(file, 'utf8'), context, { filename: file });
    }
    const defaults = {
        aiMode: 'api',
        aiProvider: 'anthropic',
        aiModel: 'claude-3-5-sonnet-20241022',
        aiApiKey: 'anthropic-key',
        aiEndpoint: '',
        aiTaskSettings: { writing: { provider: '', model: '' }, workshop: { provider: '', model: '' } },
        aiProviderKeys: {},
        aiProviderEndpoints: {}
    };
    return {
        window: sandbox.window,
        localStorage,
        // A fresh app state for each case, on top of the real state factory
        makeApp(overrides = {}) {
            return { ...sandbox.window.createAppState(), ...defaults, ...overrides };
        }
    };
}

const ok = async () => ({ ok: true });

test('a feature with no choice of its own uses the default provider and model', () => {
    const { window, makeApp } = loadApp(ok);
    const state = makeApp();
    for (const task of ['writing', 'workshop', undefined]) {
        const resolved = window.AISettings.resolveTask(state, task);
        assert.equal(resolved.provider, 'anthropic');
        assert.equal(resolved.model, 'claude-3-5-sonnet-20241022');
        assert.equal(resolved.apiKey, 'anthropic-key');
        assert.equal(resolved.missingKey, false);
    }
});

test('a feature on another provider uses that provider and its recommended model', () => {
    const { window, makeApp } = loadApp(ok);
    const state = makeApp({ aiTaskSettings: { writing: { provider: 'deepseek', model: '' }, workshop: { provider: '', model: '' } } });
    const writing = window.AISettings.resolveTask(state, 'writing');
    assert.equal(writing.provider, 'deepseek');
    assert.equal(writing.model, 'deepseek-chat');
    // The other feature is untouched
    assert.equal(window.AISettings.resolveTask(state, 'workshop').provider, 'anthropic');
});

test('a feature can pick the model of the default provider without changing the others', () => {
    const { window, makeApp } = loadApp(ok);
    const state = makeApp({ aiTaskSettings: { writing: { provider: 'anthropic', model: 'claude-3-opus-20240229' }, workshop: { provider: '', model: '' } } });
    assert.equal(window.AISettings.resolveTask(state, 'writing').model, 'claude-3-opus-20240229');
    assert.equal(window.AISettings.resolveTask(state, 'workshop').model, 'claude-3-5-sonnet-20241022');
});

test('each provider keeps its own key and endpoint', () => {
    const { window, makeApp } = loadApp(ok);
    const state = makeApp({
        aiTaskSettings: { writing: { provider: 'openrouter', model: 'x/y' }, workshop: { provider: 'lmstudio', model: '' } },
        aiProviderKeys: { openrouter: 'openrouter-key' }
    });
    const writing = window.AISettings.resolveTask(state, 'writing');
    assert.equal(writing.apiKey, 'openrouter-key');
    assert.equal(writing.missingKey, false);
    // LM Studio needs no key and falls back to its default port
    const workshop = window.AISettings.resolveTask(state, 'workshop');
    assert.equal(workshop.endpoint, 'http://localhost:1234');
    assert.equal(workshop.missingKey, false);
    // NanoGPT falls back to its own base URL
    const nano = makeApp({ aiTaskSettings: { writing: { provider: 'nanogpt', model: 'some-model' }, workshop: { provider: '', model: '' } } });
    assert.equal(window.AISettings.resolveTask(nano, 'writing').endpoint, 'https://nano-gpt.com/api');
});

test('a feature whose provider has no key is reported rather than silently using another key', () => {
    const { window, makeApp } = loadApp(ok);
    const state = makeApp({ aiTaskSettings: { writing: { provider: 'openai', model: 'gpt-4o' }, workshop: { provider: '', model: '' } } });
    const writing = window.AISettings.resolveTask(state, 'writing');
    assert.equal(writing.missingKey, true);
    assert.equal(writing.apiKey, '');
    assert.equal(window.AISettings.taskNeedsKey(state, 'writing'), true);
    assert.equal(window.AISettings.taskNeedsKey(state, 'workshop'), false);
});

test('hosted deployments treat Anthropic and DeepSeek as keyless for every feature', () => {
    const { window, makeApp } = loadApp(ok);
    const state = makeApp({
        runtimeInfo: { hosted: true },
        aiTaskSettings: { writing: { provider: 'deepseek', model: 'deepseek-reasoner' }, workshop: { provider: 'openai', model: 'gpt-4o' } }
    });
    assert.equal(window.AISettings.resolveTask(state, 'writing').missingKey, false);
    // A provider the server holds no key for still needs one
    assert.equal(window.AISettings.resolveTask(state, 'workshop').missingKey, true);
});

test('local GGUF mode ignores per-feature choices', () => {
    const { window, makeApp } = loadApp(ok);
    const state = makeApp({
        aiMode: 'local',
        aiEndpoint: 'http://localhost:8080',
        aiTaskSettings: { writing: { provider: 'openai', model: 'gpt-4o' }, workshop: { provider: '', model: '' } }
    });
    const resolved = window.AISettings.resolveTask(state, 'writing');
    assert.equal(resolved.mode, 'local');
    assert.equal(resolved.provider, 'anthropic');
    assert.equal(resolved.endpoint, 'http://localhost:8080');
});

test('choosing a provider for a feature selects that provider\'s recommended model and persists it', async () => {
    const { window, localStorage, makeApp } = loadApp(ok);
    const state = makeApp();
    await window.AISettings.setTaskProvider(state, 'workshop', 'deepseek');
    assert.equal(state.aiTaskSettings.workshop.provider, 'deepseek');
    assert.equal(state.aiTaskSettings.workshop.model, 'deepseek-chat');
    assert.equal(state.aiTaskSettings.writing.provider, '');
    const saved = JSON.parse(localStorage.getItem('writingway:aiSettings'));
    assert.equal(saved.tasks.workshop.provider, 'deepseek');
    // The default provider and model are unchanged
    assert.equal(saved.provider, 'anthropic');
    assert.equal(saved.model, 'claude-3-5-sonnet-20241022');
});

test('each provider keeps its key when switching the default provider', async () => {
    const { window, makeApp } = loadApp(ok);
    const state = makeApp({ aiCredentialProvider: 'anthropic' });
    await window.AISettings.switchProvider(state, 'deepseek');
    assert.equal(state.aiProvider, 'deepseek');
    assert.equal(state.aiProviderKeys.anthropic, 'anthropic-key');
    assert.equal(state.aiApiKey, '');
    state.aiApiKey = 'deepseek-key';
    await window.AISettings.switchProvider(state, 'anthropic');
    assert.equal(state.aiApiKey, 'anthropic-key');
    assert.equal(state.aiProviderKeys.deepseek, 'deepseek-key');
});

test('loading settings restores per-feature choices and credential maps', async () => {
    const { window, localStorage, makeApp } = loadApp(ok);
    localStorage.setItem('writingway:aiSettings', JSON.stringify({
        mode: 'api', provider: 'anthropic', model: 'claude-3-5-haiku-20241022',
        tasks: { workshop: { provider: 'deepseek', model: 'deepseek-reasoner' } },
        providerKeys: { deepseek: 'deepseek-key' },
        providerEndpoints: { deepseek: 'https://api.deepseek.com' }
    }));
    const state = makeApp();
    await window.AISettings.loadAISettings(state);
    assert.equal(state.aiTaskSettings.workshop.provider, 'deepseek');
    assert.equal(state.aiTaskSettings.workshop.model, 'deepseek-reasoner');
    // A feature without a saved choice falls back to the default
    assert.equal(state.aiTaskSettings.writing.provider, '');
    assert.equal(window.AISettings.resolveTask(state, 'workshop').apiKey, 'deepseek-key');
    assert.equal(window.AISettings.resolveTask(state, 'workshop').model, 'deepseek-reasoner');
    assert.equal(window.AISettings.resolveTask(state, 'writing').model, 'claude-3-5-haiku-20241022');
});

test('the writing feature\'s request goes to its own provider with its own key', async () => {
    const calls = [];
    const { window, makeApp } = loadApp(async (url, request) => {
        calls.push({ url, request });
        return {
            ok: true,
            headers: { get: () => 'application/json' },
            json: async () => ({ choices: [{ message: { content: 'prose' } }] })
        };
    });
    const state = makeApp({
        aiTaskSettings: { writing: { provider: 'openai', model: 'gpt-4o' }, workshop: { provider: '', model: '' } },
        aiProviderKeys: { openai: 'openai-key' }
    });
    let output = '';
    await window.Generation.streamGeneration('write a beat', token => { output += token; }, state, { task: 'writing' });
    assert.equal(output, 'prose');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://api.openai.com/v1/chat/completions');
    assert.equal(calls[0].request.headers['Authorization'], 'Bearer openai-key');
    assert.equal(JSON.parse(calls[0].request.body).model, 'gpt-4o');
});

test('the workshop feature reaches its own provider while the default stays put', async () => {
    const calls = [];
    const { window, makeApp } = loadApp(async (url, request) => {
        calls.push({ url, request });
        // Answer in each provider's own response shape
        const data = url.includes('generativelanguage')
            ? { candidates: [{ content: { parts: [{ text: 'google reply' }] } }] }
            : url.includes('anthropic')
                ? { content: [{ type: 'text', text: 'anthropic reply' }] }
                : { choices: [{ message: { content: 'reply' } }] };
        return { ok: true, headers: { get: () => 'application/json' }, json: async () => data };
    });
    const state = makeApp({
        aiTaskSettings: { writing: { provider: '', model: '' }, workshop: { provider: 'google', model: 'gemini-2.5-flash' } },
        aiProviderKeys: { google: 'google-key' }
    });
    let output = '';
    await window.Generation.streamGeneration([{ role: 'user', content: 'hi' }], token => { output += token; }, state, { task: 'workshop' });
    assert.equal(calls.length, 1);
    assert.equal(output, 'google reply');
    assert.ok(calls[0].url.includes('generativelanguage.googleapis.com'));
    assert.ok(calls[0].url.includes('gemini-2.5-flash'));
    assert.equal(calls[0].request.headers['x-goog-api-key'], 'google-key');

    // A call with no feature keeps using the default provider
    output = '';
    await window.Generation.streamGeneration([{ role: 'user', content: 'hi' }], token => { output += token; }, state);
    assert.equal(calls.length, 2);
    assert.equal(calls[1].url, 'https://api.anthropic.com/v1/messages');
    assert.equal(calls[1].request.headers['x-api-key'], 'anthropic-key');
    assert.equal(JSON.parse(calls[1].request.body).model, 'claude-3-5-sonnet-20241022');
    assert.equal(output, 'anthropic reply');
});

test('a feature with no key fails with a message naming the feature and provider', async () => {
    const { window, makeApp } = loadApp(async () => { throw new Error('should not be called'); });
    const state = makeApp({ aiTaskSettings: { writing: { provider: 'openai', model: 'gpt-4o' }, workshop: { provider: '', model: '' } } });
    await assert.rejects(
        () => window.Generation.streamGeneration('beat', () => {}, state, { task: 'writing' }),
        /No API key is set for OpenAI, used by Draft writing/
    );
});
