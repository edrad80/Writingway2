// Generation helpers module
// Exposes window.Generation with:
// - buildPrompt(beat, sceneContext, options) => string
// - streamGeneration(prompt, onToken(token)) => Promise<void>
(function () {
    // The app's own wording for each step lives in src/modules/instructions.js, so
    // it can be read and changed in one place. Read at call time, so the order the
    // two files load in does not matter.
    const instr = () => window.Instructions || {};

    // How a point of view narrows what the model may show, written as the rule the
    // model acts on rather than as the label the menu shows. A label on its own
    // ("close third") leaves the model to guess, and the guess is usually a looser,
    // more distant passage than the writer asked for.
    function povMechanism(pov, name) {
        const label = String(pov || '').toLowerCase();
        const mechanisms = instr().POV_MECHANISMS || {};
        const who = name || 'the protagonist';
        const mechanism = label.includes('1st') ? mechanisms.first
            : label.includes('2nd') ? mechanisms.second
            : label.includes('omniscient') ? mechanisms.omniscient
            : mechanisms.limited;
        return typeof mechanism === 'function' ? mechanism(who) : '';
    }

    function buildPrompt(beat, sceneContext, options = {}) {
        const defaults = instr();
        const povName = (options.povCharacter && options.povCharacter.trim()) ? options.povCharacter.trim() : 'the protagonist';
        const tenseText = (options.tense === 'present') ? 'present tense' : 'past tense';
        const povText = options.pov || '3rd person limited';
        const povSentence = `Point of view: ${povName}, ${tenseText}, ${povText}. ${povMechanism(povText, povName)}`;

        // Use custom system prompt if provided, otherwise fall back to default
        let systemPrompt;
        if (options.systemPrompt && typeof options.systemPrompt === 'string' && options.systemPrompt.trim()) {
            // Replace placeholders in custom system prompt
            systemPrompt = options.systemPrompt.trim()
                .replace(/\{povName\}/gi, povName)
                .replace(/\{tense\}/gi, tenseText)
                .replace(/\{pov\}/gi, povText);
        } else {
            // Default system prompt. The length is asked for once, in the request
            // itself, rather than in two places that could disagree.
            systemPrompt = `${defaults.PROSE_ROLE}\n\n${povSentence}\n\n${defaults.PROSE_VOICE}\n\n` +
                `${defaults.PROSE_RULES_HEADING}\n` +
                (defaults.PROSE_RULES || []).map(rule => `- ${rule}`).join('\n');
        }

        let contextText = '';
        if (sceneContext && sceneContext.length > 0) {
            // Include the full scene context - modern models have large context windows
            contextText = `\n\nCURRENT SCENE SO FAR:\n${sceneContext}`;
        }

        // The chapter written so far, so a scene drafted after others keeps the
        // thread (the chapter draft passes what the earlier scenes hold).
        let chapterText = '';
        if (options.chapterSoFar && typeof options.chapterSoFar === 'string' && options.chapterSoFar.trim()) {
            chapterText = `\n\nTHE CHAPTER SO FAR:\n${options.chapterSoFar.trim()}`;
        }

        // The project's story details (synopsis, genre, style), when it has any.
        // The text is built by src/modules/story-details.js.
        let storyText = '';
        if (options.storyText && typeof options.storyText === 'string' && options.storyText.trim()) {
            storyText = `\n\n${options.storyText.trim()}`;
        }

        // The story bible: the cast, the world and the plan of the chapter being
        // written. It goes with every passage, so a scene keeps to what the story
        // has settled whether or not the beat names anything. The text is built by
        // src/modules/story-bible.js.
        let bibleText = '';
        if (options.bibleText && typeof options.bibleText === 'string' && options.bibleText.trim()) {
            bibleText = `\n\n${options.bibleText.trim()}`;
        }

        // If a prose prompt template is provided, include it before the BEAT so the model can use it.
        // When `options.preview === true` we avoid adding explicit debug markers so the preview is cleaner.
        let proseTemplateText = '';
        if (options.prosePrompt && typeof options.prosePrompt === 'string' && options.prosePrompt.trim()) {
            if (options.preview) {
                proseTemplateText = `\n\n${options.prosePrompt.trim()}`;
            } else {
                // Add explicit markers to make the template visible during debugging/inspection
                proseTemplateText = `\n\n--- PROMPT TEMPLATE START ---\n${options.prosePrompt.trim()}\n--- PROMPT TEMPLATE END ---`;
            }
        }

        // If compendium entries are provided, include them as references before the BEAT.
        let compendiumText = '';
        if (options.compendiumEntries && Array.isArray(options.compendiumEntries) && options.compendiumEntries.length > 0) {
            compendiumText = '\n\nCOMPENDIUM REFERENCES:\n';
            for (const ce of options.compendiumEntries) {
                try {
                    const title = ce.title || ('entry ' + (ce.id || ''));
                    // Per-column sheet fields plus the free-text body.
                    const body = (window.Compendium && typeof window.Compendium.entryText === 'function')
                        ? window.Compendium.entryText(ce)
                        : (ce.body || ce.description || '');
                    compendiumText += `\n-- ${title} --\n${body}\n`;
                } catch (e) { /* ignore */ }
            }
        }

        // If scene summaries are provided, include them as context before the BEAT.
        let sceneSummariesText = '';
        if (options.sceneSummaries && Array.isArray(options.sceneSummaries) && options.sceneSummaries.length > 0) {
            sceneSummariesText = '\n\nPREVIOUS SCENES:\n';
            for (const scene of options.sceneSummaries) {
                try {
                    const title = scene.title || 'Untitled Scene';
                    const summary = scene.summary || '';
                    if (summary) {
                        sceneSummariesText += `\n-- ${title} --\n${summary}\n`;
                    }
                } catch (e) { /* ignore */ }
            }
        }

        // The parts of the prompt, in the order they are sent, each with the name
        // the size report and the prompt preview show it by. Joining the parts
        // gives exactly the string the model receives, so what is counted is what
        // goes out. Only the reference material may be given up when a prompt is
        // over its budget: the request itself is never touched.
        const blocks = [{ role: 'system', label: 'System prompt', text: systemPrompt }];
        for (const part of [
            { label: 'Current scene', text: contextText },
            { label: 'The chapter so far', text: chapterText, trimmable: true },
            { label: 'Prose prompt', text: proseTemplateText },
            { label: 'Story details', text: storyText },
            { label: 'Story bible', text: bibleText },
            { label: 'Compendium references', text: compendiumText, trimmable: true },
            { label: 'Previous scenes', text: sceneSummariesText, trimmable: true }
        ]) {
            if (part.text) blocks.push({ role: 'user', ...part });
        }

        // Strip mention markup while preserving titles in beat instructions
        let cleanedBeat = beat;
        // Preserve @[Title] compendium titles
        cleanedBeat = cleanedBeat.replace(/@\[([^\]]+)\]/g, '$1');
        // Preserve #[Title] scene titles
        cleanedBeat = cleanedBeat.replace(/#\[([^\]]+)\]/g, '$1');
        // Clean up extra whitespace
        cleanedBeat = cleanedBeat.replace(/\s+/g, ' ').trim();

        // The rules again, immediately before the beat: the prose prompt, the story
        // details and the references all sit between the system prompt and the
        // request, so this is the last thing read before the beat itself. It is part
        // of the request, so it is never given up to fit a budget.
        const place = options.scenePosition && defaults.passagePlace
            ? `${defaults.passagePlace(options.scenePosition.index, options.scenePosition.total,
                options.chapterTitle)}\n`
            : '';
        // A scene with no prose in it is opened rather than continued.
        const opening = !String(sceneContext || '').trim() ? defaults.PASSAGE_OPEN : defaults.PASSAGE_CONTINUE;
        blocks.push({
            role: 'user', label: 'How to write this passage',
            text: `\n\n${defaults.PASSAGE_LABEL}\n${povSentence}\n` +
                `${defaults.PASSAGE_STAY}\n${place}${opening}`
        });

        // A chapter draft asks for a scene's worth of prose; a single beat asks
        // for the next couple of paragraphs.
        const closing = options.wordTarget > 0
            ? defaults.closingScene(options.wordTarget)
            : defaults.CLOSING_PARAGRAPHS;
        blocks.push({
            role: 'user', label: 'The beat',
            text: `\n\n${defaults.BEAT_LABEL}\n${cleanedBeat}\n\n${closing}`
        });

        // The budget is only reported, and context only given up, when the module
        // that knows how is loaded. Without it a prompt is built exactly as it was
        // before there was a budget, which is what the module's own tests rely on.
        const budgets = window.ContextBudget || null;
        const wanted = Number(options.budget) > 0 ? Number(options.budget)
            : (budgets ? budgets.DEFAULT_BUDGET : 0);
        const sent = budgets && options.trim ? budgets.fit(blocks, wanted).blocks : blocks;

        const systemText = (sent.find(block => block.role === 'system') || {}).text || '';
        const userContent = sent.filter(block => block.role !== 'system' && block.included !== false)
            .map(block => block.text).join('');

        // Return object with both messages array (for APIs) and string format (for local)
        const result = {
            messages: [
                { role: 'system', content: systemText },
                { role: 'user', content: userContent }
            ],
            // Every part of the prompt, in order, for the size report and the preview
            blocks: sent,
            // Legacy string format for local models with chat template
            asString: function () {
                return `<|im_start|>system\n${systemText}<|im_end|>\n<|im_start|>user\n${userContent}<|im_end|>\n<|im_start|>assistant\n`;
            }
        };
        // How big the prompt is, part by part, against the budget.
        if (budgets) result.budget = budgets.report(sent, wanted);
        return result;
    }

    // The app's own summary wording lives in src/modules/instructions.js with the
    // rest of it. It is read when a summary is asked for rather than copied at load
    // time, so the two files can load in either order and there is still one copy of
    // the words.
    const summaryInstruction = chapter => instr()[chapter ? 'CHAPTER_SUMMARY' : 'SUMMARY'] || '';

    /**
     * The messages for a summary: the writer's own summary prompt when they have
     * one, the app's own instruction when they have not.
     * @param {string} text - The scene, or a chapter's scene summaries
     * @param {string} [instruction] - The text of a saved summary prompt
     * @param {Object} [options] - chapter: summarize a chapter, not a scene
     * @returns {{role: string, content: string}[]}
     */
    function buildSummaryPrompt(text, instruction = '', { chapter = false } = {}) {
        const saved = String(instruction || '').trim();
        const ask = chapter
            ? `${instr().CHAPTER_SUMMARY_ASK}\n\n${text}`
            : `${instr().SUMMARY_ASK}\n\n${text}`;
        return [
            { role: 'system', content: saved || summaryInstruction(chapter) },
            { role: 'user', content: ask }
        ];
    }

    // Fall back to the app's default provider when the settings module is absent
    // (for example in unit tests, which load this file on its own).
    function resolveAISettings(app, task) {
        if (window.AISettings && typeof window.AISettings.resolveTask === 'function') {
            return window.AISettings.resolveTask(app, task);
        }
        return {
            mode: app?.aiMode || 'local',
            provider: app?.aiProvider || 'anthropic',
            apiKey: app?.aiApiKey || '',
            model: app?.aiModel || '',
            endpoint: app?.aiEndpoint || 'http://localhost:8080',
            temperature: Number(app?.temperature) || 0.8,
            missingKey: false
        };
    }

    function noKeyMessage(resolved) {
        const settings = window.AISettings || {};
        const name = (settings.PROVIDER_NAMES && settings.PROVIDER_NAMES[resolved.provider]) || resolved.provider;
        const entry = (settings.AI_TASKS || []).find(t => t.id === resolved.task);
        const used = entry ? `, used by ${entry.name}` : '';
        return `No API key is set for ${name}${used}. Add one in AI Settings.`;
    }

    /**
     * Stream an answer.
     * @param {Object|Array} prompt - A buildPrompt() result, or a messages array
     * @param {Function} onToken - Called with each piece of the answer
     * @param {Object} app - Alpine app instance
     * @param {Object} [options] - signal to cancel, the feature (task) whose
     *  provider, model and temperature to use, and maxTokens for a call that needs
     *  more room than the app's setting (a whole scene rather than the next
     *  paragraph)
     */
    async function streamGeneration(prompt, onToken, app, { signal, task, maxTokens: roomFor } = {}) {
        // Each feature can use its own provider and model; see AI Settings
        const resolved = resolveAISettings(app, task);
        const aiMode = resolved.mode;
        const aiProvider = resolved.provider;
        const aiApiKey = resolved.apiKey;
        const aiModel = resolved.model;
        const aiEndpoint = resolved.endpoint;
        const useProviderDefaults = app?.useProviderDefaults || false;
        // Each feature asks at its own temperature: prose wants room to surprise,
        // a read of the draft wants the same answer twice. See AI_TASKS in
        // src/modules/ai-settings.js.
        const temperature = Number(resolved.temperature) > 0
            ? Number(resolved.temperature)
            : (Number(app?.temperature) || 0.8);
        // A caller that asks for a whole scene needs more room than the app's
        // setting allows for the next couple of paragraphs.
        const maxTokens = roomFor || app?.maxTokens || 300;

        // Convert prompt to appropriate format
        let promptStr = prompt;
        let messages = null;

        if (typeof prompt === 'object' && prompt.messages) {
            // buildPrompt() result with messages and asString()
            messages = prompt.messages;
            if (aiMode === 'local') {
                // Use string format for local server
                promptStr = prompt.asString();
            }
        } else if (Array.isArray(prompt)) {
            // Raw messages array (e.g., from workshop chat)
            messages = prompt;
            if (aiMode === 'local') {
                // Convert messages array to ChatML format for local server
                promptStr = messagesToChatML(messages);
            }
        }

        if (aiMode === 'api') {
            // API Mode - use configured provider with messages
            if (resolved.missingKey) throw new Error(noKeyMessage(resolved));
            return await streamGenerationAPI(messages || promptStr, onToken, aiProvider, aiApiKey, aiModel, aiEndpoint, temperature, maxTokens, app, useProviderDefaults, signal);
        } else {
            // Local Mode - use llama-server with string prompt
            return await streamGenerationLocal(promptStr, onToken, aiEndpoint, temperature, maxTokens, useProviderDefaults, signal);
        }
    }

    /**
     * Convert messages array to ChatML format string
     * @param {Array} messages - Array of {role, content} objects
     * @returns {string} - Formatted ChatML string
     */
    function messagesToChatML(messages) {
        if (!Array.isArray(messages)) return '';

        let result = '';
        for (const msg of messages) {
            result += `<|im_start|>${msg.role}\n${msg.content}<|im_end|>\n`;
        }
        // Add assistant start tag for completion
        result += '<|im_start|>assistant\n';
        return result;
    }

    async function streamGenerationLocal(prompt, onToken, endpoint, temperature, maxTokens, useProviderDefaults, signal) {
        // Local llama-server completion
        const requestBody = {
            prompt: prompt,
            top_p: 0.9,
            stop: ['<|im_end|>', '<|endoftext|>', '\n\n\n\n', 'USER:', 'HUMAN:'],
            stream: true
        };

        // Only include temperature and maxTokens if not using provider defaults
        if (!useProviderDefaults) {
            requestBody.n_predict = maxTokens || 300;
            requestBody.temperature = temperature || 0.8;
        }

        const response = await fetch(endpoint.replace(/\/+$/, '') + '/completion', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(requestBody),
            signal
        });
        return readResponse(response, 'local', onToken, signal);
    }

    async function streamGenerationAPI(prompt, onToken, provider, apiKey, model, customEndpoint, temperature, maxTokens, app, useProviderDefaults, signal) {
        // API Mode - construct request based on provider
        let url, headers, body;

        // Convert prompt to messages if needed
        let messages;
        if (Array.isArray(prompt)) {
            messages = prompt;
        } else if (typeof prompt === 'string') {
            messages = [{ role: 'user', content: prompt }];
        } else {
            messages = [{ role: 'user', content: String(prompt) }];
        }

        const temp = temperature || 0.8;
        const maxTok = maxTokens || 300;
        const hosted = !!(app?.runtimeInfo?.hosted);

        // Check if user has explicitly forced non-streaming mode
        const userForcedNonStreaming = app?.forceNonStreaming || false;

        // Detect thinking models that don't support streaming
        // This includes known patterns and can be expanded as new models emerge
        // TODO: Consider adding a user-facing "Force non-streaming" toggle in AI settings
        // for models that aren't auto-detected but still need it
        const modelLower = (model || '').toLowerCase();
        const isThinkingModel = model && (
            // OpenAI o-series (o1, o3, o4, etc.)
            /\bo[0-9](?:[-_]|$)/.test(modelLower) ||
            // Explicit reasoning/thinking indicators
            modelLower.includes('reasoning') ||
            modelLower.includes('think') ||
            modelLower.includes('thought') ||
            // Known thinking model families
            modelLower.includes('deepseek-reasoner') ||
            modelLower.includes('qwq') ||
            modelLower.includes('r1') && modelLower.includes('deepseek')
        );

        const shouldDisableStreaming = userForcedNonStreaming || isThinkingModel;

        if (provider === 'openrouter') {
            url = 'https://openrouter.ai/api/v1/chat/completions';
            headers = {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${apiKey}`,
                'X-Title': 'Writingway'
            };
            body = {
                model: model || 'google/gemini-3.8-flash',
                messages: messages,
                stream: !shouldDisableStreaming // Disable streaming for thinking models or if forced
            };
            // Only include temperature/max_tokens if not using provider defaults
            if (!useProviderDefaults) {
                body.temperature = temp;
                body.max_tokens = maxTok;
            }
        } else if (provider === 'anthropic') {
            url = 'https://api.anthropic.com/v1/messages';
            headers = {
                'Content-Type': 'application/json',
                'x-api-key': apiKey,
                'anthropic-version': '2023-06-01'
            };
            body = {
                model: model || 'claude-sonnet-5-5',
                messages: messages.filter(message => message.role !== 'system'),
                system: messages.filter(message => message.role === 'system').map(message => message.content).join('\n\n'),
                stream: !userForcedNonStreaming
            };
            // Only include temperature/max_tokens if not using provider defaults
            if (!useProviderDefaults) {
                body.temperature = temp;
                body.max_tokens = maxTok;
            } else {
                // Anthropic requires max_tokens to be set, use a high default
                body.max_tokens = 4096;
            }
        } else if (provider === 'openai') {
            url = 'https://api.openai.com/v1/chat/completions';
            headers = {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${apiKey}`
            };
            body = {
                model: model || 'gpt-6.2-sol',
                messages: messages,
                stream: !shouldDisableStreaming // Disable streaming for thinking models or if forced
            };
            // Only include temperature/max_tokens if not using provider defaults
            if (!useProviderDefaults) {
                body.temperature = temp;
                body.max_tokens = maxTok;
            }
        } else if (provider === 'google') {
            // Google AI uses a different API format - extract text from messages
            const text = messages.map(m => m.content).join('\n\n');
            url = `https://generativelanguage.googleapis.com/v1beta/models/${model || 'gemini-3.8-flash'}:streamGenerateContent?alt=sse`;
            headers = { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey };
            body = {
                contents: [{ parts: [{ text: text }] }]
            };
            // Only include generationConfig if not using provider defaults
            if (!useProviderDefaults) {
                body.generationConfig = {
                    temperature: temp,
                    maxOutputTokens: maxTok
                };
            }
        } else if (provider === 'nanogpt') {
            // NanoGPT uses OpenAI-compatible API
            // Normalize endpoint: strip trailing slashes
            let endpoint = (customEndpoint || 'https://nano-gpt.com/api').replace(/\/+$/, '');
            url = `${endpoint}/chat/completions`;
            headers = {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${apiKey}`
            };
            body = {
                model: model,
                messages: messages,
                stream: !shouldDisableStreaming
            };
            // Only include temperature/max_tokens if not using provider defaults
            if (!useProviderDefaults) {
                body.temperature = temp;
                body.max_tokens = maxTok;
            }
        } else if (provider === 'deepseek') {
            // DeepSeek uses an OpenAI-compatible API
            url = 'https://api.deepseek.com/chat/completions';
            headers = {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${apiKey}`
            };
            body = {
                model: model || 'deepseek-flash',
                messages: messages,
                stream: !shouldDisableStreaming
            };
            // Only include temperature/max_tokens if not using provider defaults
            if (!useProviderDefaults) {
                body.temperature = temp;
                body.max_tokens = maxTok;
            }
        } else if (provider === 'lmstudio') {
            // LM Studio uses OpenAI-compatible API
            // Normalize endpoint: strip trailing slashes and any /v1/* paths
            let endpoint = (customEndpoint || 'http://localhost:1234').replace(/\/+$/, '');
            endpoint = endpoint.replace(/\/v1(\/.*)?$/, '');
            url = `${endpoint}/v1/chat/completions`;
            headers = {
                'Content-Type': 'application/json'
            };
            body = {
                model: model,
                messages: messages,
                stream: !shouldDisableStreaming
            };
            // Only include temperature/max_tokens if not using provider defaults
            if (!useProviderDefaults) {
                body.temperature = temp;
                body.max_tokens = maxTok;
            }
        } else if (provider === 'custom') {
            url = customEndpoint;
            headers = {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${apiKey}`
            };
            body = {
                model: model,
                messages: messages,
                stream: !shouldDisableStreaming
            };
            // Only include temperature/max_tokens if not using provider defaults
            if (!useProviderDefaults) {
                body.temperature = temp;
                body.max_tokens = maxTok;
            }
        }

        // Hosted deployments route keyed providers through the server so the
        // API keys never reach the browser. The provider list is shared with
        // src/modules/ai-settings.js (see the note at the top of api/ai.js).
        const hostedProviders = (window.AISettings && window.AISettings.HOSTED_PROVIDERS) || ['anthropic', 'deepseek'];
        if (hosted && hostedProviders.includes(provider)) {
            const response = await fetch('/api/ai', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ provider, body }),
                signal
            });
            // Anthropic and DeepSeek reply in different shapes; a provider added
            // later picks whichever of the two readers matches its responses.
            return readResponse(response, provider === 'anthropic' ? 'anthropic' : 'openai', onToken, signal);
        }

        if (!url) throw new Error('Configure a generation endpoint in AI Settings');
        const endpoint = new URL(url);
        if (!['https:', 'http:'].includes(endpoint.protocol) || endpoint.username || endpoint.password) {
            throw new Error('Use an HTTP or HTTPS endpoint without credentials in the URL');
        }
        const response = await fetch(url, {
            method: 'POST', headers, body: JSON.stringify(body), signal, redirect: 'error'
        });
        return readResponse(response, provider, onToken, signal);
    }

    function responseParts(data, provider) {
        if (provider === 'local') return { text: data.content, done: data.stop === true };
        if (provider === 'anthropic') {
            const blocks = data.content || (data.content_block ? [data.content_block] : []);
            return {
                text: data.delta?.type === 'text_delta' ? data.delta.text :
                    blocks.filter(block => block.type === 'text').map(block => block.text).join(''),
                finishReason: data.stop_reason || data.delta?.stop_reason,
                done: data.type === 'message_stop'
            };
        }
        if (provider === 'google') {
            const candidate = data.candidates?.[0];
            return {
                text: candidate?.content?.parts?.filter(part => !part.thought).map(part => part.text || '').join(''),
                finishReason: candidate?.finishReason
            };
        }
        const choice = data.choices?.[0];
        return { text: choice?.delta?.content ?? choice?.message?.content, finishReason: choice?.finish_reason };
    }

    // Why a request failed, in words a writer can act on. The proxy answers a
    // missing key with 503 and a JSON message (api/ai.js), so whatever it said is
    // kept and the status only fills in what it did not.
    async function failureMessage(response) {
        let detail = '';
        try {
            const data = await response.clone().json();
            detail = String((data && (data.error || data.message)) || '').trim();
        } catch (e) {
            detail = '';
        }
        // The server's own sentence leads, since it names the provider that
        // refused; the advice that follows is the part it cannot know.
        const said = detail ? `${detail.replace(/^[a-z]/, letter => letter.toUpperCase())}` +
            `${/[.!?]$/.test(detail) ? '' : '.'} ` : '';
        if (response.status === 503) {
            return `${said}No API key for this provider is set on the server. ` +
                'Add your own in AI Settings, or pick a model that needs none.';
        }
        if (response.status === 401 || response.status === 403) {
            return `${said}The API key was refused. Check it in AI Settings.`;
        }
        if (response.status === 429) {
            return `${said}The provider is rate limiting this key. Wait a moment and try again.`;
        }
        if (response.status >= 500) {
            return `${said}The provider server failed (HTTP ${response.status}). Try again in a moment.`;
        }
        return `${said}The generation request was refused (HTTP ${response.status}).`;
    }

    async function readResponse(response, provider, onToken, signal) {
        if (!response.ok) throw new Error(await failureMessage(response));
        let hasProse = false;
        let finishReason = null;
        let thought = false;
        let remainder = '';

        function emit(text) {
            if (!text) return;
            signal?.throwIfAborted();
            hasProse ||= !!text.trim();
            onToken(text);
        }

        // Some OpenAI-compatible and local models embed thinking tags in text.
        // Keep partial tags across transport chunks so they cannot leak into prose.
        function filterText(text) {
            remainder += text;
            while (remainder) {
                const tag = thought ? '</think>' : '<think>';
                const index = remainder.indexOf(tag);
                if (index !== -1) {
                    if (!thought) emit(remainder.slice(0, index));
                    remainder = remainder.slice(index + tag.length);
                    thought = !thought;
                    continue;
                }
                let keep = Math.min(remainder.length, tag.length - 1);
                while (keep && !tag.startsWith(remainder.slice(-keep))) keep--;
                if (!thought) emit(remainder.slice(0, remainder.length - keep));
                remainder = keep ? remainder.slice(-keep) : '';
                break;
            }
        }

        function consume(data) {
            signal?.throwIfAborted();
            if (data.error || data.type === 'error') throw new Error('Generation server reported an error');
            const parts = responseParts(data, provider);
            if (typeof parts.text === 'string') filterText(parts.text);
            finishReason = parts.finishReason || finishReason;
            return parts.done;
        }

        if (response.headers.get('content-type')?.includes('application/json')) {
            const data = await response.json();
            for (const item of Array.isArray(data) ? data : [data]) consume(item);
        } else {
            for await (const event of streamEvents(response.body)) {
                if (event === '[DONE]' || consume(JSON.parse(event))) break;
            }
        }

        if (!thought) emit(remainder);
        signal?.throwIfAborted();
        if (!hasProse) throw new Error('The model returned no prose. Check the model or increase Max Length.');
        return { finishReason };
    }

    async function* streamEvents(body) {
        if (!body) throw new Error('Generation response has no body');
        const reader = body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let event = [];
        try {
            while (true) {
                const { done, value } = await reader.read();
                buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
                const lines = buffer.split(/\r?\n/);
                buffer = done ? '' : lines.pop();
                for (const line of lines) {
                    if (!line) {
                        if (event.length) yield event.join('\n');
                        event = [];
                    } else if (line.startsWith('data:')) {
                        const data = line.slice(5).trimStart();
                        // Older local servers can send one JSON payload per line.
                        if (event.length && (event[0] === '[DONE]' || event[0].endsWith('}'))) {
                            let complete = event[0] === '[DONE]';
                            try { JSON.parse(event.join('\n')); complete = true; } catch { /* Partial event */ }
                            if (complete) {
                                yield event.join('\n');
                                event = [];
                            }
                        }
                        event.push(data);
                    } else if (/^[{\[]/.test(line.trim())) {
                        yield line.trim();
                    }
                }
                if (done) {
                    if (event.length) yield event.join('\n');
                    break;
                }
            }
        } finally {
            try { await reader.cancel(); } catch { /* Stream may already be closed or aborted */ }
            reader.releaseLock();
        }
    }

    /**
     * Load prompt history for current project
     * @param {Object} app - Alpine app instance
     */
    async function loadPromptHistory(app) {
        if (!app.currentProject) {
            app.promptHistoryList = [];
            return;
        }
        try {
            const history = await db.promptHistory
                .where('projectId')
                .equals(app.currentProject.id)
                .reverse()
                .sortBy('timestamp');
            app.promptHistoryList = history;
        } catch (e) {
            console.error('Failed to load prompt history:', e);
            app.promptHistoryList = [];
        }
    }

    const active = new WeakMap();

    /**
     * The prompt for one beat, with everything the app knows that belongs in it:
     * the prose prompt, the story details, the compendium entries and the scenes
     * the beat points at.
     * @param {Object} app - Alpine app instance
     * @param {string} beat - What happens next
     * @param {string} content - The prose already written for this scene
     * @param {boolean} [preview] - Build the prompt as the preview panel shows it
     * @param {Object} [extra] - chapterSoFar (the chapter's prose before this
     *  scene), wordTarget (the words a whole scene should run to), task (the
     *  feature whose model the prompt budget follows), scenePosition with
     *  chapterTitle (which scene of how many the chapter draft is on), and
     *  chapter with chapterFields (the chapter's own plan from the outline, which
     *  every passage keeps to)
     * @returns {Promise<Object>} - The prompt, with `blocks` (every part of it, in
     *  order), `budget` (the size report), `budgetInfo` (the number it was sized
     *  against and where that number came from) and `proseInfo` (which prose
     *  prompt it was built from)
     */
    async function buildBeatPrompt(app, beat, content, preview = false, extra = {}) {
        const [prose, panel, entries, summaries] = await Promise.all([
            app.resolveProsePromptInfo(), app.buildContextFromPanel(),
            app.resolveCompendiumEntriesFromBeat(beat), app.resolveSceneSummariesFromBeat(beat)
        ]);
        // The bible this passage has to keep to: the cast, the world, and the plan
        // the outline gave the chapter being written. See src/modules/story-bible.js.
        const bibleText = window.StoryBible && typeof window.StoryBible.promptText === 'function'
            ? await window.StoryBible.promptText(app, {
                chapter: extra.chapter || null, fields: extra.chapterFields || null
            })
            : '';
        const compendium = new Map([...panel.compendiumEntries, ...entries].map(entry => [entry.id, entry]));
        // Explicit full-scene context takes precedence over a mention's summary.
        const scenes = new Map([...summaries, ...panel.sceneSummaries].map(scene => [scene.id, scene]));
        // The budget a prompt is sized against, and where it came from: the feature
        // whose model it is, is the one that will send it. See
        // src/modules/model-budgets.js.
        const budgetInfo = window.ModelBudgets
            ? window.ModelBudgets.forTask(app, extra.task || 'writing', {
                manual: app.promptBudget, follow: app.followModelBudget !== false
            })
            : { tokens: app.promptBudget, follows: false, window: null, source: 'manual' };
        const prompt = buildPrompt(beat, content, {
            povCharacter: app.povCharacter, pov: app.pov, tense: app.tense,
            prosePrompt: prose?.text, systemPrompt: prose?.systemText, preview,
            // The story's synopsis, genre and style go with every prose prompt.
            storyText: window.StoryDetails
                ? window.StoryDetails.contextText(window.StoryDetails.values(app))
                : '',
            // The bible the passage has to keep to: the cast, the world, and this
            // chapter's own plan.
            bibleText,
            chapterSoFar: extra.chapterSoFar || '',
            wordTarget: extra.wordTarget || 0,
            // Where this scene sits in its chapter, when a chapter draft is writing
            // it, so the prompt can say that the chapter is not finished here.
            scenePosition: extra.scenePosition || null,
            chapterTitle: extra.chapterTitle || '',
            // What the writer allows a prompt to run to, and whether context may be
            // given up to stay inside it. See src/modules/context-budget.js.
            budget: budgetInfo.tokens,
            trim: !!app.trimPromptContext,
            compendiumEntries: [...compendium.values()], sceneSummaries: [...scenes.values()]
        });
        // Which prose prompt it was built from, for the preview's own header.
        prompt.proseInfo = { id: prose?.id || null, source: prose?.source || 'none' };
        prompt.budgetInfo = budgetInfo;
        return prompt;
    }

    function clearResult(app) {
        app.generationResult = null;
        app.showGeneratedHighlight = false;
    }

    function cancel(app) {
        active.get(app.instanceKey || app)?.abort();
    }

    function leaveScene(app) {
        cancel(app);
        if (app.showRewriteModal) window.Editor.discardRewrite(app);
        clearResult(app);
        app.generationError = '';
        app.generationPreview = '';
    }

    function resultMatches(app, result) {
        return result && result.sceneId === app.currentScene?.id &&
            result.projectId === app.currentProject?.id &&
            app.currentScene.content.startsWith(result.prefix + result.text);
    }

    async function retry(app) {
        const result = app.generationResult;
        if (!resultMatches(app, result)) {
            app.generationError = 'The generated passage changed. Edit it directly to keep your revisions safe.';
            return;
        }
        return generateFromBeat(app, result);
    }

    async function discard(app) {
        if (app.isGenerating) return;
        const result = app.generationResult;
        if (!resultMatches(app, result)) {
            app.generationError = 'The generated passage changed. Edit it directly to keep your revisions safe.';
            return;
        }
        app.currentScene.content = result.prefix +
            app.currentScene.content.slice(result.prefix.length + result.text.length);
        clearResult(app);
        return app.saveScene();
    }

    // Why a click on Generate did not start anything, in one line.
    function whyNotStarted(app, { beat, scene, projectId }) {
        if (!beat || !String(beat).trim()) return 'Write what happens next in the beat box, then generate.';
        if (!projectId) return 'Open a project first.';
        if (!scene) return 'Open the scene this passage belongs to.';
        if (app.aiKeyMissing) {
            const name = (window.AISettings && window.AISettings.providerName &&
                window.AISettings.providerName(app.aiProvider)) || app.aiProvider || 'this provider';
            return `No ${name} API key is set on this deployment. Add your own in AI Settings to write here.`;
        }
        if (app.aiStatus === 'loading') return 'Still connecting to the model. Give it a moment, then generate again.';
        if (app.aiStatus !== 'ready') return 'AI is not set up yet: generation needs an API key. Add one in AI Settings.';
        return 'That is already running.';
    }

    async function generateFromBeat(app, previous = null) {
        const beat = previous?.beat || app.beatInput;
        const scene = app.currentScene;
        const projectId = app.currentProject?.id;
        if (!beat?.trim() || !scene || !projectId || app.aiStatus !== 'ready' || app.isGenerating || (!previous && app.generationResult)) {
            // A click that cannot start anything says why; a button that looks
            // live and does nothing is what makes the panel feel broken.
            if (!previous) app.generationError = whyNotStarted(app, { beat, scene, projectId });
            return;
        }
        const original = scene.content || '';
        const prefix = previous?.prefix ?? original;
        const suffix = previous ? original.slice(prefix.length + previous.text.length) : '';
        const controller = new AbortController();
        const { signal } = controller;
        const stillHere = () => app.currentScene === scene && app.currentProject?.id === projectId;
        active.set(app.instanceKey || app, controller);
        app.isGenerating = true;
        app.generationPreview = '';
        app.generationError = '';
        try {
            const prompt = previous?.prompt || await buildBeatPrompt(app, beat, prefix);
            signal.throwIfAborted();
            if (!stillHere()) return;

            let text = '';
            await window.Generation.streamGeneration(prompt, token => {
                signal.throwIfAborted();
                if (!stillHere()) {
                    controller.abort();
                    signal.throwIfAborted();
                }
                text += token;
                app.generationPreview = text;
            }, app, { signal, task: 'writing' });
            signal.throwIfAborted();
            if (!stillHere()) return;
            if (!text.trim()) throw new Error('The model returned no prose.');
            if (scene.content !== original) throw new Error('The scene changed during generation. Your edits have been kept.');

            scene.content = prefix + text + suffix;
            app.generationResult = { sceneId: scene.id, projectId, prefix, text, beat, prompt };
            const result = app.generationResult;
            app.$nextTick(() => {
                if (!stillHere() || app.generationResult !== result) return;
                const editor = document.querySelector('.editor-textarea');
                editor?.setSelectionRange(prefix.length, prefix.length + text.length);
            });
            setTimeout(() => {
                if (app.generationResult === result) app.showGeneratedHighlight = false;
            }, 5000);
            app.showGeneratedHighlight = true;
            if (!previous && app.beatInput === beat) app.beatInput = '';
            await app.saveScene();
            if (!stillHere()) return;

            try {
                await db.promptHistory.add({
                    id: Date.now().toString() + '-' + Math.random().toString(36).slice(2, 9),
                    projectId, sceneId: scene.id, timestamp: new Date(), beat, prompt: prompt.asString()
                });
            } catch (error) {
                console.warn('Failed to save prompt history:', error);
            }
        } catch (error) {
            if (!signal.aborted && stillHere()) app.generationError = error.message || 'Generation failed';
        } finally {
            active.delete(app.instanceKey || app);
            app.isGenerating = false;
            app.generationPreview = '';
        }
    }

    window.Generation = {
        buildPrompt, buildBeatPrompt, streamGeneration, loadPromptHistory, generateFromBeat,
        clearResult, cancel, leaveScene, retry, discard,
        povMechanism, buildSummaryPrompt,
        // The app's own summary instruction, read from src/modules/instructions.js
        // when it is asked for rather than copied at load time.
        get SUMMARY_INSTRUCTION() { return summaryInstruction(false); },
        get CHAPTER_SUMMARY_INSTRUCTION() { return summaryInstruction(true); }
    };
})();
