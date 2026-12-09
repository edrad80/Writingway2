// Feedback on a draft: what an editor would point at in the scene on screen, or in
// the whole chapter, against the checklist the writer chooses.
//
// The notes are asked for in a plain three-line block per note -- the aspect, the
// words from the draft the note is about, and the comment -- so the panel can show
// each note as it arrives, quoting the writer's own prose back at them. A block
// that holds neither a quote nor a comment is dropped: there is nothing in it to
// read.
(function () {
    const text = value => String(value === undefined || value === null ? '' : value).trim();
    const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
    const number = value => Number(value || 0).toLocaleString('en-US');

    // How much prose one run reads. A scene is read whole; a chapter is read until
    // this many characters, and the panel says so when it comes to that.
    const CHAR_LIMIT = 30000;

    // The most notes asked for, and the most the panel will show.
    const NOTE_LIMIT = 12;

    // The three lines of a note, as the model is asked to write them.
    const FIELDS = ['ASPECT', 'QUOTE', 'NOTE'];

    // What the writer can have looked for, in the order the panel lists them. Each
    // one is a thing to point at in the draft rather than a quality to judge, and
    // the last two are read the way a reader reads rather than the way an editor
    // checks.
    const ASPECTS = [
        {
            id: 'pacing',
            label: 'Pacing',
            ask: 'where the draft hurries past something that matters, or lingers where nothing happens'
        },
        {
            id: 'pov',
            label: 'Point of view',
            ask: 'where the point of view slips, or the narration knows something the viewpoint character cannot'
        },
        {
            id: 'continuity',
            label: 'Continuity',
            ask: 'where a fact, a name, an object, a place or a time contradicts something else here or in the story notes'
        },
        {
            id: 'voice',
            label: 'Voice and tense',
            ask: 'where the tense changes, or the narration stops sounding like the same voice'
        },
        {
            id: 'dialogue',
            label: 'Dialogue',
            ask: 'where a line of speech does not sound like the person saying it, or says what the scene already shows'
        },
        {
            id: 'clarity',
            label: 'Clarity',
            ask: 'where a sentence is hard to follow, or a pronoun could point at two people'
        },
        {
            id: 'opening',
            label: 'Opening',
            ask: 'whether the first sentences give the reader a question to hold, or only set the scene'
        },
        {
            id: 'tension',
            label: 'Tension',
            ask: 'where the scene is comfortable, and what it would cost the character to make it not so'
        }
    ];

    // Sets of aspects the writer can take in one click: the passes an editor runs
    // over a draft, and the two lenses a reader reads it through.
    const PASSES = [
        { id: 'all', label: 'Everything', hint: 'Every aspect above' },
        { id: 'line', label: 'Line pass', hint: 'Pacing, clarity and voice', aspects: ['pacing', 'clarity', 'voice'] },
        { id: 'dialogue', label: 'Dialogue pass', hint: 'How the speech sounds, and the voice around it', aspects: ['dialogue', 'voice'] },
        { id: 'copy', label: 'Copy pass', hint: 'What contradicts the story, and what is hard to follow', aspects: ['continuity', 'clarity'] },
        { id: 'reader', label: 'Reader lens', hint: 'How it reads to someone with no notes: the opening, and the tension', aspects: ['opening', 'tension'] }
    ];

    // The standing rule for a read: the format is the format. Kept with the rest of
    // the app's wording in src/modules/instructions.js.
    const SYSTEM = () => (window.Instructions || {}).FEEDBACK_SYSTEM || '';

    // A line of the answer: "- **QUOTE:** ..." and its like.
    const FIELD = /^\s*(?:[-*>#\s]*)\**\s*(ASPECT|QUOTE|NOTE)\s*\**\s*[:\-\u2013]\s*(.*)$/i;

    // The generation in flight, so Cancel can stop it. Keyed like the generation
    // module, so a second instance of the app does not cancel the first.
    const active = new WeakMap();

    const words = source => {
        const value = text(source);
        return value ? value.split(/\s+/).length : 0;
    };

    const aspect = id => ASPECTS.find(item => item.id === id) || null;

    const allAspects = () => ASPECTS.map(item => item.id);

    const pass = id => PASSES.find(item => item.id === id) || null;

    // What a pass selects: everything, or the aspects it names.
    const passAspects = id => {
        const entry = pass(id);
        return entry ? (entry.aspects ? entry.aspects.slice() : allAspects()) : [];
    };

    // Whether the writer is currently looking for exactly what a pass names.
    const passOn = (id, aspects) => {
        const wanted = passAspects(id);
        const picked = (Array.isArray(aspects) ? aspects : []).slice().sort();
        return wanted.length === picked.length && wanted.slice().sort().every((item, i) => item === picked[i]);
    };

    // What the writer chose, or everything when they have not chosen yet.
    function chosen(app, aspects) {
        const picked = Array.isArray(aspects) ? aspects : app.feedbackAspects;
        const ids = Array.isArray(picked) ? picked : [];
        return ids.map(aspect).filter(Boolean);
    }

    /**
     * The messages for one read.
     * @param {Object} inputs - { aspectIds, context, draft, triedFor }
     * @returns {Object[]} - Messages for the AI call
     */
    function buildPrompt({ aspectIds, context, draft, triedFor }) {
        const picked = chosen({}, aspectIds);
        const first = picked.length ? picked[0].label : ASPECTS[0].label;
        const instructions = [
            'Read the draft below as an editor, looking for these things and nothing else:',
            '',
            ...picked.map(item => `- ${item.label}: ${item.ask}.`),
            '',
            'Answer with one block of three lines per note, in exactly this form, and nothing else:',
            '',
            `ASPECT: ${first}`,
            'QUOTE: the words from the draft the note is about, copied word for word',
            'NOTE: what the quote does, and what to do about it, in one or two sentences',
            '',
            'Rules:',
            `- One block per note, and no more than ${NOTE_LIMIT} notes.`,
            `- ASPECT names one of the things listed above, using the name it is listed under${
                picked.length > 1 ? '' : ` (${first})`}.`,
            '- QUOTE is copied word for word from the draft. Never tidy it up, never join two places ' +
                'together, and never write a quote that is not in the draft.',
            '- NOTE says what the quote does and what to do about it. Never rewrite the draft.',
            '- Only raise what you can point at in the draft. Leave out what reads fine: not filling ' +
                'the quota is better than inventing a note.',
            ...(triedFor
                ? ['- The writer says what they were trying for. Judge the draft against that: do not ' +
                    'raise what the note makes deliberate, and do say where the draft does not get there.']
                : []),
            '- Write no text before the first block, between blocks, or after the last one.'
        ].join('\n');

        const user = [
            instructions,
            ...(context || []).filter(Boolean),
            `DRAFT:\n${draft}`
        ].join('\n\n');

        return [
            { role: 'system', content: SYSTEM() },
            { role: 'user', content: user }
        ];
    }

    // Clean up a field: the model's own emphasis and the quotation marks around a
    // quote are not part of what it found.
    function tidy(value) {
        return text(value)
            .replace(/\*\*/g, '')
            .replace(/[`"'“”‘’]+/g, '')
            .replace(/\s+/g, ' ')
            .trim();
    }

    function labelOf(name) {
        const value = text(name).toLowerCase();
        const known = ASPECTS.find(item => item.label.toLowerCase() === value || item.id === value);
        return known ? { id: known.id, label: known.label } : { id: value, label: text(name) || 'Note' };
    }

    /**
     * The notes in an answer, as far as it has been written. A partial answer gives
     * the notes that are already complete, so the panel can show them while the rest
     * is still arriving.
     * @param {string} source - The answer, whole or so far
     * @returns {Object[]} - { aspect, label, quote, note }
     */
    function readNotes(source) {
        const found = [];
        let current = null;
        let last = '';
        for (const raw of String(source || '').replace(/\r\n?/g, '\n').split('\n')) {
            const field = raw.match(FIELD);
            if (field) {
                const name = field[1].toUpperCase();
                const value = field[2].trim();
                if (name === 'ASPECT') {
                    current = { aspect: value, quote: '', note: '' };
                    found.push(current);
                    last = 'aspect';
                } else {
                    if (!current) {
                        current = { aspect: '', quote: '', note: '' };
                        found.push(current);
                    }
                    if (name === 'QUOTE') {
                        current.quote = value;
                        last = 'quote';
                    } else {
                        current.note = value;
                        last = 'note';
                    }
                }
                continue;
            }
            // A line with no field of its own continues the one above it: a long
            // quote or note is often wrapped.
            const line = raw.trim();
            if (!current || !line) continue;
            if (last === 'quote') current.quote = `${current.quote} ${line}`.trim();
            else if (last === 'note') current.note = `${current.note} ${line}`.trim();
        }

        return found
            .map(note => {
                const known = labelOf(note.aspect);
                return { aspect: known.id, label: known.label, quote: tidy(note.quote), note: tidy(note.note) };
            })
            .filter(note => !!(note.quote || note.note))
            .slice(0, NOTE_LIMIT);
    }

    // What a run reads, cut to the limit.
    const cut = source => (source.length <= CHAR_LIMIT ? source : source.slice(0, CHAR_LIMIT));

    // The prose of a scene: what the editor holds for the open scene, the row in
    // the database for every other one.
    async function proseOf(app, scene) {
        const open = app.currentScene && app.currentScene.id === scene.id;
        const content = open ? { text: app.currentScene.content || '' } : await db.content.get(scene.id);
        return String((content && content.text) || '');
    }

    const EMPTY = { label: '', text: '', context: [], characters: 0, words: 0, truncated: false, scenes: 0 };

    // The story notes a continuity note may have to lean on.
    function storyLine(app) {
        if (!window.StoryDetails) return '';
        const values = window.StoryDetails.values(app) || {};
        const synopsis = text(values.synopsis);
        return synopsis ? `STORY SYNOPSIS: ${synopsis.length > 600 ? synopsis.slice(0, 600) + '…' : synopsis}` : '';
    }

    // The story bible: the cast, the world and the plan of the chapter the draft
    // belongs to. A note about continuity or point of view has to be about this
    // story's people and places rather than what the draft alone implies. The
    // block is built by src/modules/story-bible.js.
    async function bibleText(app) {
        if (!window.StoryBible || typeof window.StoryBible.promptText !== 'function') return '';
        try {
            return await window.StoryBible.promptText(app);
        } catch (error) {
            return '';
        }
    }

    // The facts the chapter has settled: the times, days, counts and distances its
    // prose has already given. A read of one scene cannot know what the chapter
    // settled three scenes ago, and an invented number is what a continuity note is
    // most often about, so the chapter's own facts are read with the draft. See
    // src/modules/settled-facts.js.
    function factsText(app, chapter) {
        if (!window.SettledFacts || typeof window.SettledFacts.factsOf !== 'function') return '';
        try {
            return window.SettledFacts.factsOf(app, chapter);
        } catch (error) {
            return '';
        }
    }

    // What the writer said they were going for, if they said. With it, a note can
    // tell a thing done on purpose from a thing gone wrong; without it, a reader has
    // no way to know which this is.
    const WRITER_NOTE_LIMIT = 600;
    function writerNote(app) {
        const value = text(app && app.feedbackNote);
        if (!value) return '';
        const kept = value.length > WRITER_NOTE_LIMIT ? `${value.slice(0, WRITER_NOTE_LIMIT)}…` : value;
        return `WHAT THE WRITER WAS TRYING FOR (their own words, not part of the draft): ${kept}`;
    }

    /**
     * The prose one run would read, and what to say about it.
     * @param {Object} app - Alpine app instance
     * @param {string} scope - 'scene' or 'chapter'
     * @returns {Promise<Object>} - { label, text, context, characters, words, truncated, scenes }
     */
    async function readDraft(app, scope) {
        const scene = app.currentScene;
        if (!scene || !app.currentProject) return { ...EMPTY };

        if (scope === 'chapter' && scene.chapterId) {
            const chapter = (app.chapters || []).find(item => item.id === scene.chapterId) || null;
            const rows = await db.scenes.where('projectId').equals(app.currentProject.id).toArray();
            const mine = rows.filter(row => row.chapterId === scene.chapterId)
                .sort((one, other) => (one.order || 0) - (other.order || 0));
            const parts = [];
            for (const row of mine) {
                const prose = text(await proseOf(app, row));
                if (prose) parts.push(prose);
            }
            const whole = parts.join('\n\n');
            const context = [
                `CHAPTER: ${text(chapter && chapter.title) || 'untitled'}`,
                mine.length ? `SCENES IN ORDER:\n${mine.map(row => `- ${text(row.title) || 'untitled'}`).join('\n')}` : '',
                storyLine(app),
                await bibleText(app),
                factsText(app, chapter),
                writerNote(app)
            ].filter(Boolean);
            return {
                label: `"${text(chapter && chapter.title) || 'this chapter'}"`,
                text: cut(whole), context, characters: whole.length, words: words(whole),
                truncated: whole.length > CHAR_LIMIT, scenes: parts.length
            };
        }

        const whole = text(await proseOf(app, scene));
        const pov = [text(scene.povCharacter), text(scene.tense) ? `${text(scene.tense)} tense` : '']
            .filter(Boolean).join(', ');
        const context = [
            `SCENE: ${text(scene.title) || 'untitled'}`,
            pov ? `POINT OF VIEW: ${pov}` : '',
            text(scene.summary) ? `SCENE SUMMARY: ${text(scene.summary)}` : '',
            storyLine(app),
            await bibleText(app),
            factsText(app),
            writerNote(app)
        ].filter(Boolean);
        return {
            label: `"${text(scene.title) || 'this scene'}"`,
            text: cut(whole), context, characters: whole.length, words: words(whole),
            truncated: whole.length > CHAR_LIMIT, scenes: whole ? 1 : 0
        };
    }

    /**
     * What the panel says about the draft a run would read.
     * @param {Object} read - One of readDraft's answers
     * @returns {string}
     */
    function previewText(read) {
        if (!read || !read.characters) return 'There is no prose here to read yet.';
        const where = read.label ? ` in ${read.label}` : '';
        return read.truncated
            ? `Reading the first ${number(CHAR_LIMIT)} characters of ${number(read.characters)}${where}`
            : `Reading ${number(read.words)} ${read.words === 1 ? 'word' : 'words'}${where}`;
    }

    /**
     * The notes as one piece of text, for Copy.
     * @param {Object[]} notes
     * @param {{ label?: string, truncated?: boolean, characters?: number }} [options]
     * @returns {string}
     */
    function notesText(notes, options = {}) {
        const rows = notes || [];
        const head = `Draft feedback on ${options.label || 'the draft'} — ${count(rows.length, 'note', 'notes')}`;
        if (!rows.length) return `${head}\n\nNo notes.`;
        const blocks = rows.map(note => [
            note.label || 'Note',
            note.quote ? `  "${note.quote}"` : '',
            note.note ? `  ${note.note}` : ''
        ].filter(Boolean).join('\n'));
        const tail = options.truncated && options.characters
            ? `\n\nOnly the first ${number(CHAR_LIMIT)} characters of ${number(options.characters)} were read.`
            : '';
        return [head, ...blocks].join('\n\n') + tail;
    }

    // ------------------------------------------------------------------- run

    // The line under the panel's buttons, cleared after a while when the news is
    // good and left in place when it is not.
    let statusTimer = null;

    function setStatus(app, message, tone = '', clearAfter = 0) {
        app.feedbackStatus = message;
        app.feedbackTone = tone;
        clearTimeout(statusTimer);
        statusTimer = null;
        if (clearAfter) {
            statusTimer = setTimeout(() => { app.feedbackStatus = ''; }, clearAfter);
        }
    }

    /**
     * Read the draft and stream the notes back.
     * @param {Object} app - Alpine app instance
     * @param {{ scope?: string, aspects?: string[] }} [options]
     * @returns {Promise<string>} - What happened, for tests
     */
    async function run(app, options = {}) {
        if (!app || app.feedbackBusy || !app.currentProject) return '';
        if (!window.Generation || !app.currentScene) return '';

        const scope = options.scope || app.feedbackScope || 'scene';
        const picked = chosen(app, options.aspects);
        if (!picked.length) {
            setStatus(app, 'Choose at least one thing to look for.', 'error');
            return '';
        }
        if (app.aiStatus !== 'ready') {
            setStatus(app, 'AI is not configured yet', 'error');
            return '';
        }

        const controller = new AbortController();
        const { signal } = controller;
        active.set(app.instanceKey || app, controller);
        app.feedbackBusy = true;
        app.feedbackScope = scope;
        app.feedbackNotes = [];
        app.feedbackSource = '';
        app.feedbackTruncated = false;
        setStatus(app, 'Reading the draft…');
        try {
            // The writer's last sentence is part of the draft, so land it first: the
            // notes are about the prose on the page, not the prose as last saved.
            if (window.Save && typeof window.Save.flush === 'function') await window.Save.flush(app);
            signal.throwIfAborted();

            const read = await readDraft(app, scope);
            signal.throwIfAborted();
            if (!read.text.trim()) {
                setStatus(app, scope === 'chapter'
                    ? 'There is no prose in this chapter yet.'
                    : 'This scene has no prose yet.', 'error');
                return '';
            }

            app.feedbackSource = read.label;
            app.feedbackTruncated = read.truncated;
            app.feedbackCharacters = read.characters;
            app.feedbackPreviewText = previewText(read);
            setStatus(app, `Reading ${read.truncated ? 'the first part of ' : ''}${read.label}…`);

            const prompt = buildPrompt({
                aspectIds: picked.map(item => item.id),
                context: read.context,
                draft: read.text,
                triedFor: writerNote(app)
            });

            let output = '';
            await window.Generation.streamGeneration(prompt, token => {
                signal.throwIfAborted();
                output += token;
                // Show what is already complete while the rest is still arriving.
                app.feedbackNotes = readNotes(output);
            }, app, { signal, task: 'feedback' });
            signal.throwIfAborted();

            const notes = readNotes(output);
            app.feedbackNotes = notes;
            if (!notes.length) {
                throw new Error('The answer held no notes. Try again, or ask a bigger model.');
            }
            const message = `${count(notes.length, 'note', 'notes')} on ${read.label}`;
            setStatus(app, message, 'success', 8000);
            return message;
        } catch (error) {
            if (!signal.aborted) {
                console.error('Draft feedback failed:', error);
                setStatus(app, error.message || 'The read failed', 'error');
            } else {
                setStatus(app, app.feedbackNotes.length
                    ? `Cancelled, with ${count(app.feedbackNotes.length, 'note', 'notes')} so far`
                    : 'Cancelled', 'info', 5000);
            }
            return '';
        } finally {
            active.delete(app.instanceKey || app);
            app.feedbackBusy = false;
        }
    }

    function cancel(app) {
        active.get(app.instanceKey || app)?.abort();
    }

    // ------------------------------------------------------- answering a note

    // A quote as the app looks for it: the words the note gave, with any run of
    // whitespace read as the one space the panel holds them in. A note is asked to
    // copy the draft word for word, but a quote that crosses a line break in the
    // prose comes back with a space in it.
    function quotePattern(quote) {
        const words = text(quote).split(/\s+/).filter(Boolean);
        if (!words.length) return null;
        const escaped = words.map(word => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
        return new RegExp(escaped.join('\\s+'));
    }

    /**
     * Where a note's own words are in the draft: the scene that holds them, and the
     * place in its prose. The scene on screen first, then the chapter's other scenes
     * in order, which is the order a chapter is read in.
     * @param {Object} app - Alpine app instance
     * @param {string} quote - The words the note quotes
     * @returns {Promise<{ scene: Object, start: number, end: number }|null>}
     */
    async function findQuote(app, quote) {
        const pattern = quotePattern(quote);
        if (!pattern) return null;
        const scene = app.currentScene;
        const rows = await db.scenes.where('projectId').equals(app.currentProject.id).toArray();
        const mine = rows.filter(row => row.chapterId === scene.chapterId)
            .sort((one, other) => (one.order || 0) - (other.order || 0));
        for (const row of [scene, ...mine.filter(item => item.id !== scene.id)]) {
            const found = pattern.exec(await proseOf(app, row));
            if (found) return { scene: row, start: found.index, end: found.index + found[0].length };
        }
        return null;
    }

    /**
     * What a rewrite that answers a note is asked for. The note and the words it
     * points at are handed over as they stand, and the passage is named as the only
     * thing that may change: the contradiction a note points at is often between this
     * passage and another, and the other one is not this rewrite's to touch.
     * @param {Object} note - { label, quote, note }
     * @param {boolean} whole - Whether the note is about the scene rather than words
     * @returns {string}
     */
    function fixInstruction(note, whole) {
        return [
            `A note from a read of this draft${note.label ? ` (${note.label})` : ''} says: ${note.note}`,
            whole
                ? 'It points at the scene as a whole rather than at any words in it.'
                : 'The passage below is the place it points at.',
            'Rewrite the passage, changing as little as possible, so that the note no longer applies ' +
                'to it. Keep the names, places, events, voice and length wherever you can, and change ' +
                'nothing outside it: whatever it contradicts elsewhere in the draft is not yours to ' +
                'change here.'
        ].join('\n\n');
    }

    /**
     * Answer one note: open the rewrite modal on the words it quotes, with the note
     * itself as the instruction. The writer reads the prompt that will be sent and
     * the word-level diff of the answer before it lands, so a note is a passage to
     * look at rather than a change the app makes to the draft on its own.
     * @param {Object} app - Alpine app instance
     * @param {Object} note - A note from the panel: { label, quote, note }
     * @returns {Promise<boolean>} - Whether the rewrite modal opened
     */
    async function fix(app, note) {
        if (!app || !app.currentScene || !app.currentProject) return false;
        if (!window.Editor || typeof window.Editor.openRewrite !== 'function') return false;
        const wanted = note || {};
        let found = null;
        try {
            found = await findQuote(app, wanted.quote);
        } catch (error) {
            console.warn('Could not look for the words a note quotes:', error);
        }
        if (!found && text(wanted.quote)) {
            setStatus(app, 'The words this note quotes are not in the draft as it stands.', 'error');
            return false;
        }
        // The panel gives way to the rewrite: the notes have been read, and what the
        // writer is about to look at is the passage one of them is about. Notes about
        // another scene go with it, since the scene on screen is what places are in.
        if (typeof app.closeDraftFeedback === 'function') app.closeDraftFeedback();
        else app.showDraftFeedback = false;
        if (found && app.currentScene.id !== found.scene.id) await app.loadScene(found.scene.id);
        const prose = String(app.currentScene.content || '');
        const start = found ? found.start : 0;
        const end = found ? found.end : prose.length;
        if (!prose.trim() || end <= start) return false;
        app.rewriteOriginalText = prose.slice(start, end);
        app.rewriteTextareaStart = start;
        app.rewriteTextareaEnd = end;
        app.rewriteSelectionRange = null;
        return window.Editor.openRewrite(app, { instruction: fixInstruction(wanted, !found) });
    }

    const DraftFeedback = {
        ASPECTS,
        PASSES,
        FIELDS,
        SYSTEM,
        CHAR_LIMIT,
        NOTE_LIMIT,
        aspect,
        allAspects,
        pass,
        passAspects,
        passOn,
        buildPrompt,
        readNotes,
        notesText,
        previewText,
        readDraft,
        run,
        cancel,
        // Answering a note: the words it quotes become the passage, and the note
        // becomes the instruction the rewrite modal opens on.
        findQuote,
        fixInstruction,
        fix
    };

    window.DraftFeedback = DraftFeedback;

    // Expose test helpers
    window.__test = window.__test || {};
    window.__test.DraftFeedback = DraftFeedback;
})();
