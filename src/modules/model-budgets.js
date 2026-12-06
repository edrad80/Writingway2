// Prompt budgets that follow the model.
//
// A prompt budget says how many tokens a prompt may run to before the app flags
// it (see src/modules/context-budget.js). One number for every model is wrong in
// both directions: 6,000 tokens is most of a small model's window and a rounding
// error on a million-token one. This module holds the context windows the
// providers publish for the models the app offers, matched on the model id, so a
// prompt budget can be a share of the window of the model that will actually
// receive the prompt.
//
// A model with no window here (a local GGUF file, a NanoGPT name, an OpenRouter
// id for something released after this table was written) is not guessed at: the
// number the writer set is used instead, and the settings say so.
(function () {
    // Half the window goes to the prompt. The other half is room for the answer
    // the model is asked to write, and slack for this app's four-characters-a-
    // token estimate being rough. The model itself is asked for only a few
    // hundred (or a few thousand) tokens, so half is generous on purpose: the
    // point of the budget is to catch a prompt that has run away, not to fill the
    // window.
    const PROMPT_SHARE = 0.5;

    // Context windows, most specific match first. `provider` is the provider the
    // model belongs to; an OpenRouter id carries the vendor's own model name, so
    // the same windows are matched on those ids too.
    const WINDOWS = [
        // Anthropic publishes 200,000 for every Claude 3 and newer model the app
        // lists (claude-3-5-sonnet, claude-3-5-haiku, claude-3-opus).
        { provider: 'anthropic', match: /^claude-/, tokens: 200000 },
        // OpenAI: the original gpt-4 takes 8,192, which is why it is matched
        // after the 128,000 models.
        { provider: 'openai', match: /^gpt-3\.5/, tokens: 16385 },
        { provider: 'openai', match: /^gpt-4o/, tokens: 128000 },
        { provider: 'openai', match: /^gpt-4-turbo/, tokens: 128000 },
        { provider: 'openai', match: /^gpt-4/, tokens: 8192 },
        // DeepSeek publishes a million tokens for its current models
        // (deepseek-flash, deepseek-v4-pro). The legacy chat and reasoner names
        // the app lists were published at 128,000, so they keep that: a budget
        // smaller than the window only flags a prompt earlier, never too late.
        { provider: 'deepseek', match: /^deepseek-(chat|reasoner)/, tokens: 131072 },
        { provider: 'deepseek', match: /^deepseek-/, tokens: 1048576 },
        // Google publishes 1,048,576 input tokens for Gemini 1.5 and newer.
        { provider: 'google', match: /^gemini-/, tokens: 1048576 },
        // OpenRouter passes the vendor's model name through in the id.
        { provider: 'openrouter', match: /claude-/, tokens: 200000 },
        { provider: 'openrouter', match: /gpt-4o|gpt-4-turbo/, tokens: 128000 },
        { provider: 'openrouter', match: /gemini-/, tokens: 1048576 },
        { provider: 'openrouter', match: /deepseek-/, tokens: 131072 }
    ];

    const isNumber = value => typeof value === 'number' && isFinite(value) && value > 0;

    // A writer's own number, kept only when it is a usable one: 0 is what an
    // unset field holds, and the caller sends that as "no budget of mine".
    const manualNumber = value => isNumber(Number(value)) ? Math.round(Number(value)) : 0;

    /**
     * The context window of a model, where the provider publishes one this module
     * knows.
     * @param {string} provider - Provider id, e.g. 'anthropic'
     * @param {string} model - Model id, e.g. 'claude-3-5-sonnet-20241022'
     * @returns {number|null} - Tokens, or null for a model with no known window
     */
    function contextWindow(provider, model) {
        const id = String(model || '');
        if (!id) return null;
        const found = WINDOWS.find(entry =>
            entry.provider === provider && entry.match.test(id));
        return found ? found.tokens : null;
    }

    // `128,000`
    const numberText = value => Math.max(0, Math.round(Number(value) || 0)).toLocaleString('en-US');

    // `128,000 tokens`
    const format = value => {
        const count = Math.max(0, Math.round(Number(value) || 0));
        return `${numberText(count)} ${count === 1 ? 'token' : 'tokens'}`;
    };

    /** What half a window comes to, the number a prompt may run to */
    const shareOf = tokens => Math.floor(Number(tokens) * PROMPT_SHARE);

    /**
     * The budget a prompt should use, and where it came from.
     * @param {Object} inputs - { provider, model, manual, follow }
     * @returns {Object} - { tokens, follows, window, provider, model, manual,
     *  share, source }. `source` is 'model' (half a known window), 'unknown'
     *  (following, but this module does not know the window) or 'manual' (not
     *  following).
     */
    function resolve({ provider, model, manual, follow } = {}) {
        const chosen = manualNumber(manual);
        const follows = follow !== false;
        const size = follows ? contextWindow(provider, model) : null;
        if (size) {
            return {
                tokens: shareOf(size), window: size, follows: true, share: PROMPT_SHARE,
                provider: provider || '', model: model || '', manual: chosen,
                source: 'model'
            };
        }
        return {
            tokens: chosen, window: null, follows, share: PROMPT_SHARE,
            provider: provider || '', model: model || '', manual: chosen,
            source: follows ? 'unknown' : 'manual'
        };
    }

    /**
     * The budget for the model one feature will send its prompt to. Each feature
     * can have its own provider and model, so each follows its own window.
     * @param {Object} app - Alpine app instance
     * @param {string} [taskId] - Feature id, 'writing' for a beat
     * @param {Object} [options] - { manual, follow }
     * @returns {Object} - From resolve()
     */
    function forTask(app, taskId, options = {}) {
        const manual = options.manual === undefined ? (app && app.promptBudget) : options.manual;
        const follow = options.follow === undefined
            ? (app && app.followModelBudget) !== false
            : options.follow !== false;
        const resolved = window.AISettings && typeof window.AISettings.resolveTask === 'function'
            ? window.AISettings.resolveTask(app, taskId)
            : { provider: (app && app.aiProvider) || '', model: (app && app.aiModel) || '' };
        return resolve({
            provider: resolved.provider, model: resolved.model, manual, follow
        });
    }

    /**
     * The budget as the Scene Options line says it, so the writer can see both the
     * number and where it came from.
     * @param {Object} info - From resolve()
     * @returns {string}
     */
    function lineText(info) {
        if (!info) return '';
        if (info.source === 'model') {
            return `Prompts follow ${info.model} (a ${numberText(info.window)}-token window): half of it, `
                + `${format(info.tokens)}.`;
        }
        if (info.source === 'unknown') {
            const whose = info.model ? `${info.model}'s context window` : 'No model is chosen yet';
            return info.model
                ? `${whose} is not known, so prompts use the ${format(info.tokens)} you set.`
                : `${whose}, so prompts use the ${format(info.tokens)} you set.`;
        }
        return `Prompts may run to the ${format(info.tokens)} you set.`;
    }

    /**
     * The budget as the prompt preview says it, alongside the size line.
     * @param {Object} info - From resolve()
     * @returns {string}
     */
    function previewText(info) {
        if (!info) return '';
        if (info.source === 'model') {
            return `Budget: ${format(info.tokens)}, half of ${info.model}'s `
                + `${numberText(info.window)}-token window.`;
        }
        const whose = info.model ? `${info.model}'s` : "the chosen model's";
        if (info.source === 'unknown') {
            return `Budget: ${format(info.tokens)}, the number you set: ${whose} context window `
                + 'is not known here.';
        }
        return `Budget: ${format(info.tokens)}, the number you set.`;
    }

    /** The window of a model as a short aside, or '' when there is none to show */
    function windowText(provider, model) {
        const size = contextWindow(provider, model);
        return size ? `${numberText(size)}-token window` : '';
    }

    const ModelBudgets = {
        PROMPT_SHARE,
        WINDOWS,
        contextWindow,
        shareOf,
        format,
        resolve,
        forTask,
        lineText,
        previewText,
        windowText
    };

    window.ModelBudgets = ModelBudgets;

    // Expose test helpers
    window.__test = window.__test || {};
    window.__test.ModelBudgets = ModelBudgets;
})();
