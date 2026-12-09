// Prompt budgets that follow the model: the context windows the module knows,
// the share of a window a prompt may use, and what it does with a model whose
// window it does not know.
const assert = require('node:assert/strict');
const { test } = require('node:test');

// The modules are browser IIFEs that hang themselves off `window`, so give them
// one. `AISettings` is only needed by forTask(), which falls back to the app's
// own provider and model when it is absent.
function load(aiSettings = null) {
    global.window = {};
    if (aiSettings) global.window.AISettings = aiSettings;
    const path = require.resolve('../src/modules/model-budgets.js');
    delete require.cache[path];
    require(path);
    return global.window.ModelBudgets;
}

// The per-provider lists the pickers show, on the same `window` as the budget
// module, so every model on offer can be checked against the windows above.
function loadWithModelLists() {
    global.window = {};
    const statePath = require.resolve('../src/state/app-state.js');
    delete require.cache[statePath];
    require(statePath);
    const models = global.window.createAppState().providerModels;
    return { models, budgets: load() };
}

const budgets = load();
const { resolve, lineText, previewText, contextWindow, format, PROMPT_SHARE } = budgets;

test('half a window is what a prompt may run to', () => {
    assert.equal(PROMPT_SHARE, 0.5);
    assert.equal(budgets.shareOf(200000), 100000);
    assert.equal(budgets.shareOf(16385), 8192, 'an odd window rounds down, never up');
});

test('the windows of the models the app offers are known', () => {
    assert.equal(contextWindow('anthropic', 'claude-sonnet-5-5'), 1000000);
    assert.equal(contextWindow('anthropic', 'claude-opus-5-5'), 1000000);
    assert.equal(contextWindow('anthropic', 'claude-haiku-5-5'), 1000000);
    assert.equal(contextWindow('openai', 'gpt-6.2-sol'), 1050000);
    assert.equal(contextWindow('openai', 'gpt-6.1-terra'), 1050000);
    assert.equal(contextWindow('openai', 'gpt-6-luna'), 1050000);
    assert.equal(contextWindow('google', 'gemini-3.8-flash'), 1048576);
    assert.equal(contextWindow('google', 'gemini-4-carbon'), 1048576);
    assert.equal(contextWindow('google', 'gemini-4-neon'), 1048576);
    assert.equal(contextWindow('deepseek', 'deepseek-flash'), 1048576);
    assert.equal(contextWindow('deepseek', 'deepseek-v4-pro'), 1048576);
    assert.equal(contextWindow('kimi', 'kimi-k3.1-pro'), 1048576);
    assert.equal(contextWindow('kimi', 'kimi-k3.1-pro-highspeed'), 1048576);
    assert.equal(contextWindow('kimi', 'kimi-k3'), 1048576);
});

test('a model the app used to offer keeps the window it was published with', () => {
    // Claude 3 and 3.5, and the 4.0 to 4.5 lines, take 200,000 rather than the
    // million the current lines take.
    assert.equal(contextWindow('anthropic', 'claude-3-5-sonnet-20241022'), 200000);
    assert.equal(contextWindow('anthropic', 'claude-3-5-haiku-20241022'), 200000);
    assert.equal(contextWindow('anthropic', 'claude-3-opus-20240229'), 200000);
    assert.equal(contextWindow('anthropic', 'claude-sonnet-4-5-20250929'), 200000);
    assert.equal(contextWindow('anthropic', 'claude-opus-4-5-20251101'), 200000);
    assert.equal(contextWindow('openai', 'gpt-4o'), 128000);
    assert.equal(contextWindow('openai', 'gpt-4o-mini'), 128000);
    assert.equal(contextWindow('openai', 'gpt-4-turbo'), 128000);
    assert.equal(contextWindow('openai', 'gpt-3.5-turbo'), 16385);
    assert.equal(contextWindow('openai', 'gpt-4'), 8192, 'the original gpt-4 takes far less');
    assert.equal(contextWindow('google', 'gemini-3-pro-preview'), 1048576);
});

