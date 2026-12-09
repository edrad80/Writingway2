// Per-feature AI selection: resolution rules, per-provider credentials, and the
// provider a feature's request actually reaches. Also the model lists: every
// picker offering only models its provider still serves, and a saved choice of a
// model that has been retired moving on to the one that replaced it.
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
        aiModel: 'claude-sonnet-5-5',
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
        assert.equal(resolved.model, 'claude-sonnet-5-5');
        assert.equal(resolved.apiKey, 'anthropic-key');
        assert.equal(resolved.missingKey, false);
    }
});

test('a feature on another provider uses that provider and its recommended model', () => {
    const { window, makeApp } = loadApp(ok);
    const state = makeApp({ aiTaskSettings: { writing: { provider: 'deepseek', model: '' }, workshop: { provider: '', model: '' } } });
    const writing = window.AISettings.resolveTask(state, 'writing');
    assert.equal(writing.provider, 'deepseek');
    assert.equal(writing.model, 'deepseek-flash');
    // The other feature is untouched
    assert.equal(window.AISettings.resolveTask(state, 'workshop').provider, 'anthropic');
});

test('a feature can pick the model of the default provider without changing the others', () => {
    const { window, makeApp } = loadApp(ok);
    const state = makeApp({ aiTaskSettings: { writing: { provider: 'anthropic', model: 'claude-opus-5-5' }, workshop: { provider: '', model: '' } } });
    assert.equal(window.AISettings.resolveTask(state, 'writing').model, 'claude-opus-5-5');
    assert.equal(window.AISettings.resolveTask(state, 'workshop').model, 'claude-sonnet-5-5');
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
    const state = makeApp({ aiTaskSettings: { writing: { provider: 'openai', model: 'gpt-6.2-sol' }, workshop: { provider: '', model: '' } } });
    const writing = window.AISettings.resolveTask(state, 'writing');
    assert.equal(writing.missingKey, true);
    assert.equal(writing.apiKey, '');
    assert.equal(window.AISettings.taskNeedsKey(state, 'writing'), true);
    assert.equal(window.AISettings.taskNeedsKey(state, 'workshop'), false);
});

test('hosted deployments treat Anthropic, DeepSeek and Kimi as keyless for every feature', () => {
    const { window, makeApp } = loadApp(ok);
    const state = makeApp({
        runtimeInfo: { hosted: true },
        aiTaskSettings: { writing: { provider: 'kimi', model: 'kimi-k3.1-pro' }, workshop: { provider: 'openai', model: 'gpt-6.2-sol' } }
    });
    assert.equal(window.AISettings.resolveTask(state, 'writing').missingKey, false);
    assert.equal(window.AISettings.resolveTask(state, 'writing').apiKey, '');
    // A provider the server holds no key for still needs one
    assert.equal(window.AISettings.resolveTask(state, 'workshop').missingKey, true);

    const deepseek = makeApp({
        runtimeInfo: { hosted: true },
        aiTaskSettings: { writing: { provider: 'deepseek', model: 'deepseek-v4-pro' }, workshop: { provider: '', model: '' } }
    });
    assert.equal(window.AISettings.resolveTask(deepseek, 'writing').missingKey, false);
});

test('a hosted provider the server was given no key for is reported as missing one', () => {
    const { window, makeApp } = loadApp(ok);
    const state = makeApp({
        runtimeInfo: { hosted: true, providerKeys: { anthropic: true, deepseek: true, kimi: false } },
        aiTaskSettings: { writing: { provider: 'kimi', model: 'kimi-k3.1-pro' }, workshop: { provider: '', model: '' } }
    });
    assert.equal(window.AISettings.resolveTask(state, 'writing').missingKey, true,
        'the browser holds no key, so the server is the one that says it has none');
    assert.equal(window.AISettings.serverKeyMissing(state, 'kimi'), true);
    assert.equal(window.AISettings.serverKeyMissing(state, 'deepseek'), false);
});

test('every provider the pickers offer is also written into the markup', () => {
    const { window } = loadApp(ok);
    const html = readFileSync('main.html', 'utf8');
    for (const option of window.AISettings.AI_PROVIDERS) {
        assert.ok(html.includes(`<option value="${option.id}">`),
            `${option.id} is one the default-provider picker can choose`);
    }
    // A hosted provider is named in the app's own sentences, so it needs a name of
    // its own rather than falling back to its id.
    for (const provider of window.AISettings.HOSTED_PROVIDERS) {
        assert.notEqual(window.AISettings.providerName(provider), provider,
            `${provider} is named rather than written as its id`);
    }
});

