// Generation helpers module
// Exposes window.Generation with:
// - buildPrompt(beat, sceneContext, options) => string
// - streamGeneration(prompt, onToken(token)) => Promise<void>
(function () {
    // The app's own wording for each step lives in src/modules/instructions.js, so
    // it can be read and changed in one place. Read at call time, so the order the
    // two files load in does not matter.
    const instr = () => window.Instructions || {};

    // What each provider is sent, and what it is not. The settings that suit a model
    // are the provider's business rather than each step's, so they live in one table
    // instead of in the request builders. A profile says, for each shape of answer
    // ('prose' for a passage the writer keeps, 'structured' for an answer the app
    // reads back as JSON or as blocks):
    //   `temperature` the number this provider's answers of this shape want, or
    //                 false for a provider that is sent none at all. A number here
    //                 outranks the step's own recommendation, and a temperature the
    //                 writer set for the feature themselves outranks both;
    //   `thinking`    what the provider's reasoning is set to: 'adaptive' leaves the
    //                 model's own adaptive thinking alone (nothing is sent), 'none'
    //                 turns it off, 'low' keeps it on at a low effort;
    //   `effort`      the effort the whole answer is asked at, for a provider whose
    //                 API takes one.
    // A provider with no entry here is sent what the app sent before this table
    // existed: the step's own temperature, and nothing about its thinking.
    // A step that asks not to think (see the feature's own `think: false` in
    // AI_TASKS, src/modules/ai-settings.js) outranks the profile's thinking: the
    // step has a reason of its own, measured on the request it has to answer in.
    const PROFILES = {
        // The Claude 5 line: an effort level rather than a temperature, and thinking
        // that cannot be turned off at all (`thinking: disabled` is a 400 error),
        // so the reasoning is left adaptive and effort is what steers it. Effort
        // covers the thinking as well as the answer.
        anthropic: {
            prose: { temperature: false, thinking: 'adaptive', effort: 'medium' },
            structured: { temperature: false, thinking: 'adaptive', effort: 'medium' }
        },
        // DeepSeek v4-pro: a prose answer is written with the thinking off and at a
        // hot temperature, and one whose answer is JSON or a fixed shape keeps its
        // thinking on at a low effort, where a temperature is ignored.
        deepseek: {
            prose: { temperature: 1.3, thinking: 'none' },
            structured: { temperature: false, thinking: 'low' }
        },
        // Kimi's K3 line always thinks: it has no way to turn thinking off, and
        // reasoning_effort (low, high, max, defaulting to max) is all that says how
        // hard it works. A passage is asked for at the lowest of the three, since a
        // fiction step has nothing to reason about and the thinking is paid for in
        // the same request as the answer. It takes no temperature.
        kimi: {
            prose: { temperature: false, thinking: 'low' },
            structured: { temperature: false, thinking: 'low' }
        }
    };

    // What each provider's reasoning switch is called, and where its effort level
    // goes, where it has either.
    const REASONING_SWITCH = { deepseek: 'reasoning_effort', kimi: 'reasoning_effort' };
    const EFFORT_FIELD = { anthropic: 'output_config' };

    // A provider whose models always think cannot be asked not to, so the least it
    // offers is what a step that asked for none is given -- and the thinking room
    // comes with it, since a step given only the answer's worth spends the whole of
    // it reasoning and comes back with nothing at all. Kimi's K3 line is the one:
    // thinking is on and reasoning_effort says how hard it works.
    const THINKING_FLOOR = { kimi: 'low' };

    /**
     * What a provider is sent for one request: the profile that applies to the
     * answer's shape, or an empty one for a provider with no entry.
     * @param {string} provider - Provider id, e.g. 'anthropic'
     * @param {string} [answer] - 'prose' or 'structured'
     * @returns {{temperature?: number|false, thinking?: string, effort?: string}}
     */
    function providerProfile(provider, answer = 'prose') {
        const entry = PROFILES[provider];
        if (!entry) return {};
        return entry[answer] || entry.prose || {};
    }

    // The room a step that thinks is given above the answer it asked for. Thinking
    // and the answer share one request's output budget — the Anthropic API counts
    // the thinking inside max_tokens — so a step given only the answer's worth can
    // spend the whole of it reasoning and come back with a stop_reason of
    // max_tokens and nothing written at all. How long a model will think is not
    // something the app can know, so this is a room rather than a promise: one that
    // runs out comes back with the reason on the failure (see noProseReason), and a
    // caller with more room to give the step asks again with it.
    const THINKING_ROOM = 6000;

    // Which models refuse a temperature, learned from the refusal itself. Asking a
    // model that has deprecated the parameter is a 400 rather than a nudge to the
    // provider's own default: Anthropic's Claude 5 line answers "`temperature` is
    // deprecated for this model." The request is asked again without it, and it is
    // left out for the rest of the session, so a provider replacing its models
    // keeps working without a list of model names here to go stale.
    const noTemperature = new Set();
    const temperatureKey = (provider, model) => `${provider}:${model || 'default'}`;
    const missesTemperature = said => /temperature/i.test(said) && /deprecat|not support|unsupported/i.test(said);

    // Which models refuse the effort level, learned the same way and for the same
    // reason: an older model behind the same provider name is a 400 rather than a
    // nudge, and the step still has to run.
    const noEffort = new Set();
    const missesEffort = said => /effort|output_config/i.test(said) &&
        /deprecat|not support|unsupported|unknown|unexpected|invalid|not permitted|extra input|unrecognized/i.test(said);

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

    // The {{ name }} parts a scene generator prompt asks for, so the app can tell
    // which of its own blocks the prompt is carrying itself.
    function namesIn(promptText) {
        const names = new Set();
        const pattern = /\{\{\s*([a-z_]+)\s*\}\}/g;
        let match;
        while ((match = pattern.exec(String(promptText || ''))) !== null) names.add(match[1]);
        return names;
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
            // The scene generator's own line, with the point of view under it: the
            // scene generator prompt itself goes out as the request, so the point of
            // view is the one part of it that changes with the scene.
            systemPrompt = `${defaults.SCENE_SYSTEM}\n\n${povSentence}`;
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
        // written, as far as the scene generator prompt does not carry them itself.
        // The text is built by src/modules/story-bible.js.
        let bibleText = '';
        if (options.bibleText && typeof options.bibleText === 'string' && options.bibleText.trim()) {
            bibleText = `\n\n${options.bibleText.trim()}`;
        }

        // The facts the chapter has already settled: the times, days, counts and
        // distances its prose has given. A scene generator prompt carries the cast
        // and the world itself, but nothing in it says which hour it is or how many
        // accounts there are, and a model that is not told invents a second set
        // beside the first. The text is built by src/modules/settled-facts.js.
        let factsText = '';
        if (options.settledFacts && typeof options.settledFacts === 'string'
            && options.settledFacts.trim()) {
            factsText = `\n\n${options.settledFacts.trim()}`;
        }

        // Strip mention markup while preserving titles in beat instructions
        const cleanedBeat = String(beat || '')
            .replace(/@\[([^\]]+)\]/g, '$1')
            .replace(/#\[([^\]]+)\]/g, '$1')
            .replace(/\s+/g, ' ')
            .trim();

        // The scene generator prompt: the writer's own text when they picked one
        // from the Prompts panel, and the app's own otherwise. It goes out word for
        // word, with the material each {{ name }} asks for dropped into its place,
        // and a part it names is then not sent again as a block of its own.
        const sceneTemplate = ((options.prosePrompt && typeof options.prosePrompt === 'string')
            ? options.prosePrompt.trim() : '') || defaults.SCENE_PROMPT || '';
        const sceneValues = {
            highlighted_text: cleanedBeat,
            preceding_text: String(sceneContext || '').trim(),
            synopsis: storyText.trim(),
            characters: String(options.castText || '').trim(),
            worldbuilding: String(options.worldText || '').trim(),
            // The chapter's own plan, and the half of the story details that says how
            // the prose should read. A prompt asks for them by name when it wants them
            // somewhere of its own rather than in the block the app would send, and
            // what it names is then left out of that block.
            plan: String(options.planText || '').trim(),
            style: String(options.styleText || '').trim()
        };
        const named = namesIn(sceneTemplate);
        const sceneText = sceneTemplate.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (whole, name) =>
            (Object.prototype.hasOwnProperty.call(sceneValues, name) ? sceneValues[name] : whole));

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
        //
        // The order is the caching order: what one scene of a chapter has in common
        // with the next comes first (the story as the app knows it, marked `stable`
        // below), and what changes with the scene comes last. A provider that caches
        // a request prefix can then read the unchanged head of the prompt from its
        // cache on the next scene, which is most of the prompt for the second scene
        // of a chapter onward. See the cache note in streamGenerationAPI.
        const blocks = [{ role: 'system', label: 'System prompt', text: systemPrompt, stable: true }];
        for (const part of [
            { label: 'Story details', text: named.has('synopsis') ? '' : storyText, stable: true },
            { label: 'Story bible', text: bibleText, stable: true },
            { label: 'Compendium references', text: compendiumText, trimmable: true },
            { label: 'Previous scenes', text: sceneSummariesText, trimmable: true },
            { label: 'Current scene', text: named.has('preceding_text') ? '' : contextText },
            { label: 'The chapter so far', text: chapterText, trimmable: true },
            // The facts the chapter has settled come last of the reference
            // material, nearest the request to write, and change with the chapter
            // as it is written (see the settled facts block above). They are small
            // and they are the guard against the chapter contradicting itself, so
            // they are not among the parts a prompt gives up to stay inside its
            // budget: what they cost is not what is making a prompt too big.
            { label: 'Settled facts', text: factsText }
        ]) {
            if (part.text) blocks.push({ role: 'user', ...part });
        }

        // The scene generator prompt, and nothing else: the app writes no line of its
        // own around it, so the request to write is the prompt's own.
        blocks.push({
            role: 'user', label: 'Scene prompt',
            text: `\n\n${sceneText}`
        });

        // The length the scene is asked for, sent by the one caller that divides a
        // chapter's own length between its scenes: the chapter draft (see
        // SCENE_LENGTH_ASK in src/modules/instructions.js). It goes last, after the
        // writer's prompt, since it is about the request rather than part of it, and
        // it is not the kind of part a prompt gives up to stay inside its budget.
        if (options.lengthText) {
            blocks.push({
                role: 'user', label: 'Length for this scene',
                text: `\n\n${options.lengthText}`
            });
        }

        // The budget is only reported, and context only given up, when the module
        // that knows how is loaded. Without it a prompt is built exactly as it was
        // before there was a budget, which is what the module's own tests rely on.
        const budgets = window.ContextBudget || null;
        const wanted = Number(options.budget) > 0 ? Number(options.budget)
            : (budgets ? budgets.DEFAULT_BUDGET : 0);
        const sent = budgets && options.trim ? budgets.fit(blocks, wanted).blocks : blocks;

        const systemParts = sent.filter(block => block.role === 'system' && block.included !== false);
        const systemText = (sent.find(block => block.role === 'system') || {}).text || '';
        const userParts = sent.filter(block => block.role !== 'system' && block.included !== false);
        const userContent = userParts.map(block => block.text).join('');

        // Return object with both messages array (for APIs) and string format (for local)
        const result = {
            messages: [
                { role: 'system', content: systemText },
                { role: 'user', content: userContent }
            ],
            // Every part of the prompt, in order, for the size report and the preview
            blocks: sent,
            // The same parts, message by message, for a provider that takes a message
            // as a list of pieces rather than as one string: the pieces it can read
            // from its own cache on the next call are the ones marked `stable`. The
            // texts are the texts of the messages above, in the order they are sent,
            // so a provider read either way is sent the same request.
            parts: [...systemParts, ...userParts]
                .map(block => ({ role: block.role, label: block.label, text: block.text, stable: !!block.stable })),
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
            thinking: true,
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
        // Whether this step wants the model to reason before it answers. The
        // feature's own setting decides (see AI_TASKS); an absent one thinks as
        // it always did.
        const thinkFirst = resolved.thinking !== false;
        // What shape of answer this step gets back, since that is half of what its
        // provider is sent (see PROFILES above).
        const answerShape = resolved.answer === 'structured' ? 'structured' : 'prose';
        // What this provider does with its thinking for this shape of answer: the
        // profile's own setting, where it has one, else whatever the provider does
        // when nothing is said about it. A step that asked not to think is answered
        // without it whatever the profile says — see the note on PROFILES.
        const profile = aiMode === 'api' && !useProviderDefaults
            ? providerProfile(aiProvider, answerShape) : {};
        // Each feature asks at its own temperature: prose wants room to surprise,
        // a read of the draft wants the same answer twice. See AI_TASKS in
        // src/modules/ai-settings.js. Where the provider's profile wants a
        // temperature of its own for this shape of answer that is the one asked
        // for, and where the writer set one for the feature themselves, theirs is
        // asked for instead.
        const ownTemperature = Number(resolved.temperature) > 0 && resolved.ownTemperature;
        const temperature = !ownTemperature && Number.isFinite(profile.temperature)
            ? Number(profile.temperature)
            : (Number(resolved.temperature) > 0
                ? Number(resolved.temperature)
                : (Number(app?.temperature) || 0.8));
        // A step that asked not to think, for a provider that cannot be asked
        // that: the least thinking it offers, with the room it needs to do it in
        // (see THINKING_FLOOR).
        const asked = thinkFirst ? (profile.thinking || 'default') : 'none';
        const reasoning = asked === 'none' ? (THINKING_FLOOR[aiProvider] || 'none') : asked;
        // A caller that asks for a whole scene needs more room than the app's
        // setting allows for the next couple of paragraphs. This is the room for
        // the answer itself, and a step that thinks is given the thinking room on
        // top of it (see THINKING_ROOM), so the answer still fits when the model
        // reasons first.
        const answerTokens = roomFor || app?.maxTokens || 300;
        const maxTokens = reasoning === 'none' ? answerTokens : answerTokens + THINKING_ROOM;

        // Convert prompt to appropriate format
        let promptStr = prompt;
        let messages = null;
        // A built prompt also knows the parts its messages are made of, which is
        // what a provider that caches a request prefix is sent (see
        // streamGenerationAPI). A prompt handed over as a messages array has none.
        let parts = null;

        if (typeof prompt === 'object' && prompt.messages) {
            // buildPrompt() result with messages and asString()
            messages = prompt.messages;
            parts = Array.isArray(prompt.parts) && prompt.parts.length ? prompt.parts : null;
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
            return await streamGenerationAPI(messages || promptStr, onToken, aiProvider, aiApiKey, aiModel, aiEndpoint, temperature, maxTokens, app, useProviderDefaults, reasoning, signal, answerShape, parts);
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

    /**
     * A built prompt as Anthropic takes it: the system prompt as blocks of its own
     * and everything else as one user message of text blocks, with a cache mark on
     * the last block that is the same from one request to the next.
     *
     * Why this is worth the shape: a chapter is drafted scene by scene, and every
     * scene's request opens with the same head — the system prompt, the story
     * details and the story bible. Anthropic caches a request up to the mark and
     * reads that much of the next request from its cache at a tenth of the price,
     * so scene 2 onward pays for the head once. The mark therefore goes on the last
     * part the app marked `stable` (see buildPrompt), and where a prompt has no
     * such part it goes on the system prompt, the one part a request always shares
     * with the next.
     * @param {Array} parts - From buildPrompt: { role, label, text, stable }
     * @returns {{system: Object[], messages: Object[]}|null} - Null when there are
     *  no parts to send, and the caller builds the request as it always did
     */
    function cacheableRequest(parts) {
        if (!Array.isArray(parts) || !parts.length) return null;
        const system = parts.filter(part => part.role === 'system').map(part => part.text).join('\n\n');
        const user = parts.filter(part => part.role !== 'system');
        if (!user.length) return null;
        let lastStable = -1;
        user.forEach((part, index) => { if (part.stable) lastStable = index; });
        const mark = { type: 'ephemeral' };
        return {
            system: [{ type: 'text', text: system, ...(lastStable === -1 ? { cache_control: mark } : {}) }],
            messages: [{
                role: 'user',
                content: user.map((part, index) => (index === lastStable
                    ? { type: 'text', text: part.text, cache_control: mark }
                    : { type: 'text', text: part.text }))
            }]
        };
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

    async function streamGenerationAPI(prompt, onToken, provider, apiKey, model, customEndpoint, temperature, maxTokens, app, useProviderDefaults, reasoning, signal, answerShape = 'prose', parts = null) {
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
        // What this provider is sent for this shape of answer (see PROFILES above);
        // the writer's own "use model's default settings" sends none of it.
        const profile = useProviderDefaults ? {} : providerProfile(provider, answerShape);
        // A model that reads a temperature uses the step's own; one the profile says
        // takes none, and one that has said it does not take one, are asked without
        // it (see noTemperature above).
        const takesTemperature = !useProviderDefaults && profile.temperature !== false &&
            !noTemperature.has(temperatureKey(provider, model));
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
                if (takesTemperature) body.temperature = temp;
                body.max_tokens = maxTok;
            }
        } else if (provider === 'anthropic') {
            url = 'https://api.anthropic.com/v1/messages';
            headers = {
                'Content-Type': 'application/json',
                'x-api-key': apiKey,
                'anthropic-version': '2023-06-01'
            };
            // The parts the prompt was built from, where the caller has them: this
            // is the provider that can read the head of one request from the cache
            // it wrote on the last, which is what a chapter drafted scene by scene
            // needs. See cacheableRequest.
            const cacheable = cacheableRequest(parts);
            body = {
                model: model || 'claude-sonnet-5-5',
                messages: cacheable ? cacheable.messages
                    : messages.filter(message => message.role !== 'system'),
                system: cacheable ? cacheable.system
                    : messages.filter(message => message.role === 'system')
                        .map(message => message.content).join('\n\n'),
                stream: !userForcedNonStreaming
            };
            // Only include temperature/max_tokens if not using provider defaults
            if (!useProviderDefaults) {
                if (takesTemperature) body.temperature = temp;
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
                if (takesTemperature) body.temperature = temp;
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
                body.generationConfig = { maxOutputTokens: maxTok };
                if (takesTemperature) body.generationConfig.temperature = temp;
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
                if (takesTemperature) body.temperature = temp;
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
                if (takesTemperature) body.temperature = temp;
                body.max_tokens = maxTok;
            }
        } else if (provider === 'kimi') {
            // Kimi (Moonshot AI) uses an OpenAI-compatible API. `max_tokens` is
            // deprecated there in favour of max_completion_tokens, and the thinking
            // is counted in that same room.
            url = 'https://api.moonshot.ai/v1/chat/completions';
            headers = {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${apiKey}`
            };
            body = {
                model: model || 'kimi-k3.1-pro',
                messages: messages,
                stream: !shouldDisableStreaming
            };
            // Only include temperature/max_tokens if not using provider defaults
            if (!useProviderDefaults) {
                if (takesTemperature) body.temperature = temp;
                body.max_completion_tokens = maxTok;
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
                if (takesTemperature) body.temperature = temp;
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
                if (takesTemperature) body.temperature = temp;
                body.max_tokens = maxTok;
            }
        }

        // What the model's thinking is asked to do, where the provider has a switch
        // for it (see PROFILES and REASONING_SWITCH above): 'none' for a step whose
        // answer wants the request to itself, 'low' where the answer does want some
        // reasoning. A provider that thinks whatever it is asked (Anthropic's
        // Claude 5 line: `thinking: disabled` is an error) is sent nothing here,
        // and its effort level below is what steers how hard it works.
        const reasoningSwitch = REASONING_SWITCH[provider];
        if (reasoningSwitch && (reasoning === 'none' || reasoning === 'low') &&
            !noEffort.has(temperatureKey(provider, model))) {
            body[reasoningSwitch] = reasoning;
        }
        // The effort the whole answer is asked at, thinking included, for a provider
        // whose API takes one. A model behind the same provider name that has moved
        // past the parameter is asked again without it (see noEffort above).
        const effortField = EFFORT_FIELD[provider];
        if (profile.effort && effortField && !noEffort.has(temperatureKey(provider, model))) {
            body[effortField] = Object.assign({}, body[effortField], { effort: profile.effort });
        }

        // Hosted deployments route keyed providers through the server so the
        // API keys never reach the browser. The provider list is shared with
        // src/modules/ai-settings.js (see the note at the top of api/ai.js).
        const hostedProviders = (window.AISettings && window.AISettings.HOSTED_PROVIDERS)
            || ['anthropic', 'deepseek', 'kimi'];
        const routed = hosted && hostedProviders.includes(provider);

        const send = async () => {
            if (routed) {
                return await fetch('/api/ai', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ provider, body }),
                    signal
                });
            }
            if (!url) throw new Error('Configure a generation endpoint in AI Settings');
            const endpoint = new URL(url);
            if (!['https:', 'http:'].includes(endpoint.protocol) || endpoint.username || endpoint.password) {
                throw new Error('Use an HTTP or HTTPS endpoint without credentials in the URL');
            }
            return await fetch(url, {
                method: 'POST', headers, body: JSON.stringify(body), signal, redirect: 'error'
            });
        };

        let response = await send();
        // A model that will not take the temperature says so in one refused
        // request. Ask again without it, and remember, so the writer's step runs
        // rather than failing on a parameter the model has moved past.
        if (!response.ok && (body.temperature !== undefined || body.generationConfig?.temperature !== undefined)) {
            if (missesTemperature(await refusalText(response))) {
                noTemperature.add(temperatureKey(provider, model));
                delete body.temperature;
                if (body.generationConfig) delete body.generationConfig.temperature;
                response = await send();
            }
        }

        // Same for the effort level: a model behind the provider name that has
        // moved past it says so rather than nudging the provider to a default, and
        // the writer's step still has to run.
        // The same for the level itself, wherever the provider carries it: a field
        // of the request's own (Anthropic's output_config) or the reasoning switch
        // above (DeepSeek's and Kimi's reasoning_effort).
        const levelField = body.output_config ? 'output_config'
            : (reasoningSwitch && body[reasoningSwitch] !== undefined ? reasoningSwitch : '');
        if (!response.ok && levelField) {
            if (missesEffort(await refusalText(response))) {
                noEffort.add(temperatureKey(provider, model));
                delete body[levelField];
                response = await send();
            }
        }

        // Anthropic and DeepSeek reply in different shapes; a provider added later
        // picks whichever of the two readers matches its responses.
        return readResponse(response, routed ? (provider === 'anthropic' ? 'anthropic' : 'openai') : provider,
            onToken, signal);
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

    // A refused request's own sentence, in whatever shape the body uses. The
    // providers nest it under `error` and Anthropic as far as `error.message`
    // ({"type":"error","error":{"type":"invalid_request_error","message":"..."}}),
    // while the app's proxy puts its sentence at the top level (api/ai.js). Read
    // the words out of the shape that arrived: an object read as a string is the
    // one thing a writer cannot act on.
    function saidSentence(data, depth = 0) {
        if (typeof data === 'string') return data.trim();
        if (!data || typeof data !== 'object' || depth > 2) return '';
        return saidSentence(data.error, depth + 1) || saidSentence(data.message, depth + 1);
    }

    // What a refused request said, before the app adds a word of its own. Read from
    // a clone, so whoever asked can still read the response itself.
    async function refusalText(response) {
        try {
            return saidSentence(await response.clone().json());
        } catch (e) {
            return '';
        }
    }

    // Why a request failed, in words a writer can act on. Whatever the provider or
    // the proxy said is kept and the status only fills in what it did not.
    async function failureMessage(response) {
        const detail = await refusalText(response);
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

    // Why an answer held no prose, in one word, for a caller that can act on some of
    // the reasons and not others: 'refusal' (the model answered the request by
    // refusing it), 'thinking' (a model that reasons in its own text was still
    // reasoning when it stopped), 'room' (it ran into the length it was given before
    // any prose came out) and 'silent' (nothing came back at all). The two that ran
    // out of room are the app's own to answer for, since it is the app that decides
    // how much room an answer is given (see THINKING_ROOM), so it can say yes to a
    // step that asks again with a bigger one.
    function noProseReason(thinking, finishReason) {
        // A refusal is the model's own answer to the request rather than a length it
        // ran into: Anthropic reports stop_reason "refusal" with no content at all,
        // and then it is the request, or the model, that has to change.
        if (finishReason === 'refusal') return 'refusal';
        if (thinking) return 'thinking';
        if (finishReason === 'max_tokens' || finishReason === 'length') return 'room';
        return 'silent';
    }

    // The same reason in words the writer can act on: a model that reasoned and was
    // still reasoning when it stopped, one that ran into the length it was given
    // before any prose came out, and one that said nothing at all are three different
    // problems, and the first two want more Max Length, or a model that answers
    // rather than reasons.
    function noProseMessage(provider, reason, finishReason) {
        if (reason === 'refusal') {
            return 'The model returned no prose: it refused this request rather than writing it. ' +
                `(${provider} stopped with "refusal" and sent no text, so it is the prompt or the model ` +
                'that has to change.)';
        }
        const why = reason === 'thinking'
            ? 'the answer was thinking alone, and it was still thinking when it stopped'
            : reason === 'room'
                ? 'the answer ran into the length it was given before any prose came out'
                : 'the model sent nothing back';
        return 'The model returned no prose. Check the model or increase Max Length. ' +
            `(${provider}: ${why}${finishReason ? `, and stopped with "${finishReason}"` : ''}.)`;
    }

    async function readResponse(response, provider, onToken, signal) {
        if (!response.ok) throw new Error(await failureMessage(response));
        let hasProse = false;
        let finishReason = null;
        let thought = false;
        let remainder = '';
        // Whether the answer was told where it ends: the providers' own end marker
        // ("[DONE]", Anthropic's "message_stop"), or a whole body rather than a
        // stream. An answer that stops without one was cut off rather than finished.
        let ended = false;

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
            // One body, not a stream: whatever it holds is the whole answer.
            ended = true;
        } else {
            for await (const event of streamEvents(response.body)) {
                if (event === '[DONE]') {
                    ended = true;
                    break;
                }
                if (consume(JSON.parse(event))) {
                    ended = true;
                    break;
                }
            }
        }

        if (!thought) emit(remainder);
        signal?.throwIfAborted();
        if (!hasProse) {
            const reason = noProseReason(thought, finishReason);
            const failure = new Error(noProseMessage(provider, reason, finishReason));
            // Why it went wrong rides with the failure as well as in its sentence,
            // since two of the reasons are the room the answer was given, which is the
            // app's to give more of: a caller with more room to hand the step asks
            // again rather than failing on the writer (see the room ladder in
            // src/modules/chapter-draft.js).
            failure.reason = reason;
            throw failure;
        }
        // An answer that arrived and then stopped without the provider saying why
        // stopped before it was finished: the stream was cut (a hosted proxy on its
        // own clock, a dropped connection) rather than the model ending its turn. A
        // stop_reason of max_tokens is the model running out of the room it was
        // given, which is the writer's to raise and so is reported the same way.
        const ranOut = finishReason === 'max_tokens' || finishReason === 'length';
        // A local server says nothing about why it stopped, so only a provider that
        // answers with a finish reason is read here.
        const speaks = provider !== 'local';
        const stopped = speaks && (ranOut || !(ended || finishReason));
        // Why an answer stopped before its own end, since the two are the writer's
        // to tell apart: 'room' is the room this answer was given, which a longer
        // Max Length or more room per scene can raise, and 'stream' is the stream
        // being cut off, which is nobody's setting. Empty when the answer finished.
        return { finishReason, truncated: !!stopped, stoppedBecause: stopped ? (ranOut ? 'room' : 'stream') : '' };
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

    /**
     * The prompt for one beat, with everything the app knows that belongs in it:
     * the prose prompt, the story details, the compendium entries and the scenes
     * the beat points at.
     * @param {Object} app - Alpine app instance
     * @param {string} beat - What happens next
     * @param {string} content - The prose already written for this scene
     * @param {boolean} [preview] - Build the prompt as the preview panel shows it
     * @param {Object} [extra] - chapterSoFar (the chapter's prose before this
     *  scene), task (the feature whose model the prompt budget follows), sceneWords
     *  with chapterWords (the length the scene is asked for, for a caller that
     *  divides a chapter's length between its scenes), and
     *  chapter with chapterFields (the chapter's own plan from the outline, which
     *  rides with a prompt that does not carry the story's cast and world itself)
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
        // the outline gave the chapter being written. A scene generator prompt that
        // asks for the cast or the world by {{ }} carries it itself, so the block
        // holds only what the prompt did not take, and nothing at all when it took
        // both. See src/modules/story-bible.js.
        const scenePromptText = ((prose && typeof prose.text === 'string') ? prose.text.trim() : '')
            || (window.Instructions || {}).SCENE_PROMPT || '';
        const taken = [...namesIn(scenePromptText)];
        const bible = (window.StoryBible && typeof window.StoryBible.bibleParts === 'function')
            ? await window.StoryBible.bibleParts(app, {
                chapter: extra.chapter || null, fields: extra.chapterFields || null
            })
            : null;
        const bibleText = bible && window.StoryBible.bibleText
            ? window.StoryBible.bibleText(bible, taken)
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
        // The story details as the prompt carries them: the whole block, less the
        // style when the prompt asks for the style by name and carries it itself.
        const details = window.StoryDetails || null;
        const storyValues = details ? details.values(app) : {};
        const styleSkip = details && taken.includes('style') ? details.STYLE_FIELDS : [];
        // The length this scene is asked for, for the caller that divides the length
        // the chapter's own outline asks for between the chapter's scenes. The
        // wording is the app's, in src/modules/instructions.js, and the app writes no
        // such line for the callers that are not a chapter draft.
        const sceneWords = Number(extra.sceneWords) > 0 ? Math.round(Number(extra.sceneWords)) : 0;
        const lengthAsk = instr().SCENE_LENGTH_ASK;
        const lengthText = sceneWords && typeof lengthAsk === 'function'
            ? String(lengthAsk(sceneWords, Number(extra.chapterWords) || 0) || '')
            : '';
        const prompt = buildPrompt(beat, content, {
            povCharacter: app.povCharacter, pov: app.pov, tense: app.tense,
            prosePrompt: prose?.text, systemPrompt: prose?.systemText, preview,
            storyText: details ? details.contextText(storyValues, styleSkip) : '',
            styleText: details ? details.styleText(storyValues) : '',
            // The bible the passage has to keep to: the cast, the world, and this
            // chapter's own plan. Every part is also passed on its own, for a scene
            // generator prompt that asks for it by name, and a part the prompt names
            // is left out of the block.
            bibleText,
            planText: bible ? bible.plan : '',
            castText: bible ? bible.cast : '',
            worldText: bible ? bible.world : '',
            chapterSoFar: extra.chapterSoFar || '',
            // The length this scene is asked for: a chapter draft's scene is a share
            // of the chapter's own length, and the app says so rather than leaving the
            // model to write a scene of whatever length it likes.
            lengthText,
            // The facts the chapter has already settled, which this scene has to
            // keep to rather than inventing a second set beside them. Built by
            // src/modules/settled-facts.js.
            settledFacts: extra.settledFacts || '',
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

    // Leaving a scene puts the editor's own tools away with it: a rewrite modal
    // and a prompt preview both belong to prose that is no longer on screen. The
    // chapter draft runs on across scenes by design, so it is not touched here;
    // its own Stop button cancels it.
    function leaveScene(app) {
        if (app.showRewriteModal && window.Editor) window.Editor.discardRewrite(app);
        app.showPromptPreview = false;
        app.promptPreview = null;
        app.promptPreviewCopied = false;
    }

    window.Generation = {
        buildPrompt, buildBeatPrompt, streamGeneration, loadPromptHistory, leaveScene,
        povMechanism, buildSummaryPrompt,
        // The app's own summary instruction, read from src/modules/instructions.js
        // when it is asked for rather than copied at load time.
        get SUMMARY_INSTRUCTION() { return summaryInstruction(false); },
        get CHAPTER_SUMMARY_INSTRUCTION() { return summaryInstruction(true); }
    };
})();