test('the previous-generation DeepSeek names keep 128,000', () => {
    assert.equal(contextWindow('deepseek', 'deepseek-chat'), 131072,
        'a budget under the real window only flags a prompt early, never late');
    assert.equal(contextWindow('deepseek', 'deepseek-reasoner'), 131072);
});

test('an OpenRouter id carries the vendor\'s model name, dots and all', () => {
    assert.equal(contextWindow('openrouter', 'anthropic/claude-sonnet-5.5'), 1000000);
    assert.equal(contextWindow('openrouter', 'anthropic/claude-opus-4.8'), 1000000);
    assert.equal(contextWindow('openrouter', 'anthropic/claude-haiku-5.5'), 1000000);
    assert.equal(contextWindow('openrouter', 'anthropic/claude-3.5-sonnet'), 200000);
    assert.equal(contextWindow('openrouter', 'openai/gpt-6.2-sol'), 1050000);
    assert.equal(contextWindow('openrouter', 'openai/gpt-4o'), 128000);
    assert.equal(contextWindow('openrouter', 'google/gemini-2.5-pro'), 1048576);
    assert.equal(contextWindow('openrouter', 'deepseek/deepseek-v4.1-flash'), 1048576);
    assert.equal(contextWindow('openrouter', 'deepseek/deepseek-chat'), 131072);
});

test('every model the pickers offer has a window here', () => {
    const { models, budgets: module } = loadWithModelLists();
    for (const provider of ['anthropic', 'openai', 'google', 'deepseek', 'kimi']) {
        assert.ok(models[provider].length > 0, `${provider} offers models`);
        for (const model of models[provider]) {
            assert.ok(module.contextWindow(provider, model.id) > 0,
                `${provider}/${model.id} has a window, so its budget can follow the model`);
        }
    }
});

test('a model whose window is not known is left alone', () => {
    assert.equal(contextWindow('lmstudio', 'llama-3.1-8b-instruct'), null);
    assert.equal(contextWindow('nanogpt', 'mystery-model'), null);
    assert.equal(contextWindow('custom', 'anything'), null);
    assert.equal(contextWindow('anthropic', ''), null, 'a model that has not been chosen yet');
    assert.equal(contextWindow('anthropic', 'gpt-4o'), null,
        'a window belongs to the provider it was published for');
    assert.equal(contextWindow('kimi', 'kimi-k2.5'), null,
        'and a Kimi name outside the K3 series is not given the K3 window');
});

test('resolve takes half the window, or the writer\'s number', () => {
    const model = resolve({ provider: 'anthropic', model: 'claude-sonnet-5-5', manual: 6000 });
    assert.deepEqual([model.tokens, model.window, model.follows, model.source],
        [500000, 1000000, true, 'model']);

    const manual = resolve({
        provider: 'anthropic', model: 'claude-sonnet-5-5', manual: 6000, follow: false
    });
    assert.deepEqual([manual.tokens, manual.window, manual.follows, manual.source],
        [6000, null, false, 'manual']);

    const unknown = resolve({ provider: 'lmstudio', model: 'local.gguf', manual: 6000 });
    assert.deepEqual([unknown.tokens, unknown.window, unknown.follows, unknown.source],
        [6000, null, true, 'unknown']);

    const unset = resolve({ provider: 'anthropic', model: 'claude-sonnet-5-5' });
    assert.equal(unset.manual, 0, 'no number of the writer\'s is kept as none');
    assert.equal(unset.tokens, 500000, 'the window still decides');
});