test('local GGUF mode ignores per-feature choices', () => {
    const { window, makeApp } = loadApp(ok);
    const state = makeApp({
        aiMode: 'local',
        aiEndpoint: 'http://localhost:8080',
        aiTaskSettings: { writing: { provider: 'openai', model: 'gpt-6.2-sol' }, workshop: { provider: '', model: '' } }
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
    assert.equal(state.aiTaskSettings.workshop.model, 'deepseek-flash');
    assert.equal(state.aiTaskSettings.writing.provider, '');
    const saved = JSON.parse(localStorage.getItem('writingway:aiSettings'));
    assert.equal(saved.tasks.workshop.provider, 'deepseek');
    // The default provider and model are unchanged
    assert.equal(saved.provider, 'anthropic');
    assert.equal(saved.model, 'claude-sonnet-5-5');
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
    // Both saved models were retired, so each is read as the model that replaced
    // it: the settings still generate instead of failing on a model the provider
    // no longer serves.
    assert.equal(state.aiTaskSettings.workshop.model, 'deepseek-v4-pro');
    // A feature without a saved choice falls back to the default
    assert.equal(state.aiTaskSettings.writing.provider, '');
    assert.equal(window.AISettings.resolveTask(state, 'workshop').apiKey, 'deepseek-key');
    assert.equal(window.AISettings.resolveTask(state, 'workshop').model, 'deepseek-v4-pro');
    assert.equal(window.AISettings.resolveTask(state, 'writing').model, 'claude-haiku-5-5',
        'and a retired model moves within its own line, not to another tier');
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
        aiTaskSettings: { writing: { provider: 'openai', model: 'gpt-6.2-sol' }, workshop: { provider: '', model: '' } },
        aiProviderKeys: { openai: 'openai-key' }
    });
    let output = '';
    await window.Generation.streamGeneration('write a beat', token => { output += token; }, state, { task: 'writing' });
    assert.equal(output, 'prose');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://api.openai.com/v1/chat/completions');
    assert.equal(calls[0].request.headers['Authorization'], 'Bearer openai-key');
    assert.equal(JSON.parse(calls[0].request.body).model, 'gpt-6.2-sol');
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
        aiTaskSettings: { writing: { provider: '', model: '' }, workshop: { provider: 'google', model: 'gemini-3.8-flash' } },
        aiProviderKeys: { google: 'google-key' }
    });
    let output = '';
    await window.Generation.streamGeneration([{ role: 'user', content: 'hi' }], token => { output += token; }, state, { task: 'workshop' });
    assert.equal(calls.length, 1);
    assert.equal(output, 'google reply');
    assert.ok(calls[0].url.includes('generativelanguage.googleapis.com'));
    assert.ok(calls[0].url.includes('gemini-3.8-flash'));
    assert.equal(calls[0].request.headers['x-goog-api-key'], 'google-key');

    // A call with no feature keeps using the default provider
    output = '';
    await window.Generation.streamGeneration([{ role: 'user', content: 'hi' }], token => { output += token; }, state);
    assert.equal(calls.length, 2);
    assert.equal(calls[1].url, 'https://api.anthropic.com/v1/messages');
    assert.equal(calls[1].request.headers['x-api-key'], 'anthropic-key');
    assert.equal(JSON.parse(calls[1].request.body).model, 'claude-sonnet-5-5');
    assert.equal(output, 'anthropic reply');
});

test('a feature with no key fails with a message naming the feature and provider', async () => {
    const { window, makeApp } = loadApp(async () => { throw new Error('should not be called'); });
    const state = makeApp({ aiTaskSettings: { writing: { provider: 'openai', model: 'gpt-6.2-sol' }, workshop: { provider: '', model: '' } } });
    await assert.rejects(
        () => window.Generation.streamGeneration('beat', () => {}, state, { task: 'writing' }),
        /No API key is set for OpenAI, used by Draft writing/
    );
});

test('no picker offers a model its provider has retired', () => {
    const { window } = loadApp(ok);
    const models = window.createAppState().providerModels;
    const retired = window.AISettings.RETIRED_MODELS;
    for (const provider of ['anthropic', 'deepseek', 'openai', 'google']) {
        const list = models[provider];
        assert.ok(list.length > 0, `${provider} still offers models`);
        assert.ok(list.some(model => model.recommended), `${provider} has a model to start on`);
        for (const model of list) {
            assert.equal(retired[provider][model.id], undefined,
                `${provider} still lists ${model.id}, which is mapped as retired`);
            assert.ok(model.name, `${model.id} has a name to show`);
        }
    }
});

test('a saved model that has been retired is read as the model that replaced it', () => {
    const { window } = loadApp(ok);
    const { migrateModel } = window.AISettings;
    // The model the app itself used to start a writer on, for each provider
    assert.equal(migrateModel('anthropic', 'claude-3-5-sonnet-20241022'), 'claude-sonnet-5-5');
    assert.equal(migrateModel('openai', 'gpt-4o'), 'gpt-6.2-sol');
    assert.equal(migrateModel('deepseek', 'deepseek-chat'), 'deepseek-flash');
    assert.equal(migrateModel('google', 'gemini-2.5-flash'), 'gemini-3.8-flash');
    // The tier the writer picked is kept where the provider still has one
    assert.equal(migrateModel('anthropic', 'claude-3-opus-20240229'), 'claude-opus-5-5');
    assert.equal(migrateModel('anthropic', 'claude-3-5-haiku-20241022'), 'claude-haiku-5-5');
    assert.equal(migrateModel('openai', 'gpt-4o-mini'), 'gpt-6-luna');
    // A current model, an unknown model and an empty choice are left alone
    assert.equal(migrateModel('anthropic', 'claude-sonnet-5-5'), 'claude-sonnet-5-5');
    assert.equal(migrateModel('custom', 'a-model-from-next-year'), 'a-model-from-next-year');
    assert.equal(migrateModel('anthropic', ''), '');
    // A settings file can hold the id in any case
    assert.equal(migrateModel('openai', 'GPT-4o'), 'gpt-6.2-sol');
});

