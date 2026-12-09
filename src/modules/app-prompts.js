// The app's own prompts, listed so the writer can read them.
//
// Every step the app runs has wording of its own for when the writer has saved no
// prompt of their own: the prose prompt, the summary instructions, the rules the
// scene planner answers by, the reading of what a chapter has settled, the
// workshop's desk manner, the read of a draft, the story bible's formats and the
// rewrite styles. The wording lives in src/modules/instructions.js and is read
// from there when a step runs; this module only names it, says which step it
// belongs to, and hands a copy of it over.
//
// Two kinds of entry, which is what the writer does with one:
//
//   - a step whose wording a saved prompt can replace carries a category from the
//     Prompts panel (prose, summary, workshop, rewrite), and Copy into my prompts
//     puts that wording in the writer's own prompts, where it is theirs to change
//     and is then what the step sends;
//   - a step the app keeps for itself (planning a chapter's scenes, reading a
//     draft, the story bible, naming a conversation) carries none, because nothing
//     the writer saves stands in for it. Its wording is here to be read and copied
//     to the clipboard, which is where a writer takes it when they want to write
//     their own prompt in that shape.
(function () {
    const text = value => String(value === undefined || value === null ? '' : value).trim();

    // The instruction half of the app's own prose prompt: the role, and the point
    // of view written as the placeholders a writer's own system message is given,
    // so a copy of it still follows the scene.
    function proseSystem() {
        const instr = window.Instructions || {};
        return [text(instr.SCENE_SYSTEM), 'Point of view: {povName}, {tense}, {pov}.'].filter(Boolean).join('\n\n');
    }

    // The rule each point of view means, written the way the app writes it: it is
    // composed with the scene's own character when a prompt is built, so this is
    // the one entry with no single copy of itself. See povMechanism in
    // src/generation.js.
    function povRules() {
        const mechanisms = (window.Instructions || {}).POV_MECHANISMS || {};
        const who = 'the protagonist';
        const rule = name => (typeof mechanisms[name] === 'function' ? mechanisms[name](who) : '');
        return [
            'A point of view is sent under the system prompt, as the rule it means rather than',
            'as the name the menu shows, with the scene\'s own point-of-view character in it:',
            '',
            `First person — ${rule('first')}`,
            `Second person — ${rule('second')}`,
            `Omniscient — ${rule('omniscient')}`,
            `Limited (third person, the app's own default) — ${rule('limited')}`
        ].join('\n');
    }

    // The one line the app writes under a prompt of the writer's own, and only for
    // a chapter draft: the length a scene of a chapter is asked for. It is composed
    // when a draft runs, from the share of the chapter's own length and the length
    // itself, so what is listed here is that line at two chapter lengths. See
    // SCENE_LENGTH_ASK in src/modules/instructions.js.
    function draftLength() {
        const ask = (window.Instructions || {}).SCENE_LENGTH_ASK;
        if (typeof ask !== 'function') return '';
        return [
            'A chapter planned at 3,500 words over seven scenes, one scene of it:',
            '',
            text(ask(500, 3500)),
            '',
            'A chapter whose outline names no length, so the app divides out its own size for a scene:',
            '',
            text(ask(500, 0))
        ].join('\n');
    }

    // The rewrite modal's named styles, as the instructions they send.
    function rewriteStyles() {
        const presets = (window.Instructions || {}).REWRITE_PRESETS || [];
        return presets.map(preset => `${preset.label} — ${preset.instruction}`).join('\n\n');
    }

    /**
     * Every prompt the app keeps for itself, in the order the steps run.
     * @returns {Object[]} - { id, name, category, use, system, systemLabel, text,
     *  partLabel }, where category is empty for a step no saved prompt can replace
     */
    function list() {
        const instr = window.Instructions || {};
        return [
            {
                id: 'prose',
                name: 'The app\'s prose prompt',
                category: 'prose',
                use: 'The prompt a scene\'s prose is written from, sent word for word, with the material each {{ name }} asks for dropped into its place (the beat, the prose before it, the synopsis, the cast, the world, the plan and the style). A prompt of your own in the prose category stands in for it.',
                system: proseSystem(),
                systemLabel: 'System message',
                text: text(instr.SCENE_PROMPT),
                partLabel: 'Prose prompt'
            },
            {
                id: 'draft-length',
                name: 'The length a chapter draft asks a scene for',
                category: '',
                use: 'The one line the app writes under a prompt of your own, and only for a chapter draft: a scene is a share of the length the chapter\'s own outline asks for. The app keeps this step, since that share is worked out from the chapter\'s length and the number of its scenes rather than being anything the writer wrote.',
                text: draftLength(),
                partLabel: 'The line the app writes, at two chapter lengths'
            },
            {
                id: 'summary',
                name: 'The app\'s scene summary',
                category: 'summary',
                use: 'How a scene is summarized: what the summary says, and what it leaves out. A prompt in the summary category stands in for it, and is used by the scene panel and by the chapter summary alike.',
                system: text(instr.SUMMARY),
                systemLabel: 'Instruction',
                text: text(instr.SUMMARY_ASK),
                partLabel: 'Asked under it'
            },
            {
                id: 'chapter-summary',
                name: 'The app\'s chapter summary',
                category: 'summary',
                use: 'How a chapter is summarized from the summaries of its scenes.',
                system: text(instr.CHAPTER_SUMMARY),
                systemLabel: 'Instruction',
                text: text(instr.CHAPTER_SUMMARY_ASK),
                partLabel: 'Asked under it'
            },
            {
                id: 'scenes',
                name: 'The app\'s scene planner',
                category: '',
                use: 'Generate scenes, which breaks a chapter into the scenes it is written as. The app keeps this step: its answer is a shape the app reads back, so no prompt of your own can stand in for it.',
                system: text(instr.SCENES_SYSTEM),
                systemLabel: 'System message',
                text: [
                    text(instr.SCENES_RULES && instr.SCENES_RULES.join('\n\n')),
                    text(instr.SCENES_SHAPE)
                ].filter(Boolean).join('\n\n'),
                partLabel: 'The rules it answers by, and the shape of its answer'
            },
            {
                id: 'settled-facts',
                name: 'The app\'s reading of what a scene settled',
                category: '',
                use: 'How the facts a chapter has already settled are read out of each scene as the ' +
                    'chapter is drafted: one line per time, day, count or distance the prose gives, ' +
                    'which the scenes written after it are then sent, so the chapter keeps one set of ' +
                    'numbers rather than inventing a new one every scene. The app keeps this step, ' +
                    'since what it answers is a list the app reads back rather than prose, and it ' +
                    'goes out with the provider and model set for Summaries.',
                system: text(instr.FACTS_SYSTEM),
                systemLabel: 'Instruction',
                text: text(instr.FACTS_ASK),
                partLabel: 'Asked under it'
            },
            {
                id: 'workshop',
                name: 'The app\'s workshop',
                category: 'workshop',
                use: 'The story consultant the Workshop chat answers as: its manner, and what it works from.',
                system: text(instr.WORKSHOP_SYSTEM),
                systemLabel: 'System message',
                text: text(instr.WORKSHOP_CONTEXT_NOTE),
                partLabel: 'How the story material a message carries is labelled'
            },
            {
                id: 'chat-name',
                name: 'The app\'s conversation names',
                category: '',
                use: 'Naming a workshop conversation from its first message. The app keeps this step: it is one line of housekeeping rather than writing.',
                system: text(instr.CHAT_NAME_SYSTEM),
                systemLabel: 'System message'
            },
            {
                id: 'feedback',
                name: 'The app\'s read of a draft',
                category: '',
                use: 'The fiction editor that reads a scene or a chapter and answers with notes against your checklist. The app keeps this step, since the notes are read back against the prose they quote.',
                system: text(instr.FEEDBACK_SYSTEM),
                systemLabel: 'System message'
            },
            {
                id: 'story-bible',
                name: 'The app\'s story bible',
                category: '',
                use: 'Building the synopsis, the cast, the world and the outline from your own notes. The app keeps this step: what it answers is the shape the bible is stored in.',
                system: text(instr.STORY_BIBLE_SYSTEM),
                systemLabel: 'System message',
                text: text(instr.STORY_BIBLE_KEEP),
                partLabel: 'Asked of every block-writing step'
            },
            {
                id: 'rewrite',
                name: 'The app\'s rewrite instruction',
                category: 'rewrite',
                use: 'The instruction a rewrite is given when you have not chosen a style or written one of your own.',
                text: text(instr.REWRITE_DEFAULT),
                partLabel: 'Instruction'
            },
            {
                id: 'rewrite-styles',
                name: 'The app\'s rewrite styles',
                category: 'rewrite',
                use: 'The named styles the rewrite modal offers, each one the instruction it sends. They are the app\'s own: copy one here to have it as a rewrite prompt you can edit.',
                text: rewriteStyles(),
                partLabel: 'Styles'
            },
            {
                id: 'pov',
                name: 'How a point of view is written',
                category: '',
                use: 'The rule each point of view means, sent under a prompt of your own as it is under the app\'s. The app composes it with the scene\'s own character, so there is no one copy of it.',
                text: povRules(),
                partLabel: 'The rules'
            }
        ];
    }

    // One entry as one piece of text: what Copy puts on the clipboard.
    function textOf(entry) {
        if (!entry) return '';
        const parts = [];
        if (entry.system) parts.push(`${entry.systemLabel || 'Instruction'}:\n${entry.system}`);
        if (entry.text) parts.push(`${entry.partLabel || 'Prompt'}:\n${entry.text}`);
        return parts.join('\n\n');
    }

    /**
     * One entry's wording onto the clipboard, which is how a writer takes it when
     * they are writing a prompt of their own in that shape.
     * @param {string} value - The text to copy
     * @returns {Promise<boolean>} - Whether the clipboard took it
     */
    async function copy(value) {
        const say = String(value || '');
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
            try {
                await navigator.clipboard.writeText(say);
                return true;
            } catch (error) {
                // The page may not be focused, or the browser may want a permission
                // the writer has not given: the box below is tried instead.
            }
        }
        try {
            const box = document.createElement('textarea');
            box.value = say;
            box.setAttribute('readonly', 'readonly');
            box.style.position = 'fixed';
            box.style.top = '-1000px';
            document.body.appendChild(box);
            box.select();
            const done = document.execCommand('copy');
            box.remove();
            return !!done;
        } catch (error) {
            return false;
        }
    }

    /**
     * A copy of one of the app's own prompts among the writer's own, where it is
     * theirs to edit: the step sends it from then on. Only an entry whose step a
     * saved prompt can stand in for has a category, and only those can be copied.
     * @param {Object} app - Alpine app instance
     * @param {Object} entry - One entry from list()
     * @returns {Promise<boolean>} - Whether the copy was made
     */
    async function into(app, entry) {
        if (!app || !app.currentProject || !entry || !entry.category) return false;
        if (!window.Prompts || typeof window.Prompts.loadPrompts !== 'function') return false;
        const now = new Date();
        const prompt = {
            // A prompt made twice makes two prompts, the way the New Prompt button does.
            id: Date.now().toString() + '-' + Math.random().toString(36).slice(2, 7),
            projectId: app.currentProject.id,
            category: entry.category,
            title: entry.name,
            content: entry.text || '',
            systemContent: entry.system || '',
            created: now,
            modified: now
        };
        try {
            await db.prompts.add(prompt);
        } catch (error) {
            console.error('Failed to copy the app\'s own prompt:', error);
            return false;
        }
        // Loaded and opened the way the Prompts panel makes a new prompt, so the
        // copy appears in the writer's own list and is ready to edit.
        if (typeof app.loadPrompts === 'function') await app.loadPrompts();
        else await window.Prompts.loadPrompts(app);
        window.Prompts.openPrompt(app, prompt.id);
        return true;
    }

    window.AppPrompts = { list, textOf, copy, into };
})();
