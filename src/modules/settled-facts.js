// The facts a chapter has already settled.
//
// A draft invents its numbers, because nothing on the page says which ones are
// true: the hour of a meeting, the count of the accounts, the length of a walk.
// Two scenes later it invents a second set beside the first, and the chapter
// contradicts itself — a deadline that has already passed, a bell that rings
// twice in one night. The prose that has been written is the only place that says
// which numbers are true, so this module reads them back out of it, keeps them on
// the chapter record, and hands them to every scene written after them. The
// rewrite and the draft feedback are given them too: a passage rewritten without
// them is where a number already on the page is easiest to lose.
//
// Facts are read from the prose a chapter draft lands, one scene at a time, so
// the next scene is written with what the scene before it settled. The writer can
// read and correct the list in the chapter panel, because a model's reading of a
// passage is a proposal and the writer's own word is what the next scene keeps
// to. The reading goes out through the Summaries feature rather than a feature of
// its own: it is the same kind of pass over the prose as a summary, and the app
// keeps one place in AI Settings for that kind of work.
(function () {
    // How many facts a chapter is worth carrying about: the list is a summary of
    // its numbers, not a transcript of its prose, and it rides with every scene
    // (see the settled facts block in src/generation.js).
    const FACTS_LIMIT = 40;
    const FACT_LENGTH = 200;
    // The passage a reading is given. A scene is far shorter than this; a chapter
    // part-written by hand is not, so the end of it is what is read, since the
    // facts nearest the scene about to be written are the ones it keeps to.
    const PROSE_LIMIT = 20000;
    // The reading is a list rather than an answer to write, so it needs little
    // room even for a long passage.
    const MAX_TOKENS = 600;

    // A reading in flight, keyed by app instance, so leaving a chapter reaches it.
    const active = new WeakMap();

    const instr = () => window.Instructions || {};
    const text = value => String(value === undefined || value === null ? '' : value).trim();
    const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

    // The heading the facts go out under. It says what they are for: a model that
    // reads a list of times with no instruction reads them as context, and one
    // that reads this keeps to them rather than inventing a second set.
    const HEADING = 'WHAT THIS CHAPTER HAS ALREADY SETTLED (these are on the page, so a second ' +
        'number beside them would contradict it: keep to these times, days, counts and distances)';

    // What a model writes instead of facts when a passage settles none.
    const NOTHING = /^(none|nothing|no facts|no times|no dates|no counts|n\/a|none of (the|these) above|nothing of the kind)[.!]*$/i;

    // The facts a chapter holds, one per line. Anything stored that is not a line
    // of facts — a blank, a stray marker — is not passed on.
    function list(value) {
        const lines = [];
        for (const raw of String(value === undefined || value === null ? '' : value)
            .replace(/\r\n?/g, '\n').split('\n')) {
            const line = text(raw.replace(/^[-*•–—]\s*/, ''));
            if (line) lines.push(line);
            if (lines.length >= FACTS_LIMIT) break;
        }
        return lines;
    }

    // What two facts are the same fact by: case, spacing and a closing stop.
    function key(line) {
        return text(line).toLowerCase().replace(/\s+/g, ' ').replace(/[.。]+$/, '');
    }

    // The facts a passage has settled, read out of an answer: one per line, with
    // the list markers and the line a model sometimes writes before its list
    // dropped. Nothing is invented here — a line the model did not write is not a
    // fact — and the list is capped, since the facts ride with every later scene.
    function fromAnswer(answer) {
        const found = [];
        const seen = new Set();
        for (const raw of String(answer === undefined || answer === null ? '' : answer)
            .replace(/\r\n?/g, '\n').split('\n')) {
            let line = text(raw)
                .replace(/^[-*•–—]\s*/, '')
                .replace(/^\d+[.)]\s+/, '')
                .replace(/\s+/g, ' ');
            if (!line) continue;
            if (NOTHING.test(line)) continue;
            // A heading or an aside rather than a fact: a line that ends in a
            // colon and gives no number is the model announcing the list.
            if (/:$/.test(line) && !/\d/.test(line)) continue;
            if (line.length > FACT_LENGTH) line = text(line.slice(0, FACT_LENGTH));
            const id = key(line);
            if (!id || seen.has(id)) continue;
            seen.add(id);
            found.push(line);
            if (found.length >= FACTS_LIMIT) break;
        }
        return found;
    }

    // What a chapter knows, with what has just been read added to it: the first
    // time a fact was settled is the one kept, and a fact already on the list is
    // not written twice the way the list writes it — the same words, in the same
    // order. A fact the model words another way is kept beside the first rather
    // than guessed at, since the two may be two facts: dropping one of them in
    // the writer's panel is theirs to do, and losing one silently is not.
    function merge(existing, added) {
        const lines = [];
        const seen = new Set();
        const both = [...list(existing), ...(Array.isArray(added) ? added : fromAnswer(added))];
        for (const line of both) {
            const id = key(line);
            if (!id || seen.has(id)) continue;
            seen.add(id);
            lines.push(text(line));
            if (lines.length >= FACTS_LIMIT) break;
        }
        return lines;
    }

    // The facts as a prompt carries them, under the heading that says what they
    // are for. Empty when the chapter has settled none, so a prompt carries no
    // empty heading.
    function block(value) {
        const lines = list(value);
        if (!lines.length) return '';
        return `${HEADING}:\n${lines.map(line => `- ${line}`).join('\n')}`;
    }

    // The chapter a caller means: the one it named, else the chapter of the scene
    // on screen, else the one the chapter panel has open.
    function chapterOf(app, given) {
        if (given && given.id) return given;
        const scene = app && app.currentScene;
        const id = (scene && scene.chapterId) || (app && app.summaryTargetChapterId) || '';
        if (!id) return null;
        return (app && app.chapters || []).find(chapter => chapter.id === id) || null;
    }

    // The facts of a chapter as a prompt carries them: the block above, for the
    // chapter a caller named or for the one being worked on.
    function factsOf(app, given) {
        const chapter = chapterOf(app, given);
        return chapter ? block(chapter.facts) : '';
    }

    // The messages for one reading: the facts the chapter already holds, so they
    // are not read a second time, and the passage to read.
    function buildPrompt(prose, held = '') {
        const body = text(prose);
        const passage = body.length <= PROSE_LIMIT ? body : body.slice(body.length - PROSE_LIMIT);
        const known = list(held);
        const parts = [];
        if (known.length) {
            parts.push('The chapter has already settled these, and they are not to be listed again:\n' +
                known.map(line => `- ${line}`).join('\n'));
        }
        parts.push(`${text(instr().FACTS_ASK)}\n${passage}`);
        return [
            { role: 'system', content: text(instr().FACTS_SYSTEM) },
            { role: 'user', content: parts.join('\n\n') }
        ];
    }

    // The app's panel shows how many facts the open chapter has, and it is told
    // when that number changes rather than being left to find out.
    function tell(app, chapter) {
        if (app && typeof app.refreshSettledFacts === 'function') app.refreshSettledFacts(chapter);
    }

    /**
     * Keep a chapter's facts: the chapter row, the chapter the app is holding and
     * the panel that reads them all take the same list.
     * @param {Object} app - Alpine app instance
     * @param {Object} chapter
     * @param {string|string[]} value - The facts, one per line
     * @returns {Promise<string>} - The facts as they were saved
     */
    async function save(app, chapter, value) {
        if (!app || !chapter) return '';
        const facts = list(Array.isArray(value) ? value.join('\n') : value).join('\n');
        chapter.facts = facts;
        const live = (app.chapters || []).find(item => item.id === chapter.id);
        if (live && live !== chapter) live.facts = facts;
        try {
            await db.chapters.update(chapter.id, { facts, modified: new Date(), updatedAt: Date.now() });
        } catch (error) {
            console.warn('Failed to save the chapter\'s settled facts:', error);
        }
        tell(app, chapter);
        return facts;
    }

    /**
     * Read the facts out of a passage and keep them: one scene's worth of prose,
     * read through the Summaries feature and added to what the chapter holds.
     * Nothing is thrown away for a reading that fails or comes back empty, and a
     * stopped draft stops reading with it.
     * @param {Object} app - Alpine app instance
     * @param {Object} chapter
     * @param {string} prose - The passage whose facts are to be read
     * @param {{ signal?: AbortSignal }} [options]
     * @returns {Promise<string>} - The chapter's facts after the reading
     */
    async function read(app, chapter, prose, options = {}) {
        if (!app || !chapter || !text(prose) || !window.Generation) return text(chapter && chapter.facts);
        const signal = options.signal;
        // The reading is stopped with whatever is running it: a draft that is
        // cancelled mid-scene does not keep asking what the scene settled.
        const controller = new AbortController();
        if (signal) {
            if (signal.aborted) return text(chapter.facts);
            signal.addEventListener('abort', () => controller.abort(), { once: true });
        }
        active.set(app.instanceKey || app, controller);
        let answer = '';
        try {
            await window.Generation.streamGeneration(buildPrompt(prose, chapter.facts || ''),
                token => { answer += token; }, app,
                { signal: controller.signal, task: 'summary', maxTokens: MAX_TOKENS });
        } catch (error) {
            if (controller.signal.aborted && signal && signal.aborted) throw error;
            console.warn('Could not read what a passage settled:', error);
            return text(chapter.facts);
        } finally {
            active.delete(app.instanceKey || app);
        }
        const added = fromAnswer(answer);
        if (!added.length) return text(chapter.facts);
        return save(app, chapter, merge(chapter.facts || '', added).join('\n'));
    }

    function cancel(app) {
        active.get(app.instanceKey || app)?.abort();
    }

    // How many facts a chapter holds, for the panel's own label.
    function total(chapter) {
        return list(chapter && chapter.facts).length;
    }

    const SettledFacts = {
        FACTS_LIMIT,
        list, block, chapterOf, factsOf, fromAnswer, merge, buildPrompt,
        save, read, cancel, total,
        // Naming a count, so the panel says 'one fact' rather than '1 facts'.
        count
    };

    window.SettledFacts = SettledFacts;

    // Expose test helpers
    window.__test = window.__test || {};
    window.__test.SettledFacts = SettledFacts;
})();