test('each step asks at its own temperature, unless the writer gave it one', () => {
    const { window, makeApp } = loadApp(ok);
    const { resolveTask, taskTemperature, AI_TASKS } = window.AISettings;
    // Prose wants room to surprise; a read of the draft wants the same answer twice.
    assert.equal(resolveTask(makeApp(), 'writing').temperature, 0.9);
    assert.equal(resolveTask(makeApp(), 'drafting').temperature, 0.9);
    assert.equal(resolveTask(makeApp(), 'scenes').temperature, 0.4);
    assert.equal(resolveTask(makeApp(), 'workshop').temperature, 0.8);
    assert.equal(resolveTask(makeApp(), 'feedback').temperature, 0.3);
    assert.equal(resolveTask(makeApp(), 'summary').temperature, 0.2);
    for (const task of AI_TASKS) {
        assert.ok(Number(task.temperature) > 0 && Number(task.temperature) <= 1.5,
            `${task.id} recommends a temperature the app can send`);
    }

    // The writer's own value for a step wins over what it recommends.
    const own = makeApp({
        aiTaskSettings: {
            writing: { provider: '', model: '', temperature: 0.4 },
            workshop: { provider: '', model: '' }
        }
    });
    assert.equal(resolveTask(own, 'writing').temperature, 0.4);
    assert.equal(resolveTask(own, 'feedback').temperature, 0.3, 'and leaves the other steps alone');

    // A step with neither falls back to the app-wide value, and local mode asks at
    // the same temperature, having no per-feature provider either.
    assert.equal(taskTemperature(makeApp({ temperature: 1.2 }), {}, 'nonsense'), 1.2);
    assert.equal(resolveTask(makeApp({ aiMode: 'local' }), 'writing').temperature, 0.9);
});

test('the temperature a step asks at is the temperature in the request', async () => {
    const calls = [];
    const { window, makeApp } = loadApp(async (url, request) => {
        calls.push({ url, request });
        return {
            ok: true,
            headers: { get: () => 'application/json' },
            json: async () => ({ choices: [{ message: { content: 'ok' } }] })
        };
    });
    // A provider the app has no profile for is asked at the step's own
    // temperature; one it does have a profile for is asked at what that profile
    // says instead, which tests/unit-stream.js covers.
    const state = makeApp({ aiProvider: 'openrouter', aiModel: 'x/y' });
    await window.Generation.streamGeneration('beat', () => {}, state, { task: 'writing' });
    await window.Generation.streamGeneration('beat', () => {}, state, { task: 'feedback' });
    assert.equal(JSON.parse(calls[0].request.body).temperature, 0.9,
        'prose is asked for at its own temperature');
    assert.equal(JSON.parse(calls[1].request.body).temperature, 0.3,
        'and a read of the draft at its own, which is steadier');
});

test('the scene plan is asked for without the model thinking first', async () => {
    const calls = [];
    const { window, makeApp } = loadApp(async (url, request) => {
        calls.push({ url, request });
        return {
            ok: true,
            headers: { get: () => 'application/json' },
            json: async () => ({ choices: [{ message: { content: 'ok' } }] })
        };
    });
    const state = makeApp({
        aiProviderKeys: { deepseek: 'deepseek-key' },
        aiTaskSettings: {
            scenes: { provider: 'deepseek', model: 'deepseek-v4-pro' },
            writing: { provider: 'deepseek', model: 'deepseek-v4-pro' },
            workshop: { provider: '', model: '' }
        }
    });

    await window.Generation.streamGeneration('plan the scenes', () => {}, state, { task: 'scenes' });
    await window.Generation.streamGeneration('write the passage', () => {}, state, { task: 'writing' });

    // The plan's answer is a short piece of JSON and it shares its request with the
    // model's thinking, so the step that asks for it asks for the answer alone —
    // and that outranks the provider's profile, which would have the answer think
    // at a low effort.
    assert.equal(JSON.parse(calls[0].request.body).reasoning_effort, 'none');
    assert.equal(window.AISettings.resolveTask(state, 'scenes').thinking, false);
    assert.equal(window.AISettings.taskThinking('scenes'), false);
    assert.equal(window.AISettings.taskAnswer('scenes'), 'structured');
    // DeepSeek's prose is written with the thinking off whatever the step wanted,
    // and at the temperature its profile names rather than the step's own.
    assert.equal(JSON.parse(calls[1].request.body).reasoning_effort, 'none');
    assert.equal(JSON.parse(calls[1].request.body).temperature, 1.3);
    assert.equal(window.AISettings.taskThinking('writing'), true);
    assert.equal(window.AISettings.taskAnswer('writing'), 'prose');
});