test('the budget follows the model of the feature that will send the prompt', () => {
    const app = {
        promptBudget: 6000, followModelBudget: true, aiProvider: 'anthropic',
        aiModel: 'claude-sonnet-5-5'
    };
    const settings = load({
        resolveTask: (instance, taskId) => ({
            provider: taskId === 'drafting' ? 'openai' : 'anthropic',
            model: taskId === 'drafting' ? 'gpt-6.2-sol' : 'claude-sonnet-5-5'
        })
    });
    assert.equal(settings.forTask(app, 'writing').tokens, 500000, 'prose follows the writing model');
    assert.equal(settings.forTask(app, 'drafting').tokens, 525000, 'and a chapter draft its own');
    assert.equal(settings.forTask(app, 'writing', { follow: false }).tokens, 6000,
        'with the switch off the writer\'s number is used');
    assert.equal(settings.forTask(app, 'writing', { manual: 900 }).tokens, 500000,
        'an explicit number is still only the fallback');

    // Without AISettings (a module used on its own) the app's own model is used.
    const alone = load();
    const appNoSettings = { promptBudget: 6000, aiProvider: 'openai', aiModel: 'gpt-6-luna' };
    assert.equal(alone.forTask(appNoSettings, 'writing').tokens, 525000);
    assert.equal(alone.forTask({ promptBudget: 6000, followModelBudget: false }, 'writing').tokens, 6000,
        'and the switch still decides');
});

test('the settings line says which number is in use and where it came from', () => {
    assert.equal(lineText(resolve({
        provider: 'anthropic', model: 'claude-sonnet-5-5', manual: 6000
    })), 'Prompts follow claude-sonnet-5-5 (a 1,000,000-token window): half of it, 500,000 tokens.');
    assert.equal(lineText(resolve({
        provider: 'anthropic', model: 'claude-3-5-sonnet-20241022', manual: 6000
    })), 'Prompts follow claude-3-5-sonnet-20241022 (a 200,000-token window): half of it, 100,000 tokens.');
    assert.equal(lineText(resolve({ provider: 'lmstudio', model: 'local.gguf', manual: 6000 })),
        'local.gguf\'s context window is not known, so prompts use the 6,000 tokens you set.');
    assert.equal(lineText(resolve({ provider: 'anthropic', model: '', manual: 6000 })),
        'No model is chosen yet, so prompts use the 6,000 tokens you set.');
    assert.equal(lineText(resolve({ provider: 'anthropic', model: 'claude-sonnet-5-5', manual: 6000, follow: false })),
        'Prompts may run to the 6,000 tokens you set.');
    assert.equal(lineText(null), '');
});

test('the prompt preview says the same thing in its own words', () => {
    assert.equal(previewText(resolve({
        provider: 'openai', model: 'gpt-6.2-sol', manual: 6000
    })), "Budget: 525,000 tokens, half of gpt-6.2-sol's 1,050,000-token window.");
    assert.equal(previewText(resolve({
        provider: 'openai', model: 'gpt-4o', manual: 6000
    })), "Budget: 64,000 tokens, half of gpt-4o's 128,000-token window.");
    assert.equal(previewText(resolve({ provider: 'nanogpt', model: 'mystery', manual: 6000 })),
        'Budget: 6,000 tokens, the number you set: mystery\'s context window is not known here.');
    assert.equal(previewText(resolve({ provider: 'nanogpt', model: '', manual: 6000 })),
        'Budget: 6,000 tokens, the number you set: the chosen model\'s context window is not known here.');
    assert.equal(previewText(resolve({ provider: 'openai', model: 'gpt-6.2-sol', manual: 6000, follow: false })),
        'Budget: 6,000 tokens, the number you set.');
    assert.equal(previewText(null), '');
});

test('a window reads as tokens, and a model without one shows nothing', () => {
    assert.equal(format(1048576), '1,048,576 tokens');
    assert.equal(format(1), '1 token');
    assert.equal(format(0), '0 tokens');
    assert.equal(budgets.windowText('google', 'gemini-3.8-flash'), '1,048,576-token window');
    assert.equal(budgets.windowText('anthropic', 'claude-sonnet-5-5'), '1,000,000-token window');
    assert.equal(budgets.windowText('lmstudio', 'local.gguf'), '');
});
