// Alternative next moves for a beat.
//
// A beat says what happens next. When the writer has not decided what that should
// be, this module asks the model for a few different things that could happen
// instead, each one a card that can be clicked to put it in the beat box. Nothing
// is written into the scene: a card is a suggestion until the writer generates
// from it, and the beat the writer already had is kept so it can be put back.
//
// The cards are asked for as a block of two lines each -- a short name and the
// move, with a blank line between blocks -- so the strip can show a card as soon as
// it is complete, and a block with no move in it is dropped.
(function () {
    const text = value => String(value === undefined || value === null ? '' : value).trim();
    const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

    // How many cards the writer can ask for, in the order the strip offers them.
    // Five is the default because the whole point of the strip is to choose
    // between different kinds of turn, and three cards rarely span them.
    const COUNTS = [3, 5];
    const DEFAULT_COUNT = 5;

    // The most cards the strip will show, and the most of one card it will keep. A
    // move that runs longer than this has stopped being a move.
    const CARD_LIMIT = 5;
    const NAME_LIMIT = 48;
    const MOVE_LIMIT = 420;

    // What a run reads: the beat it is about, and the end of the prose it follows.
    const BEAT_LIMIT = 2000;
    const PROSE_LIMIT = 6000;

    const SYSTEM = () => (window.Instructions || {}).BRAINSTORM_SYSTEM || '';

    // A line of the answer: "- **NAME:** ..." and its like.
    const FIELD = /^\s*(?:[-*>#\s]*)\**\s*(NAME|MOVE)\s*\**\s*[:\-\u2013]\s*(.*)$/i;

    // A numbered or bulleted line, for a model that answered with a list instead.
    const LOOSE = /^\s*(?:\d+[.)]|[-*•])\s+(.+)$/;

    // The generation in flight, so Cancel can stop it. Keyed like the generation
    // module, so a second instance of the app does not cancel the first.
    const active = new WeakMap();

    // How many cards this writer asked for.
    function chosenCount(app, value) {
        const number = Number(value === undefined ? (app && app.brainstormCount) : value);
        return COUNTS.includes(number) ? number : DEFAULT_COUNT;
    }

    // The end of a long piece of prose, which is the part a next move follows from.
    const tail = source => {
        const value = text(source);
        return value.length <= PROSE_LIMIT ? value : `…${value.slice(-PROSE_LIMIT)}`;
    };

    /**
     * The messages for one brainstorm.
     * @param {Object} inputs - { beat, count, avoid, context }
     * @returns {Object[]} - Messages for the AI call
     */
    function buildPrompt({ beat, count: wanted, avoid, context }) {
        const many = chosenCount(null, wanted);
        const defaults = window.Instructions || {};
        // The lines the cards may take are named, because "five different
        // directions" on its own gets five variations on the first idea.
        const instructions = [
            defaults.BRAINSTORM_INTRO,
            typeof defaults.BRAINSTORM_ASK === 'function' ? defaults.BRAINSTORM_ASK(many) : '',
            ...(defaults.BRAINSTORM_AXES || []).map(axis => `- ${axis}`),
            '',
            'Answer with one block of two lines per suggestion, in exactly this form, and nothing else:',
            '',
            'NAME: a few words naming the move',
            'MOVE: one or two sentences saying what happens',
            '',
            'A blank line between one block and the next, and no other text in the answer.',
            '',
            'Rules:',
            `- Exactly ${count(many, 'block', 'blocks')}, and no more.`,
            '- NAME is a few words a small card can carry: under eight words, no numbering, no quotes.',
            '- MOVE says what happens, in one or two sentences, in the same voice as the prose. Write ' +
                'the event, not what it means and not what the writer should feel about it.',
            '- Each card takes a different line from the list above. The same turn said twice, or a ' +
                'set that all takes the one line, is not what the writer is choosing between.',
            `- Do not summarise the scene, and do not continue the prose: only what could happen next${
                many === 1 ? '' : ' in the beat not yet written'}.`,
            '- Write no text before the first block, between blocks, or after the last one.'
        ].join('\n');

        const seen = (avoid || []).map(card => `- ${card.text}`).join('\n');
        const user = [
            instructions,
            ...(context || []).filter(Boolean),
            `THE BEAT THE WRITER HAS PLANNED:\n${tail(beat)}`,
            seen ? `MOVES ALREADY OFFERED, which the writer has read. Propose different ones:\n${seen}` : ''
        ].filter(Boolean).join('\n\n');

        return [
            { role: 'system', content: SYSTEM() },
            { role: 'user', content: user }
        ];
    }

    // The model's own emphasis and quoting are not part of a card. The emphasis
    // goes first, since it often sits between the quote and the words.
    function tidy(value) {
        return text(value)
            .replace(/\*\*/g, '')
            .replace(/\s+/g, ' ')
            .trim()
            .replace(/^[`"“”'‘’]+|[`"“”'‘’]+$/g, '')
            .trim();
    }

    const cut = (value, limit) => (value.length <= limit ? value : `${value.slice(0, limit).trim()}…`);

    /**
     * The cards in an answer, as far as it has been written. A partial answer gives
     * the cards that are already complete, so the strip can show them while the rest
     * is still arriving.
     * @param {string} source - The answer, whole or so far
     * @returns {Object[]} - { label, text }
     */
    function readCards(source) {
        const found = [];
        let current = null;
        let last = '';
        for (const raw of String(source || '').replace(/\r\n?/g, '\n').split('\n')) {
            const field = raw.match(FIELD);
            if (field) {
                const name = field[1].toUpperCase();
                const value = field[2].trim();
                if (name === 'NAME') {
                    current = { label: value, move: '' };
                    found.push(current);
                    last = 'name';
                } else {
                    if (!current) {
                        current = { label: '', move: '' };
                        found.push(current);
                    }
                    current.move = value;
                    last = 'move';
                }
                continue;
            }
            const line = raw.trim();
            // A blank line ends the block: what follows is a block of its own, so a
            // block written with a name and no move is dropped rather than taking
            // the next block's move as its own.
            if (!line) {
                current = null;
                last = '';
                continue;
            }
            // A line with no field of its own continues the one above it: a long
            // move is often wrapped.
            if (!current) continue;
            if (last === 'move') current.move = `${current.move} ${line}`.trim();
            else if (last === 'name' && !current.move) current.label = `${current.label} ${line}`.trim();
        }

        return found
            .map(card => ({
                label: cut(tidy(card.label), NAME_LIMIT) || 'Next move',
                text: cut(tidy(card.move), MOVE_LIMIT)
            }))
            .filter(card => !!card.text)
            .slice(0, CARD_LIMIT);
    }

    /**
     * The cards in an answer that used a numbered or bulleted list instead of the
     * blocks asked for. The model ignored the format, but the moves are still what
     * the writer asked for: only a list of them is taken, never the prose around it.
     * @param {string} source
     * @returns {Object[]} - { label, text }
     */
    function readLooseCards(source) {
        const moves = String(source || '').replace(/\r\n?/g, '\n').split('\n')
            .map(line => (line.match(LOOSE) || [])[1])
            .map(line => cut(tidy(line), MOVE_LIMIT))
            .filter(Boolean);
        if (moves.length < 2) return [];
        return moves.slice(0, CARD_LIMIT).map(move => ({ label: 'Next move', text: move }));
    }

    /** The cards in an answer, however the model wrote them */
    function cardsOf(source) {
        const blocks = readCards(source);
        return blocks.length ? blocks : readLooseCards(source);
    }

    /**
     * The cards as one piece of text, for a test or a log.
     * @param {Object[]} cards
     * @returns {string}
     */
    function cardsText(cards) {
        const rows = cards || [];
        if (!rows.length) return 'No moves.';
        return rows.map((card, index) => `${index + 1}. ${card.label}\n   ${card.text}`).join('\n');
    }

    /**
     * What a run reads: the beat, the end of the prose it follows, and the notes
     * that say what the story is.
     * @param {Object} app - Alpine app instance
     * @param {string} beat
     * @returns {Promise<Object>} - { beat, context }
     */
    async function readScene(app, beat) {
        const scene = (app && app.currentScene) || null;
        const context = [];
        if (scene) {
            context.push(`SCENE: ${text(scene.title) || 'untitled'}`);
            const pov = [text(scene.povCharacter), text(scene.tense) ? `${text(scene.tense)} tense` : '']
                .filter(Boolean).join(', ');
            if (pov) context.push(`POINT OF VIEW: ${pov}`);
            if (text(scene.summary)) context.push(`SCENE SUMMARY: ${text(scene.summary)}`);
        }
        if (window.StoryDetails) {
            const values = window.StoryDetails.values(app) || {};
            const synopsis = text(values.synopsis) || text(values.braindump);
            const genre = text(values.genre);
            const notes = [
                synopsis ? `SYNOPSIS: ${synopsis.length > 600 ? `${synopsis.slice(0, 600)}…` : synopsis}` : '',
                genre ? `GENRE: ${genre}` : ''
            ].filter(Boolean);
            if (notes.length) context.push(notes.join('\n'));
        }

        // The story bible goes with the cards too: what could happen next has to be
        // something this story could do, with the characters and the world it has.
        // See src/modules/story-bible.js.
        if (window.StoryBible && typeof window.StoryBible.promptText === 'function') {
            const bible = await window.StoryBible.promptText(app);
            if (bible) context.push(bible);
        }

        const prose = await sceneProse(app);
        if (prose) context.push(`THE PROSE SO FAR, ending where the beat starts:\n${tail(prose)}`);
        return { beat: tail(beat), context };
    }

    // The prose of the open scene, or its row in the database when the editor is
    // not holding it.
    async function sceneProse(app) {
        const scene = app && app.currentScene;
        if (!scene) return '';
        if (scene.content) return text(scene.content);
        try {
            const stored = await db.content.get(scene.id);
            return text(stored && stored.text);
        } catch (e) {
            return '';
        }
    }

    // The line under the strip's buttons, cleared after a while when the news is
    // good and left in place when it is not.
    let statusTimer = null;

    function setStatus(app, message, tone = '', clearAfter = 0) {
        app.brainstormStatus = message;
        app.brainstormTone = tone;
        clearTimeout(statusTimer);
        statusTimer = null;
        if (clearAfter) statusTimer = setTimeout(() => { app.brainstormStatus = ''; }, clearAfter);
    }

    /**
     * Ask for a few moves, and stream the cards back.
     * @param {Object} app - Alpine app instance
     * @param {{ count?: number, avoid?: Object[] }} [options]
     * @returns {Promise<string>} - What happened, for tests
     */
    async function run(app, options = {}) {
        if (!app || app.brainstormBusy || !app.currentProject) return '';
        if (!window.Generation || !app.currentScene) return '';

        const beat = text(app.beatInput);
        if (!beat) {
            setStatus(app, 'Write the beat first, then ask what else could happen.', 'error');
            return '';
        }
        if (app.aiStatus !== 'ready') {
            setStatus(app, 'AI is not configured yet', 'error');
            return '';
        }

        const many = chosenCount(app, options.count);
        // What the writer has already read, so a second run is not the same run.
        const avoid = options.avoid || (app.brainstormCards || []);
        const controller = new AbortController();
        const { signal } = controller;
        active.set(app.instanceKey || app, controller);
        app.brainstormBusy = true;
        app.brainstormCount = many;
        app.brainstormCards = [];
        setStatus(app, 'Thinking of what could happen next…');
        try {
            const read = await readScene(app, beat.length > BEAT_LIMIT ? beat.slice(0, BEAT_LIMIT) : beat);
            signal.throwIfAborted();

            const prompt = buildPrompt({
                beat: read.beat, count: many, avoid: avoid.slice(), context: read.context
            });

            let output = '';
            await window.Generation.streamGeneration(prompt, token => {
                signal.throwIfAborted();
                output += token;
                // Show what is already complete while the rest is still arriving.
                app.brainstormCards = cardsOf(output);
            }, app, { signal, task: 'writing' });
            signal.throwIfAborted();

            const cards = cardsOf(output);
            app.brainstormCards = cards;
            if (!cards.length) {
                throw new Error('The answer held no moves. Try again, or ask a bigger model.');
            }
            const message = `${count(cards.length, 'move', 'moves')} for this beat`;
            setStatus(app, message, 'success', 8000);
            return message;
        } catch (error) {
            if (!signal.aborted) {
                console.error('Brainstorm failed:', error);
                setStatus(app, error.message || 'The brainstorm failed', 'error');
            } else {
                setStatus(app, app.brainstormCards.length
                    ? `Cancelled, with ${count(app.brainstormCards.length, 'move', 'moves')} so far`
                    : 'Cancelled', 'info', 5000);
            }
            return '';
        } finally {
            active.delete(app.instanceKey || app);
            app.brainstormBusy = false;
        }
    }

    // The beat box is part of the prompt and what the context suggestions are read
    // from, so the app is asked to look at it again after a card lands in it.
    function followed(app) {
        if (typeof app.schedulePromptSize === 'function') app.schedulePromptSize();
        if (typeof app.scheduleBeatSuggestions === 'function') app.scheduleBeatSuggestions();
    }

    /**
     * Put a card in the beat box, keeping the beat that was there so it can be
     * put back.
     * @param {Object} app - Alpine app instance
     * @param {Object} card - A card from readCards()
     */
    function use(app, card) {
        if (!app || !card || !card.text) return '';
        const current = text(app.beatInput);
        // A card already in the beat box is not a change: the beat that was there
        // before it stays remembered, and nothing is looked at again.
        if (current === card.text) return card.text;
        if (current) app.brainstormPrevious = current;
        app.beatInput = card.text;
        followed(app);
        return card.text;
    }

    /**
     * Put back the beat the writer had before the first card was used.
     * @param {Object} app - Alpine app instance
     */
    function restore(app) {
        const previous = text(app && app.brainstormPrevious);
        if (!previous) return '';
        app.beatInput = previous;
        app.brainstormPrevious = '';
        followed(app);
        return previous;
    }

    function cancel(app) {
        active.get(app.instanceKey || app)?.abort();
    }

    /**
     * Whether a card is the one in the beat box now.
     * @param {Object} app - Alpine app instance
     * @param {Object} card
     * @returns {boolean}
     */
    function isUsed(app, card) {
        return !!card && text(app && app.beatInput) === card.text;
    }

    const BeatBrainstorm = {
        COUNTS,
        DEFAULT_COUNT,
        CARD_LIMIT,
        SYSTEM,
        BEAT_LIMIT,
        PROSE_LIMIT,
        chosenCount,
        buildPrompt,
        readCards,
        readLooseCards,
        cardsOf,
        cardsText,
        readScene,
        isUsed,
        run,
        use,
        restore,
        cancel
    };

    window.BeatBrainstorm = BeatBrainstorm;

    // Expose test helpers
    window.__test = window.__test || {};
    window.__test.BeatBrainstorm = BeatBrainstorm;
})();
