// AI Settings Module
// Handles AI configuration: provider selection, model fetching, settings persistence, connection testing
(function () {
    // Features that can each use their own provider and model. Anything not
    // listed here uses the default provider/model configured above them.
    //
    // Each one also names the temperature it is asked at, because the steps want
    // different things from the same model: prose wants room to surprise, while a
    // read of the draft wants the same answer twice. A feature can be given a
    // temperature of its own in AI Settings; this is what it uses until then.
    //
    // `answer: 'structured'` marks a step whose answer the app reads back rather
    // than showing as prose: JSON, or a fixed shape of blocks. The provider is
    // sent what suits that kind of answer rather than a passage — see PROFILES in
    // src/generation.js. Everything not marked is prose.
    //
    // `think: false` asks the provider not to have the model reason before it
    // answers. The scene plan is the step that needs it: its answer is a short
    // piece of JSON, and the model's thinking shares one request with it. A model
    // that thinks first spends that request on thinking, and the JSON arrives
    // half-written or not at all. It outranks what the provider's profile says
    // about thinking. See REASONING_SWITCH in src/generation.js for how each
    // provider is asked.
    const AI_TASKS = [
        {
            id: 'writing', name: 'Draft writing', temperature: 0.9,
            hint: 'Rewriting a selected passage'
        },
        {
            id: 'drafting', name: 'Chapter draft', temperature: 0.9,
            hint: 'Writing a whole chapter from its scenes'
        },
        {
            id: 'scenes', name: 'Scene planning', temperature: 0.4, think: false,
            answer: 'structured',
            hint: 'Breaking a chapter into the scenes it is written as'
        },
        {
            id: 'workshop', name: 'Workshop chat', temperature: 0.8,
            hint: 'Replies in the workshop chat'
        },
        {
            id: 'feedback', name: 'Draft feedback', temperature: 0.3,
            answer: 'structured',
            hint: 'Notes on a scene or chapter against a checklist'
        },
        {
            id: 'summary', name: 'Summaries', temperature: 0.2,
            answer: 'structured',
            hint: 'Scene and chapter summaries'
        }
    ];

    const PROVIDER_NAMES = {
        openrouter: 'OpenRouter',
        anthropic: 'Anthropic',
        deepseek: 'DeepSeek',
        kimi: 'Kimi',
        openai: 'OpenAI',
        google: 'Google',
        nanogpt: 'NanoGPT',
        lmstudio: 'LM Studio',
        custom: 'Custom endpoint'
    };

    // Providers a feature can be pointed at, in menu order
    const AI_PROVIDERS = [
        { id: 'anthropic', name: 'Anthropic (Claude)' },
        { id: 'deepseek', name: 'DeepSeek' },
        { id: 'kimi', name: 'Kimi (Moonshot AI)' },
        { id: 'openai', name: 'OpenAI (GPT)' },
        { id: 'google', name: 'Google AI (Gemini)' },
        { id: 'openrouter', name: 'OpenRouter' },
        { id: 'nanogpt', name: 'NanoGPT' },
        { id: 'lmstudio', name: 'LM Studio (Local Server)' },
        { id: 'custom', name: 'Custom API Endpoint' }
    ];

    // Models the app used to offer that their provider has retired or deprecated,
    // each mapped to the model that took its place. A saved choice naming one of
    // these is moved on when the settings load, so a settings file written months
    // ago generates with a model the provider still serves instead of failing on
    // one it does not. A model belongs here when it leaves the list in
    // src/state/app-state.js.
    const RETIRED_MODELS = {
        // Claude 3, 3.5, 3.7 and 4 retired between October 2025 and June 2026;
        // Sonnet 4.5 on November 30, 2026; Opus 4.5 on January 22, 2027. Each moves
        // to the current model of its own line, so the tier the writer picked is
        // kept.
        anthropic: {
            'claude-3-5-sonnet-20240620': 'claude-sonnet-5-5',
            'claude-3-5-sonnet-20241022': 'claude-sonnet-5-5',
            'claude-3-7-sonnet-20250219': 'claude-sonnet-5-5',
            'claude-sonnet-4-20250514': 'claude-sonnet-5-5',
            'claude-sonnet-4-5': 'claude-sonnet-5-5',
            'claude-sonnet-4-5-20250929': 'claude-sonnet-5-5',
            'claude-3-5-haiku-20241022': 'claude-haiku-5-5',
            'claude-3-haiku-20240307': 'claude-haiku-5-5',
            'claude-3-opus-20240229': 'claude-opus-5-5',
            'claude-opus-4-20250514': 'claude-opus-5-5',
            'claude-opus-4-1-20250805': 'claude-opus-5-5',
            'claude-opus-4-5': 'claude-opus-5-5',
            'claude-opus-4-5-20251101': 'claude-opus-5-5'
        },
        // GPT-3.5 Turbo, GPT-4 and GPT-4 Turbo shut down October 23, 2026; GPT-5 and
        // the o-series go on December 11, 2026; GPT-4o, GPT-4o mini and GPT-4.1 on
        // January 14, 2027. The lists from OpenAI's own models endpoint let a key
        // reach several of these, so they are all mapped.
        openai: {
            'gpt-3.5-turbo': 'gpt-6-luna',
            'gpt-4': 'gpt-6.2-sol',
            'gpt-4-turbo': 'gpt-6.2-sol',
            'gpt-4o': 'gpt-6.2-sol',
            'gpt-4o-mini': 'gpt-6-luna',
            'gpt-4.1': 'gpt-6.2-sol',
            'gpt-4.1-mini': 'gpt-6-luna',
            'gpt-4.1-nano': 'gpt-6-luna',
            'gpt-5': 'gpt-6.2-sol',
            'gpt-5-mini': 'gpt-6.1-terra',
            'gpt-5-nano': 'gpt-6-luna',
            'gpt-5-pro': 'gpt-6.2-sol',
            'o1': 'gpt-6.2-sol',
            'o1-pro': 'gpt-6.2-sol',
            'o3': 'gpt-6.2-sol',
            'o3-mini': 'gpt-6.1-terra',
            'o3-pro': 'gpt-6.2-sol',
            'o4-mini': 'gpt-6.1-terra'
        },
        // Gemini 2.5 Flash and 2.5 Pro were deprecated on December 1, 2026 and now
        // route elsewhere; Gemini 3 Pro Preview shut down on March 9, 2026.
        google: {
            'gemini-2.5-flash': 'gemini-3.8-flash',
            'gemini-2.5-pro': 'gemini-3.1-pro-preview',
            'gemini-3-pro-preview': 'gemini-3.1-pro-preview'
        },
        // DeepSeek serves deepseek-flash (V4.1 Flash) and deepseek-v4-pro; the chat
        // and reasoner names the app used to offer are the previous generation.
        deepseek: {
            'deepseek-chat': 'deepseek-flash',
            'deepseek-reasoner': 'deepseek-v4-pro'
        }
    };

    /**
     * The model a saved choice should be read as, replacing one the provider has
     * retired or deprecated with its successor.
     * @param {string} provider - Provider the choice belongs to
     * @param {string} model - Saved model id
     * @returns {string} - A model the provider still serves, or the id unchanged
     */
    function migrateModel(provider, model) {
        const id = String(model || '').trim();
        if (!id) return '';
        const replacements = RETIRED_MODELS[provider] || {};
        return replacements[id.toLowerCase()] || id;
    }

    function localAIAvailable(app) {
        return !!(app && app.runtimeInfo && app.runtimeInfo.localAIAvailable);
    }

    // Providers whose keys live on the hosted server, so the browser never holds
    // one and the writer is not asked for it. This list is the client half of the
    // hosted AI proxy: to serve another provider, add its id here and add its
    // entry in api/ai.js (see the note at the top of that file).
    const HOSTED_PROVIDERS = ['anthropic', 'deepseek', 'kimi'];

    // Providers whose keys live on the hosted server, or that need no key.
    function providerKeyless(app, provider) {
        if (provider === 'lmstudio') return true;
        return !!(app && app.runtimeInfo && app.runtimeInfo.hosted) &&
            HOSTED_PROVIDERS.includes(provider);
    }

    // Whether a keyless provider's key is missing where it actually lives. On a
    // hosted deployment the server holds the key and reports which ones it was
    // given (api/runtime-info.js), so the app can tell the writer the truth
    // instead of claiming AI is ready and failing on the first request. A
    // runtime that does not report its keys is taken at its word.
    function serverKeyMissing(app, provider) {
        if (provider === 'lmstudio' || !providerKeyless(app, provider)) return false;
        const keys = app && app.runtimeInfo && app.runtimeInfo.providerKeys;
        if (!keys || typeof keys[provider] === 'undefined') return false;
        return !keys[provider];
    }

    function providerName(provider) {
        return PROVIDER_NAMES[provider] || provider || 'this provider';
    }

    function defaultEndpoint(provider) {
        if (provider === 'lmstudio') return 'http://localhost:1234';
        if (provider === 'nanogpt') return 'https://nano-gpt.com/api';
        if (provider === 'local') return 'http://localhost:8080';
        return '';
    }

    function modelList(app, provider) {
        return (app && app.providerModels && app.providerModels[provider]) || [];
    }

    function recommendedModel(app, provider) {
        const entry = modelList(app, provider).find(m => m.recommended) || modelList(app, provider)[0];
        return (entry && entry.id) || '';
    }

    function taskConfig(app, taskId) {
        return (app && app.aiTaskSettings && app.aiTaskSettings[taskId]) || {};
    }

    // The provider a feature uses: its own choice, or the default provider.
    function effectiveProvider(app, taskId) {
        return taskConfig(app, taskId).provider || (app && app.aiProvider) || 'anthropic';
    }

    function providerKey(app, provider) {
        const stored = app && app.aiProviderKeys && app.aiProviderKeys[provider];
        if (stored) return stored;
        return app && provider === app.aiProvider ? (app.aiApiKey || '') : '';
    }

    function providerEndpoint(app, provider) {
        const stored = app && app.aiProviderEndpoints && app.aiProviderEndpoints[provider];
        if (stored) return stored;
        if (app && provider === app.aiProvider && app.aiEndpoint) return app.aiEndpoint;
        return defaultEndpoint(provider);
    }

    /**
     * The temperature a feature is asked at: the one set for it in AI Settings,
     * else the one AI_TASKS recommends for it, else the app-wide value.
     * @param {Object} app - Alpine app instance
     * @param {Object} task - The feature's own settings
     * @param {string} [taskId]
     * @returns {number}
     */
    function taskTemperature(app, task, taskId) {
        const own = Number(task && task.temperature);
        if (Number.isFinite(own) && own > 0) return own;
        const recommended = Number((AI_TASKS.find(item => item.id === taskId) || {}).temperature);
        if (Number.isFinite(recommended) && recommended > 0) return recommended;
        return Number(app && app.temperature) || 0.8;
    }

    /**
     * Whether a feature's model should reason before it answers. Only a feature
     * that says otherwise is asked not to; see the note on AI_TASKS.
     * @param {string} [taskId]
     * @returns {boolean}
     */
    function taskThinking(taskId) {
        const task = AI_TASKS.find(item => item.id === taskId);
        return !task || task.think !== false;
    }

    /**
     * The shape of a feature's answer: 'structured' for one the app reads back as
     * JSON or as a fixed shape of blocks, 'prose' for one the writer keeps. What
     * the provider is sent is chosen by this (see PROFILES in src/generation.js).
     * @param {string} [taskId]
     * @returns {string} - 'structured' or 'prose'
     */
    function taskAnswer(taskId) {
        const task = AI_TASKS.find(item => item.id === taskId);
        return task && task.answer === 'structured' ? 'structured' : 'prose';
    }

    /**
     * Resolve the provider, model and credentials a feature should use.
     * Local GGUF mode runs one global backend, so per-feature choices apply to
     * API mode only.
     * @param {Object} app - Alpine app instance
     * @param {string} [taskId] - Feature id ('writing', 'workshop'), omitted for the default
     */
    function resolveTask(app, taskId) {
        const mode = (app && app.aiMode) || 'api';
        const defaultProvider = (app && app.aiProvider) || 'anthropic';
        const task = taskConfig(app, taskId);
        const temperature = taskTemperature(app, task, taskId);
        const thinking = taskThinking(taskId);
        const answer = taskAnswer(taskId);
        // Whether the temperature above is the writer's own choice for this feature
        // rather than the one the app recommends; their choice outranks what a
        // provider's profile asks for (see PROFILES in src/generation.js).
        const ownTemperature = Number(task && task.temperature) > 0;

        if (mode === 'local') {
            return {
                mode, task: taskId || null, provider: defaultProvider, apiKey: '',
                model: (app && app.aiModel) || '',
                endpoint: (app && app.aiEndpoint) || defaultEndpoint('local'),
                temperature, ownTemperature, thinking, answer, keyless: true, missingKey: false
            };
        }

        const provider = task.provider || defaultProvider;
        let model = task.model || '';
        if (!model) {
            model = provider === defaultProvider ? ((app && app.aiModel) || '') : recommendedModel(app, provider);
        }
        const apiKey = providerKey(app, provider);
        const keyless = providerKeyless(app, provider);
        return {
            mode,
            task: taskId || null,
            provider,
            model,
            apiKey,
            endpoint: providerEndpoint(app, provider),
            temperature,
            ownTemperature,
            thinking,
            answer,
            keyless,
            // Reported so callers can fail with a message naming the feature and
            // the provider that is missing a key. A hosted provider is keyless in
            // the browser, so the server is asked whether it holds the key.
            missingKey: serverKeyMissing(app, provider) || (!keyless && !apiKey)
        };
    }

    const AISettings = {
        AI_TASKS,
        AI_PROVIDERS,
        PROVIDER_NAMES,
        HOSTED_PROVIDERS,
        providerName,
        serverKeyMissing,
        RETIRED_MODELS,
        migrateModel,

        /**
         * Fetch available models from the current provider
         * @param {Object} app - Alpine app instance
         */
        async fetchProviderModels(app) {
            return this.fetchProviderModelsFor(app, app.aiProvider);
        },

        /**
         * Fetch the model list of one provider. Used for the default provider and
         * for features that pick their own.
         * @param {Object} app - Alpine app instance
         * @param {string} provider - Provider id to load models for
         */
        async fetchProviderModelsFor(app, provider) {
            const apiKey = providerKey(app, provider);
            // LM Studio doesn't require an API key
            if (app.aiMode !== 'api' || (!apiKey && !providerKeyless(app, provider))) return;
            if (app.fetchingModels) return; // Prevent duplicate fetches

            try {
                app.fetchingModels = true;

                if (provider === 'openrouter') {
                    // OpenRouter has a models API endpoint
                    const response = await fetch('https://openrouter.ai/api/v1/models', {
                        headers: {
                            'Authorization': `Bearer ${apiKey}`
                        }
                    });
                    if (response.ok) {
                        const data = await response.json();
                        // Filter and format models, prioritize free ones
                        app.providerModels.openrouter = data.data
                            .filter(m => m.id) // Has valid ID
                            .sort((a, b) => {
                                // Free models first
                                const aFree = a.id.includes(':free');
                                const bFree = b.id.includes(':free');
                                if (aFree && !bFree) return -1;
                                if (!aFree && bFree) return 1;
                                // Then alphabetically by name
                                const aName = (a.name || a.id).toLowerCase();
                                const bName = (b.name || b.id).toLowerCase();
                                return aName.localeCompare(bName);
                            })
                            .map(m => ({
                                id: m.id,
                                name: m.name || m.id,
                                recommended: m.id.includes(':free') || m.id.includes('gemini-3.8-flash')
                            }));
                        app.modelsFetched = true;
                    }
                } else if (provider === 'openai') {
                    // OpenAI has a models API
                    const response = await fetch('https://api.openai.com/v1/models', {
                        headers: {
                            'Authorization': `Bearer ${apiKey}`
                        }
                    });
                    if (response.ok) {
                        const data = await response.json();
                        // Filter to chat models only
                        app.providerModels.openai = data.data
                            .filter(m => m.id.includes('gpt'))
                            // This list holds every model the key can reach, so it
                            // can carry ones already shut down. A shutdown date in
                            // the past means the model no longer answers; an
                            // unreadable one is not taken as proof.
                            .filter(m => {
                                const gone = m.shutdown_date ? Date.parse(m.shutdown_date) : NaN;
                                return !(gone <= Date.now());
                            })
                            .map(m => ({
                                id: m.id,
                                name: m.id.toUpperCase().replace(/-/g, ' '),
                                recommended: m.id === 'gpt-6.2-sol' || m.id === 'gpt-6-luna'
                            }));
                        app.modelsFetched = true;
                    }
                } else if (provider === 'anthropic') {
                    // Anthropic doesn't have a public models API, keep hardcoded list
                    // (Their models are well-known and don't change often)
                    app.modelsFetched = true;
                } else if (provider === 'deepseek') {
                    // DeepSeek doesn't expose a models list, keep the known names
                    app.modelsFetched = true;
                } else if (provider === 'kimi') {
                    // Kimi's line-up is small and stable and its key stays on the
                    // server, so the app keeps the known names rather than asking
                    // for a list the browser has no key to fetch
                    app.modelsFetched = true;
                } else if (provider === 'google') {
                    // Google AI doesn't have a public models list API for free tier
                    // Keep hardcoded list
                    app.modelsFetched = true;
                } else if (provider === 'nanogpt') {
                    // NanoGPT doesn't have a public models list API
                    // User enters model name manually
                    app.modelsFetched = true;
                } else if (provider === 'lmstudio') {
                    // LM Studio uses OpenAI-compatible API at /v1/models
                    // Normalize endpoint: strip trailing slashes and any /v1/* paths
                    let endpoint = (providerEndpoint(app, provider) || 'http://localhost:1234').replace(/\/+$/, '');
                    // Remove /v1/models, /v1/chat/completions, or just /v1 if user included it
                    endpoint = endpoint.replace(/\/v1(\/.*)?$/, '');
                    try {
                        const response = await fetch(`${endpoint}/v1/models`, {
                            signal: AbortSignal.timeout(5000)
                        });
                        if (response.ok) {
                            const data = await response.json();
                            // LM Studio returns models in OpenAI format
                            app.providerModels.lmstudio = (data.data || [])
                                .filter(m => m.id)
                                .map((m, idx) => ({
                                    id: m.id,
                                    name: m.id,
                                    recommended: idx === 0 // First model as recommended
                                }));
                            app.modelsFetched = true;
                            // Auto-select first model if none selected
                            if (provider === app.aiProvider && !app.aiModel && app.providerModels.lmstudio.length > 0) {
                                app.aiModel = app.providerModels.lmstudio[0].id;
                            }
                        }
                    } catch (e) {
                        console.warn('Failed to fetch LM Studio models:', e);
                        // Keep empty list - user will need to ensure LM Studio is running
                        app.modelsFetched = true;
                    }
                }
            } catch (e) {
                console.error('Failed to fetch models:', e);
                // Fall back to hardcoded list on error
            } finally {
                app.fetchingModels = false;
            }
        },

        /**
         * Resolve the provider/model a feature should use (see resolveTask above)
         */
        resolveTask,

        /** The temperature a feature is asked at (see taskTemperature above) */
        taskTemperature,

        /** Whether a feature's model reasons first (see taskThinking above) */
        taskThinking,

        /** The shape of a feature's answer (see taskAnswer above) */
        taskAnswer,

        /** The provider a feature uses: its own choice, or the default provider */
        effectiveProvider,

        /**
         * Model options for a provider, keeping the current choice in the list even
         * when the provider no longer offers it. Keeping it in the list rather than
         * adding a second option with the same value avoids the browser selecting
         * the wrong one.
         */
        providerModelChoices(app, provider, current) {
            const models = modelList(app, provider).slice();
            const id = current || '';
            if (!id || models.some(m => m.id === id)) return models;
            return [{ id, name: id }, ...models];
        },

        /** Model options for a feature */
        taskModelChoices(app, taskId) {
            return this.providerModelChoices(app, effectiveProvider(app, taskId), taskConfig(app, taskId).model);
        },

        /** Whether a feature's provider still needs an API key */
        taskNeedsKey(app, taskId) {
            const resolved = resolveTask(app, taskId);
            return resolved.mode === 'api' && resolved.missingKey;
        },

        /**
         * Switch the default provider, keeping each provider's own key and endpoint
         * @param {Object} app - Alpine app instance
         * @param {string} provider - Provider id to switch to
         */
        async switchProvider(app, provider) {
            // The key and endpoint fields still hold the outgoing provider's values,
            // so persist them before loading the new provider's.
            this.saveGenerationParams(app);
            app.aiProvider = provider;
            app.aiCredentialProvider = provider;
            app.aiApiKey = (app.aiProviderKeys && app.aiProviderKeys[provider]) || '';
            app.aiEndpoint = (app.aiProviderEndpoints && app.aiProviderEndpoints[provider]) || defaultEndpoint(provider);
            app.modelsFetched = false;
            app.aiModel = '';
            await this.fetchProviderModelsFor(app, provider);
            if (!app.aiModel) app.aiModel = recommendedModel(app, provider);
            this.saveGenerationParams(app);
            // The status line answers for the provider the writer is on now, not
            // the one the page loaded with.
            if (window.AI && window.AI.refreshKeyStatus) window.AI.refreshKeyStatus(app);
        },

        /**
         * Point one feature at its own provider (or back at the default)
         * @param {Object} app - Alpine app instance
         * @param {string} taskId - Feature id
         * @param {string} provider - Provider id, '' to use the default
         */
        async setTaskProvider(app, taskId, provider) {
            const config = { ...taskConfig(app, taskId), provider: provider || '', model: '' };
            if (provider && provider !== app.aiProvider) {
                // A feature on another provider needs that provider's model list
                // and its own key, which may still be missing.
                await this.fetchProviderModelsFor(app, provider);
            }
            if (provider) config.model = recommendedModel(app, provider);
            app.aiTaskSettings = { ...app.aiTaskSettings, [taskId]: config };
            this.saveGenerationParams(app);
        },

        /**
         * Scan for available local models
         * @param {Object} app - Alpine app instance
         */
        async scanLocalModels(app) {
            try {
                if (app.runtimeInfo && Array.isArray(app.runtimeInfo.ggufModels) && app.runtimeInfo.ggufModels.length > 0) {
                    const modelList = app.runtimeInfo.ggufModels.join('\n- ');
                    alert('ℹ️ Local GGUF Model Info:\n\n' +
                        'Detected model files:\n- ' + modelList + '\n\n' +
                        'The llama.cpp backend loads the first GGUF file it finds when Writingway starts.\n\n' +
                        'Connection URL: http://localhost:8080');
                    return;
                }

                alert('ℹ️ Local GGUF Model Info:\n\n' +
                    'No GGUF model files were detected in the models folder.\n\n' +
                    'Put a .gguf file in models/ and restart Writingway to enable local llama.cpp mode.');
            } catch (e) {
                console.error('Failed to scan models:', e);
                alert('Could not scan models folder');
            }
        },

        /**
         * Quick save for generation parameters (no validation/testing)
         * @param {Object} app - Alpine app instance
         */
        saveGenerationParams(app) {
            try {
                const credentialProvider = app.aiCredentialProvider || app.aiProvider;
                const providerKeys = { ...(app.aiProviderKeys || {}) };
                const providerEndpoints = { ...(app.aiProviderEndpoints || {}) };
                if (credentialProvider) {
                    if (app.aiApiKey) providerKeys[credentialProvider] = app.aiApiKey;
                    else delete providerKeys[credentialProvider];
                    if (app.aiEndpoint) providerEndpoints[credentialProvider] = app.aiEndpoint;
                    else delete providerEndpoints[credentialProvider];
                }
                app.aiProviderKeys = providerKeys;
                app.aiProviderEndpoints = providerEndpoints;

                const settings = {
                    mode: app.aiMode,
                    provider: app.aiProvider,
                    apiKey: app.rememberAIKey ? app.aiApiKey : undefined,
                    model: app.aiModel,
                    endpoint: app.aiEndpoint || (app.aiMode === 'local' ? 'http://localhost:8080' : ''),
                    temperature: app.temperature,
                    maxTokens: app.maxTokens,
                    useProviderDefaults: app.useProviderDefaults || false,
                    forceNonStreaming: app.forceNonStreaming || false,
                    // What a prompt may run to, whether that follows the model's
                    // window, and whether context may be given up to stay inside it
                    // (src/modules/model-budgets.js, src/modules/context-budget.js).
                    promptBudget: app.promptBudget,
                    followModelBudget: app.followModelBudget !== false,
                    trimPromptContext: app.trimPromptContext || false,
                    // What the draft feedback panel looks for, and where it looks
                    // (src/modules/draft-feedback.js).
                    feedbackAspects: Array.isArray(app.feedbackAspects) ? app.feedbackAspects : [],
                    feedbackScope: app.feedbackScope === 'chapter' ? 'chapter' : 'scene',
                    tasks: app.aiTaskSettings,
                    providerEndpoints: providerEndpoints,
                    // Keys are only kept on this browser when the user asked for that
                    providerKeys: app.rememberAIKey ? providerKeys : {}
                };
                localStorage.setItem('writingway:aiSettings', JSON.stringify(settings));
            } catch (e) {
                console.error('Failed to save generation params:', e);
            }
        },

        /**
         * Save AI settings and test connection
         * @param {Object} app - Alpine app instance
         */
        async saveAISettings(app) {
            try {
                if (app.aiMode === 'local' && !localAIAvailable(app)) {
                    throw new Error('Local GGUF mode is not available yet. Install llama.cpp and add a GGUF model first.');
                }

                // Save settings to localStorage
                this.saveGenerationParams(app);

                // Test connection
                app.showModelLoading = true;
                app.loadingMessage = 'Testing connection...';
                app.loadingProgress = 50;

                if (app.aiMode === 'local') {
                    // Test local server with retry logic for model loading
                    const endpoint = app.aiEndpoint || 'http://localhost:8080';
                    const maxRetries = 60; // Try for up to ~3 minutes (60 * 3s) - large models can take time
                    const retryDelay = 3000; // 3 seconds between retries
                    let attempt = 0;
                    let connected = false;

                    app.loadingMessage = 'Connecting to local server... (model may be loading, this can take a while for large models)';

                    while (attempt < maxRetries && !connected) {
                        try {
                            attempt++;
                            const progress = 50 + (attempt / maxRetries) * 45; // 50% to 95%
                            app.loadingProgress = Math.floor(progress);

                            const elapsed = Math.floor((attempt * retryDelay) / 1000);
                            app.loadingMessage = `Testing connection... (${elapsed}s elapsed, attempt ${attempt}/${maxRetries})`;

                            const controller = new AbortController();
                            const timeoutId = setTimeout(() => controller.abort(), 5000); // 5s timeout per request

                            const response = await fetch(endpoint + '/health', {
                                signal: controller.signal
                            });
                            clearTimeout(timeoutId);

                            if (response.ok) {
                                connected = true;
                                app.aiStatus = 'ready';
                                app.aiStatusText = 'AI Ready (Local)';
                                app.loadingProgress = 100;
                                app.loadingMessage = 'Connected!';
                                setTimeout(() => { app.showModelLoading = false; }, 500);
                                alert(`Connected to local server successfully! (took ${elapsed}s)`);
                                break;
                            }
                        } catch (err) {
                            // If fetch fails or times out, wait and retry
                            if (attempt < maxRetries) {
                                await new Promise(resolve => setTimeout(resolve, retryDelay));
                            }
                        }
                    }

                    if (!connected) {
                        const elapsed = Math.floor((attempt * retryDelay) / 1000);
                        throw new Error(`Could not connect to local server after ${elapsed}s. Make sure llama.cpp server is running and the model is loaded. Large models can take several minutes to load - you may need to wait and try again.`);
                    }
                } else if (app.aiProvider === 'lmstudio') {
                    // Test LM Studio connection via /v1/models endpoint
                    // Normalize endpoint: strip trailing slashes and any /v1/* paths
                    let endpoint = (app.aiEndpoint || 'http://localhost:1234').replace(/\/+$/, '');
                    endpoint = endpoint.replace(/\/v1(\/.*)?$/, '');
                    app.loadingMessage = 'Connecting to LM Studio...';

                    try {
                        const controller = new AbortController();
                        const timeoutId = setTimeout(() => controller.abort(), 10000); // 10s timeout

                        const response = await fetch(`${endpoint}/v1/models`, {
                            signal: controller.signal
                        });
                        clearTimeout(timeoutId);

                        if (response.ok) {
                            const data = await response.json();
                            // Update model list
                            app.providerModels.lmstudio = (data.data || [])
                                .filter(m => m.id)
                                .map((m, idx) => ({
                                    id: m.id,
                                    name: m.id,
                                    recommended: idx === 0
                                }));

                            // Auto-select first model if none selected
                            if (!app.aiModel && app.providerModels.lmstudio.length > 0) {
                                app.aiModel = app.providerModels.lmstudio[0].id;
                            }

                            // Save the normalized endpoint back
                            app.aiEndpoint = endpoint;

                            const modelCount = app.providerModels.lmstudio.length;
                            app.aiStatus = 'ready';
                            app.aiStatusText = `AI Ready (LM Studio)`;
                            app.loadingProgress = 100;
                            app.loadingMessage = 'Connected!';
                            setTimeout(() => { app.showModelLoading = false; }, 500);
                            alert(`Connected to LM Studio! Found ${modelCount} model(s).`);
                        } else {
                            throw new Error(`LM Studio returned status ${response.status}`);
                        }
                    } catch (err) {
                        throw new Error(`Could not connect to LM Studio at ${endpoint}. Make sure LM Studio is running and has a model loaded. Error: ${err.message}`);
                    }
                } else {
                    // Test API connection (basic validation)
                    if (!app.aiApiKey && !providerKeyless(app, app.aiProvider)) {
                        throw new Error('API key is required');
                    }
                    if (!app.aiModel && app.aiProvider !== 'lmstudio') {
                        throw new Error('Model name is required');
                    }

                    // The server is the one that holds the key, so it decides what
                    // the status says: a keyless provider whose deployment was given
                    // no key is not ready, and says so rather than reporting a
                    // success the first request would not honour.
                    if (window.AI && window.AI.refreshKeyStatus) window.AI.refreshKeyStatus(app);
                    app.loadingProgress = 100;
                    setTimeout(() => { app.showModelLoading = false; }, 500);

                    // Features on another provider, and the provider set above, can
                    // still be waiting for their key.
                    const missing = AI_TASKS
                        .filter(task => resolveTask(app, task.id).missingKey)
                        .map(task => `${task.name} (${providerName(resolveTask(app, task.id).provider)})`);
                    if (app.aiKeyMissing) {
                        missing.unshift(`the provider set above (${providerName(app.aiProvider)})`);
                    }
                    if (missing.length) {
                        alert('API settings saved! But no API key is set for ' +
                            missing.join(', ') + '. Add a key for those providers in AI Settings.');
                    } else {
                        alert('API settings saved! Ready to generate.');
                    }
                    return;
                }

                app.showAISettings = false;
            } catch (e) {
                console.error('AI settings save/test failed:', e);
                app.aiStatus = 'error';
                app.aiStatusText = 'Connection failed';
                app.showModelLoading = false;
                alert('Connection failed: ' + (e.message || e));
            }
        },

        /**
         * Load AI settings from localStorage
         * @param {Object} app - Alpine app instance
         */
        async loadAISettings(app) {
            try {
                const saved = localStorage.getItem('writingway:aiSettings');
                if (saved) {
                    const settings = JSON.parse(saved);
                    app.aiMode = settings.mode || 'api';
                    app.aiProvider = settings.provider || 'anthropic';
                    app.aiProviderKeys = settings.providerKeys || {};
                    app.aiProviderEndpoints = settings.providerEndpoints || {};
                    app.aiCredentialProvider = app.aiProvider;
                    app.aiApiKey = settings.apiKey || app.aiProviderKeys[app.aiProvider] || '';
                    app.rememberAIKey = !!(settings.apiKey || Object.keys(app.aiProviderKeys).length);
                    const savedModel = settings.model || '';
                    app.aiEndpoint = settings.endpoint || app.aiProviderEndpoints[app.aiProvider] || '';
                    app.temperature = settings.temperature || 0.8;
                    app.maxTokens = settings.maxTokens || 300;
                    app.useProviderDefaults = settings.useProviderDefaults || false;
                    app.forceNonStreaming = settings.forceNonStreaming || false;
                    app.promptBudget = Number(settings.promptBudget) > 0 ? Number(settings.promptBudget) : 6000;
                    // Settings saved before the budget followed the model have no
                    // switch, and follow it: that is what the app does now.
                    app.followModelBudget = settings.followModelBudget !== false;
                    app.trimPromptContext = settings.trimPromptContext || false;
                    app.feedbackAspects = Array.isArray(settings.feedbackAspects)
                        ? settings.feedbackAspects.slice()
                        : null;
                    app.feedbackScope = settings.feedbackScope === 'chapter' ? 'chapter' : 'scene';

                    // Restore per-feature choices, keeping defaults for anything absent
                    const tasks = {};
                    for (const task of AI_TASKS) {
                        tasks[task.id] = {
                            provider: '', model: '', temperature: null,
                            ...(settings.tasks && settings.tasks[task.id])
                        };
                        // A saved temperature that is not a usable number, or a saved
                        // one that is not the feature's own, falls back to the value
                        // AI_TASKS recommends.
                        tasks[task.id].temperature = Number(tasks[task.id].temperature) > 0
                            ? Number(tasks[task.id].temperature) : null;
                        // A feature on its own provider answers to that provider's
                        // list; one without a provider of its own follows the
                        // default above.
                        const provider = tasks[task.id].provider || app.aiProvider;
                        tasks[task.id].model = migrateModel(provider, tasks[task.id].model);
                    }
                    app.aiTaskSettings = tasks;

                    // Fetch fresh model list if we have API credentials (or a keyless provider)
                    if (app.aiMode === 'api' && (app.aiApiKey || providerKeyless(app, app.aiProvider))) {
                        await this.fetchProviderModels(app);
                    }
                    // Features on their own provider need that provider's model list too
                    if (app.aiMode === 'api') {
                        for (const task of AI_TASKS) {
                            const provider = tasks[task.id].provider;
                            if (provider && provider !== app.aiProvider) {
                                await this.fetchProviderModelsFor(app, provider);
                            }
                        }
                    }

                    // Set model AFTER fetching the list to ensure the dropdown has the option
                    app.aiModel = migrateModel(app.aiProvider, savedModel);
                }

                if (!localAIAvailable(app) && app.aiMode === 'local') {
                    app.aiMode = 'api';
                }

                if (localAIAvailable(app) && Array.isArray(app.runtimeInfo.ggufModels)) {
                    app.availableLocalModels = app.runtimeInfo.ggufModels.slice();
                } else {
                    app.availableLocalModels = [];
                }
            } catch (e) {
                console.error('Failed to load AI settings:', e);
            }
        }
    };

    // Export to window
    window.AISettings = AISettings;

    // Expose test helpers
    window.__test = window.__test || {};
    window.__test.AISettings = AISettings;
})();
