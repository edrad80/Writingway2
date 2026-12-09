// Chapter draft: write a chapter's prose from its scenes, one scene at a time.
//
// A scene already carries the beat it plays (scene.summary, or its title when it
// plays no beat of its own), so a draft walks the chapter's scenes in order and
// asks the model for a scene's worth of prose for each scene that is still
// empty. The prose lands in the scene itself, the way a scene written by hand
// does, and each scene is written with what came before it so the chapter keeps
// its thread.
//
// The chapter's outline sizes the work: a "Length and POV reminder" of "~3,500
// words" is shared out between the scenes, so the button can say up front how
// many scenes it will write and roughly how many words that is. That share is
// not only the size of the room a scene is given: it is the length the scene is
// asked for, in the prompt, because a model that is not told writes a scene of
// its own length — a chapter planned at 3,500 words comes back at eleven
// thousand — and the length the writer asked for is the app's to hold it to.
// See SCENE_LENGTH_ASK in src/modules/instructions.js. The dial beside the
// button moves the room and not the length: what a scene is asked for is the
// outline's share, so a draft given more room still writes the chapter the
// outline asked for rather than a longer one. A scene that
// runs out of the room that share gives it is written again at once with twice
// as much, since the room is the app's to give and the writer asked for the
// chapter rather than for one scene of it; a scene written again is the same
// scene given more room to finish in, not a longer scene, so the length it is
// asked for does not grow with the room. A scene that runs out of every room
// the app gives it is left for the writer, with the reason kept on the scene.
// A scene the model spends the whole of a room thinking in, and so never starts
// writing, is written again the same way, since how long a model thinks for is
// not something the app can know and the room above the answer is the app's own
// guess at it (see THINKING_ROOM in src/generation.js).
//
// Every scene also carries the facts the chapter has already settled — its
// times, days, counts and distances — and what the scene it writes goes on to
// settle is read back and kept for the scenes after it, so a draft keeps one set
// of numbers rather than inventing a new one every scene. See
// src/modules/settled-facts.js.
(function () {
    // The outline sheet owns the length reminder the draft sizes its scenes by.
    // Taken at load: it never changes once the page has loaded, and this module
    // is loaded after it (see main.html).
    const csv = window.OutlineCsv || null;

    // A chapter with no length reminder is drafted a scene at a time.
    const SCENE_WORDS = 500;
    // The chapter written so far rides along with each scene prompt. A long
    // chapter sends its last few thousand characters rather than all of it.
    const SO_FAR_LIMIT = 8000;
    // A whole scene needs more room than the 300 tokens the next paragraph gets.
    const MAX_TOKENS = 8000;

    // The room a scene is given, as a share of the length the chapter's own
    // reminder divides between its scenes. A scene's worth of prose is a length
    // and its room follows from it, so the dial is on the words: 1 is the share
    // the outline asks for, and a draft whose scenes keep stopping short of their
    // end can be given more without the chapter's own target moving. See the
    // draft-room control beside the Draft button (main.html).
    const ROOM_SCALES = [1, 1.5, 2, 3];

    // A scene that runs out of the room it was given is written again at once
    // with twice as much, rather than being left half written for the writer to
    // notice and set going again: the room is the app's to give, and the writer
    // asked for the chapter rather than for one scene of it. Three tries is the
    // dial's room and two doublings of it, which is as far as it is worth
    // spending a scene's worth of the writer's tokens on the same beat: a scene
    // that runs out of room that size is one the chapter's own length has no
    // room for, and that is the writer's to decide about.
    const ROOM_ATTEMPTS = 3;
    const ROOM_GROWTH = 2;

    // A dial that says nothing, or says something else, is the share the outline
    // asks for: the room is never left to whatever the browser had stored.
    function roomScale(value) {
        const scale = Number(value);
        return ROOM_SCALES.includes(scale) ? scale : 1;
    }

    // Why an answer stopped before the end of its scene, in the writer's terms:
    // 'room' is the room the scene was given (the fix is more of it), 'stream' is
    // the answer being cut off, which no setting of the writer's caused. Empty
    // when the answer stopped for a reason the app was not told.
    const shortPhrase = because => because === 'room'
        ? 'which ran out of the room it was given'
        : because === 'stream' ? 'which was cut off before its end' : '';

    // The controller for a running draft, keyed by app instance, so a second
    // press or the Cancel button reaches the one that is streaming.
    const active = new WeakMap();

    let statusTimer = null;

    const text = value => String(value === undefined || value === null ? '' : value).trim();
    const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
    const wordCount = value => value.toLocaleString('en-US');

    // The line under the Draft button, cleared after a while when the news is
    // good and left in place when it is not.
    function setStatus(app, message, tone = '', clearAfter = 0) {
        app.chapterDraftStatus = message;
        app.chapterDraftTone = tone;
        clearTimeout(statusTimer);
        statusTimer = null;
        if (clearAfter) {
            statusTimer = setTimeout(() => { app.chapterDraftStatus = ''; }, clearAfter);
        }
    }

    // The beat a scene plays: its own summary, or its title when it has none.
    function beatOf(scene) {
        return text(scene && scene.summary) || text(scene && scene.title);
    }

    // The prose a draft has just written is what the eye should land on. It lands
    // in the scene and in the chapter's own text, which is the page a chapter
    // draft writes to, so the chapter's box is what is marked. See .chapter-text
    // in src/styles.css and src/motion.js.
    let highlightTimer = null;
    function flashWritten(app) {
        clearTimeout(highlightTimer);
        app.showGeneratedHighlight = true;
        highlightTimer = setTimeout(() => { app.showGeneratedHighlight = false; }, 1400);
    }

    /**
     * What a draft of this chapter would do, before any of it happens.
     * @param {Object} chapter - The chapter, with its scenes attached
     * @param {Object} [fields] - The chapter's outline fields, for the length
     *  reminder
     * @returns {{ scenes: Object[], write: Object[], skip: Object[], total: number,
     *  targetWords: number, perSceneWords: number, estimate: number }}
     */
    function plan(chapter, fields) {
        const scenes = (chapter && chapter.scenes) || [];
        if (!scenes.length) {
            return {
                scenes: [], write: [], skip: [], total: 0,
                targetWords: 0, perSceneWords: 0, estimate: 0
            };
        }
        const targetWords = csv ? csv.wordTargetIn(fields || {}) : 0;
        const perSceneWords = sceneShare(targetWords, scenes.length);
        // A scene that already holds prose is left alone; the draft fills in the
        // empty scenes around it. A scene the draft stopped short of the end is
        // still its own to finish, so it is written again rather than counted as
        // done; the writer's own touch takes that mark off it (see save-utils).
        const write = scenes.filter(scene => !(scene.wordCount > 0) || !!scene.stoppedShort);
        const skip = scenes.filter(scene => scene.wordCount > 0);
        return {
            scenes, write, skip, total: scenes.length,
            targetWords, perSceneWords, estimate: perSceneWords * write.length
        };
    }

    // The chapter's scenes and the prose each one holds, read fresh: the writer
    // may have typed since the chapter list was loaded.
    async function readScenes(app, chapter) {
        const rows = await db.scenes.where('projectId').equals(chapter.projectId).toArray();
        const mine = rows.filter(scene => scene.chapterId === chapter.id)
            .sort((one, other) => (one.order || 0) - (other.order || 0));
        const entries = [];
        for (const scene of mine) {
            const open = app.currentScene && app.currentScene.id === scene.id;
            const content = open ? { text: app.currentScene.content || '' } : await db.content.get(scene.id);
            entries.push({ scene, text: String((content && content.text) || '') });
        }
        return entries;
    }

    // The tail of the chapter written so far, so the prompt stays a sane size.
    function soFar(textSoFar) {
        return textSoFar.length <= SO_FAR_LIMIT ? textSoFar : textSoFar.slice(textSoFar.length - SO_FAR_LIMIT);
    }

    // The facts the chapter has already settled — its times, days, counts and
    // distances — as a prompt carries them. Every scene of the chapter is written
    // with them, so it keeps to the numbers that are already on the page rather
    // than inventing a second set beside them. See src/modules/settled-facts.js.
    function factsOf(app, chapter) {
        if (!window.SettledFacts || typeof window.SettledFacts.factsOf !== 'function') return '';
        try {
            return window.SettledFacts.factsOf(app, chapter);
        } catch (error) {
            return '';
        }
    }

    // What the scene just written has settled for good, read back out of its prose
    // and kept on the chapter, so the scenes after it keep to it. A reading that
    // fails costs the chapter nothing it did not already have.
    async function settle(app, chapter, prose, signal) {
        if (!window.SettledFacts || typeof window.SettledFacts.read !== 'function') return;
        try {
            await window.SettledFacts.read(app, chapter, prose, { signal });
        } catch (error) {
            if (signal && signal.aborted) throw error;
            console.warn('Could not read what the scene settled:', error);
        }
    }

    // Enough output tokens for a scene's worth of prose. Two tokens a word is
    // room to work in rather than a measurement: prose runs about 1.4, and the
    // rest is the model's own margin.
    function tokenBudget(sceneWords) {
        return Math.min(MAX_TOKENS, Math.max(600, Math.round(sceneWords * 2)));
    }

    // The words a scene is aimed at, and the room that comes with them: the share
    // the chapter's own reminder divides between its scenes, at the writer's dial.
    function sceneRoom(perSceneWords, scale) {
        return Math.max(1, Math.round(perSceneWords * roomScale(scale)));
    }

    // The share of the chapter's own length one of its scenes is worth: the length
    // the outline asks for, divided between the scenes the chapter is written in. A
    // chapter whose outline names no length is drafted a scene at a time, at the
    // app's own size for one (SCENE_WORDS).
    function sceneShare(targetWords, sceneCount) {
        return targetWords > 0
            ? Math.max(1, Math.round(targetWords / Math.max(1, sceneCount)))
            : SCENE_WORDS;
    }

    // The next room a scene is given when it runs out of the one it had: twice
    // the tokens, since the tokens are what the model actually runs out of, told
    // in words again the way tokenBudget tells them. Null when the app has
    // nothing more to give — a room already at the ceiling is not one there is
    // any point trying a scene again on.
    function nextRoom(room) {
        const tokens = Math.min(MAX_TOKENS, Math.round(room.tokens * ROOM_GROWTH));
        if (tokens <= room.tokens) return null;
        return { words: Math.round(tokens / 2), tokens };
    }

    /**
     * The rooms one scene is written in, in the order they are tried: the room the
     * writer's dial gives it, then twice that, and so on while the app has more to
     * give and tries left to spend. A scene that ends in the last of them ends in
     * every room the app has for it.
     * @param {number} perSceneWords - The share of the chapter the outline divides out
     * @param {number} scale - The dial beside the Draft button
     * @returns {{words: number, tokens: number}[]} - The rooms, the dial's first
     */
    function roomRounds(perSceneWords, scale) {
        const rounds = [];
        const first = sceneRoom(perSceneWords, scale);
        let room = { words: first, tokens: tokenBudget(first) };
        while (room && rounds.length < ROOM_ATTEMPTS) {
            rounds.push(room);
            room = nextRoom(room);
        }
        return rounds;
    }

    // Whether an answer went wrong in the one way more room answers: the model spent
    // the whole of the room it was given before it wrote a word, either because its
    // own clock ran out on the thinking (the provider said max_tokens) or because it
    // reasons in its own text and was still at it when it stopped. See noProseReason
    // in src/generation.js — a step that thinks shares one budget with its answer, so
    // a scene given a scene's worth of room for the answer has the thinking room on
    // top of it (THINKING_ROOM there) and can still out-think both. A model that
    // refused the request, or sent nothing back at all, is not a room to raise: it is
    // asked once and the writer is told.
    function ranOutOfRoom(error) {
        return !!error && (error.reason === 'room' || error.reason === 'thinking');
    }

    // The prompt history keeps what the model was asked, as a single beat does.
    async function remember(app, scene, beat, prompt) {
        try {
            await db.promptHistory.add({
                id: Date.now().toString() + '-' + Math.random().toString(36).slice(2, 9),
                projectId: app.currentProject.id,
                sceneId: scene.id,
                timestamp: new Date(),
                beat,
                prompt: prompt.asString()
            });
        } catch (error) {
            console.warn('Failed to save prompt history:', error);
        }
    }

    // The chapter as one piece of prose from the scenes up to a point, in the
    // order it tells them. Called as each scene lands, so the chapter box holds
    // the chapter so far rather than nothing until the last scene is written.
    function assembled(entries, upTo) {
        return entries.slice(0, upTo).map(entry => entry.text.trim()).filter(Boolean).join('\n\n');
    }

    // The chapter's own text, assembled from the scenes it was written from. It
    // is what the chapter box below the scene rows holds, and what the writer
    // edits from there on: the scenes keep their own prose either way.
    async function saveChapterText(app, chapter, value) {
        const held = text(value);
        if (!held || held === text(chapter.text)) return;
        chapter.text = held;
        const live = (app.chapters || []).find(item => item.id === chapter.id);
        if (live) live.text = held;
        try {
            await db.chapters.update(chapter.id, {
                text: held,
                modified: new Date(),
                updatedAt: Date.now()
            });
        } catch (error) {
            console.warn('Failed to save the chapter text:', error);
        }
    }

    /**
     * The prompt a draft would send to write one scene of a chapter, built the
     * way run() builds it: what the size line and the prompt preview show, so a
     * writer can read the prompt that goes out for the scene on screen.
     * @param {Object} app - Alpine app instance
     * @param {Object} chapter - The chapter the scene belongs to
     * @param {string} sceneId - The scene to build the prompt for
     * @param {Object} [fields] - The chapter's outline fields
     * @returns {Promise<Object|null>} - The prompt, or null when there is none
     */
    async function promptForScene(app, chapter, sceneId, fields) {
        if (!app || !chapter || !sceneId || !window.Generation) return null;
        const entries = await readScenes(app, chapter);
        const at = entries.findIndex(entry => entry.scene.id === sceneId);
        if (at === -1) return null;
        const before = entries.slice(0, at)
            .map(entry => entry.text.trim()).filter(Boolean).join('\n\n');
        // The chapter's plan, from the outline: what the panel is showing, else what
        // the chapter itself holds.
        const chapterFields = fields && Object.keys(fields).length ? fields : (chapter.fields || {});
        // The length the draft would ask this scene for, built the way run() builds
        // it: its share of the chapter's own length. The preview is of the prompt the
        // draft would send, so it carries the same length line the draft sends.
        const chapterWords = csv ? csv.wordTargetIn(chapterFields) : 0;
        const asked = sceneShare(chapterWords, entries.length);
        return window.Generation.buildBeatPrompt(app, beatOf(entries[at].scene), '', false, {
            chapterSoFar: soFar(before),
            // The length this scene is asked for, and the length the chapter it
            // belongs to was planned at. See SCENE_LENGTH_ASK.
            sceneWords: asked,
            chapterWords,
            // The facts the chapter has already settled, which this scene has to
            // keep to. See src/modules/settled-facts.js.
            settledFacts: factsOf(app, chapter),
            // The chapter draft is its own feature, with its own provider and
            // model, so its prompts follow that model's window.
            task: 'drafting',
            chapter,
            chapterFields
        });
    }

    /**
     * Write the chapter's prose from its scenes, one scene at a time.
     * @param {Object} app - Alpine app instance
     * @param {Object} chapter - The chapter to draft
     * @param {{ fields?: Object, roomScale?: number }} [options] - The chapter's
     *  outline fields, and the share of a scene's share of the chapter it is given
     *  room for (the dial beside the Draft button; see ROOM_SCALES)
     * @returns {Promise<string>} - What happened, for tests
     */
    async function run(app, chapter, options = {}) {
        if (!app || !chapter || app.chapterDraftBusy || !app.currentProject) return '';
        if (!window.Generation || !window.Save || typeof window.Save.writeSceneText !== 'function') return '';
        if (chapter.projectId && chapter.projectId !== app.currentProject.id) return '';

        const title = text(chapter.title) || 'this chapter';
        const before = plan(chapter, options.fields);
        if (!before.total) {
            setStatus(app, 'This chapter has no scenes yet. Use Generate scenes first.', 'error');
            return '';
        }
        if (!before.write.length) {
            setStatus(app, `Every one of the ${before.total} scenes already has prose.`, 'info', 6000);
            return '';
        }
        if (app.aiStatus !== 'ready') {
            setStatus(app, 'AI is not configured yet', 'error');
            return '';
        }

        const controller = new AbortController();
        const { signal } = controller;
        active.set(app.instanceKey || app, controller);
        app.chapterDraftBusy = true;
        app.chapterDraftSceneId = '';
        let done = 0;
        setStatus(app, `Reading the scenes of "${title}"…`);
        try {
            // Land any prose the writer just typed first: the draft reads what is
            // really on the page, and does not write over unsaved work.
            await window.Save.flush(app);
            signal.throwIfAborted();

            const entries = await readScenes(app, chapter);
            const write = entries.filter(entry => !entry.text.trim() || !!entry.scene.stoppedShort);
            if (!write.length) {
                setStatus(app, `Every one of the ${entries.length} scenes already has prose.`, 'info', 6000);
                return '';
            }
            const perScene = sceneShare(before.targetWords, entries.length);
            // The rooms a scene is written in, in the order they are tried: the
            // share the chapter's own reminder divides between its scenes, at the
            // dial beside the Draft button, and twice as much again for a scene
            // that runs out of it. See roomRounds. The dial is what the room is:
            // the length a scene is asked for is the outline's share itself, so a
            // draft given more room still writes the chapter its outline asked for
            // (see the note at the head of this file).
            const scale = roomScale(options.roomScale === undefined ? app.chapterSceneRoom : options.roomScale);
            const rounds = roomRounds(perScene, scale);
            // The chapter's plan, from the outline: what the panel is showing, else
            // what the chapter itself holds. Every scene is written to it.
            const chapterFields = options.fields && Object.keys(options.fields).length
                ? options.fields
                : (chapter.fields || {});

            // A chapter part-written by hand holds facts this draft has not read
            // yet, and the first scene it writes has to keep to them: they are read
            // from the prose the draft is leaving alone, once, before it starts.
            // A chapter it has already drafted holds them, and they ride with every
            // scene from here (see factsOf above).
            if (window.SettledFacts && !text(chapter.facts)) {
                const held = entries.filter(entry => entry.text.trim() && !entry.scene.stoppedShort)
                    .map(entry => text(entry.text)).join('\n\n');
                if (held) {
                    setStatus(app, `Reading what "${title}" has settled…`);
                    await settle(app, chapter, held, signal);
                    signal.throwIfAborted();
                }
            }

            let written = '';
            let position = 0;
            // The scenes the model stopped short of the end of, by title, so the
            // writer is told which ones are not finished rather than finding them.
            const stopped = [];
            // The scenes that ran out of their room and were written again for it,
            // so the room the app gave them is said rather than being something the
            // writer works out from what the draft cost.
            const roomy = [];
            // The chapter's own text is the page a chapter draft writes to, so the
            // pane holds the chapter rather than following one scene at a time: the
            // chapter comes together in one window, and no scene's editor replaces
            // the chapter with the scene it is writing.
            if (typeof app.showChapter === 'function') app.showChapter(chapter.id);
            for (const entry of entries) {
                signal.throwIfAborted();
                position++;
                if (entry.text.trim() && !entry.scene.stoppedShort) {
                    // A scene that already holds prose still counts as part of the
                    // chapter the next scene has to keep the thread of. One the draft
                    // stopped short of is written again, so its old prose is left out
                    // of the chapter the next scene reads.
                    written += (written ? '\n\n' : '') + entry.text.trim();
                    continue;
                }
                const beat = beatOf(entry.scene);
                const sceneTitle = text(entry.scene.title) || 'an untitled scene';
                app.chapterDraftSceneId = entry.scene.id;
                // The scene is written in the room the dial gives it. One that runs
                // out of that room is written again right here with twice as much,
                // rather than being left half written for the writer to notice and
                // set going again: the room is the app's to give, and the writer
                // asked for the chapter rather than for one scene of it. Only the
                // room is written again for — an answer cut off from outside would
                // only be cut off again — and a room that could not be raised is not
                // tried at all (see roomRounds).
                let kept = null;
                let prompt = null;
                let tries = 0;
                let lastRoom = rounds[0];
                // The answer that came back with nothing at all in it, if one did: by
                // the end of the ladder it is what says whether the app had room left
                // to give the scene or gave it everything it has.
                let nothing = null;
                for (const room of rounds) {
                    tries++;
                    lastRoom = room;
                    setStatus(app, tries === 1
                        ? `Writing "${title}"… scene ${done + 1} of ${write.length} ` +
                            `(${wordCount(perScene)} words each)`
                        : `"${sceneTitle}" ran out of its room: writing it again with room for ` +
                            `${wordCount(room.words)} words…`);
                    prompt = await window.Generation.buildBeatPrompt(app, beat, '', false, {
                        chapterSoFar: soFar(written),
                        // The length this scene is asked for, and the length the chapter
                        // it belongs to was planned at: the app's own line in the prompt,
                        // and the number the status line above names (see
                        // SCENE_LENGTH_ASK in src/modules/instructions.js).
                        sceneWords: perScene,
                        chapterWords: before.targetWords,
                        // The facts the chapter has already settled, so this scene
                        // keeps to the times, days and counts that are on the page
                        // rather than inventing a second set beside them.
                        settledFacts: factsOf(app, chapter),
                        // The chapter draft is its own feature, with its own provider and
                        // model, so its prompts follow that model's window.
                        task: 'drafting',
                        // The chapter's plan from the bible, so every scene it writes
                        // serves what the outline gave this chapter.
                        chapter,
                        chapterFields
                    });
                    signal.throwIfAborted();

                    let got = '';
                    let answer = null;
                    try {
                        answer = await window.Generation.streamGeneration(prompt, token => {
                            signal.throwIfAborted();
                            got += token;
                        }, app, { signal, task: 'drafting', maxTokens: room.tokens });
                    } catch (error) {
                        // A scene the model thought the whole of away wrote nothing at
                        // all: it ran out of the room before it reached the prose, which
                        // is the room the app gave it rather than the writer's doing
                        // (see ranOutOfRoom). The room is the app's to give, so the scene
                        // is written again in the next of them, the way one that stopped
                        // short of its end is, and the writer is told the app gave it more
                        // rather than losing the chapter to it. Anything else — a model
                        // that refused the request, or one that sent nothing back — is
                        // not a room to raise: it goes out of run() with its own words.
                        if (!ranOutOfRoom(error)) throw error;
                        nothing = error;
                        continue;
                    }
                    signal.throwIfAborted();
                    // An answer that says nothing is not worth the room the one
                    // before it was given, so the scene keeps that one instead.
                    if (!got.trim()) break;
                    const short = !!(answer && answer.truncated);
                    kept = { text: got, short, because: short ? text(answer.stoppedBecause) : '' };
                    if (!short || kept.because !== 'room') break;
                }
                if (!kept) {
                    // Nothing was written for this scene in any of the rooms the app
                    // has. A model that spent them all thinking is the writer's to know
                    // about, so the scene is named with the two things that would give
                    // it more room rather than with the provider's own sentence about a
                    // Max Length this draft never asked with: what a draft's scenes are
                    // given is the dial beside the Draft button and the length the
                    // chapter's own reminder asks for.
                    if (nothing) {
                        throw new Error(`The model ran out of the room it was given before it wrote ` +
                            `anything for "${sceneTitle}": the app gave it every room it has for a scene, ` +
                            `the last of them ${wordCount(lastRoom.words)} words' worth. Give each scene more ` +
                            `room under the Draft button, or give the chapter a longer length.`);
                    }
                    throw new Error(`The model returned no prose for "${entry.scene.title}".`);
                }
                // An answer that stopped before its own end is kept rather than
                // thrown away, and the scene is marked: what it holds is not a
                // finished scene, so the writer is told, and the next draft writes
                // it again instead of counting it as done. Why it stopped is kept
                // with the mark, since the two are the writer's to tell apart: a
                // scene that ran out of its room wants more room, and one whose
                // stream was cut off wants the draft run again (see readResponse in
                // src/generation.js). Whether the app had more room to give it is
                // kept too, since that is what says whether the advice is to raise
                // the dial or to give the chapter more length.
                const prose = kept.text;
                const stoppedShort = kept.short;
                const because = kept.because;
                const atTop = !nextRoom(lastRoom);
                await window.Save.writeSceneText(app, entry.scene, prose.trim(), { stoppedShort, because });
                flashWritten(app);
                await remember(app, entry.scene, beat, prompt);
                entry.text = prose.trim();
                written += (written ? '\n\n' : '') + entry.text;
                done++;
                if (tries > 1) roomy.push(sceneTitle);
                if (stoppedShort) {
                    stopped.push({ title: sceneTitle, because, atTop });
                }
                // The chapter box takes what the chapter is now, scene by scene, so
                // the chapter comes together in one place as it is written rather
                // than appearing whole at the end or leaving only the last scene on
                // the page. A draft the writer stops keeps what it got this far.
                await saveChapterText(app, chapter, assembled(entries, position));
                // What the scene has settled for good is read back out of it and
                // kept on the chapter, so the scenes written after it keep to the
                // same times, days and counts. A stopped draft stops reading too:
                // the writer can read and correct the list in the chapter panel
                // whenever they like. See src/modules/settled-facts.js.
                setStatus(app, `Noting what scene ${done} of ${write.length} settled…`);
                await settle(app, chapter, entry.text, signal);
                signal.throwIfAborted();
                const phrase = shortPhrase(because);
                setStatus(app, stoppedShort
                    ? `Wrote scene ${done} of ${write.length} in "${title}", ` +
                        (phrase || 'which stopped short of its end')
                    : `Wrote scene ${done} of ${write.length} in "${title}"`,
                stoppedShort ? 'warning' : 'info');
            }

            // The chapter as one piece of prose, from the scenes it was written
            // from, in the order it tells them: this takes in the scenes after the
            // last one written, which already held prose of their own.
            await saveChapterText(app, chapter, assembled(entries, entries.length));

            // Which scenes stopped short, and why each one did: the writer is told
            // the difference, because the two reasons take different things from
            // them. A scene that ran out of its room wants more room; one whose
            // answer was cut off wants no more than the draft run again.
            const named = stopped.map(item => {
                const phrase = shortPhrase(item.because);
                return phrase ? `${item.title}, ${phrase}` : item.title;
            }).join('; ');
            // A scene the app wrote again for its room is said, since that draft
            // took longer and cost more than one scene's worth of tokens for it, and
            // it is the app's doing rather than the writer's.
            const again = roomy.length
                ? `${count(roomy.length, 'scene', 'scenes')} written again with more room`
                : '';
            const detail = [again, stopped.length
                ? `${stopped.length} stopped short of the end (${named})` : ''].filter(Boolean).join(', and ');
            // What the writer can do about a scene that stopped for room, which
            // depends on what the app had left to give it: a scene whose last room
            // was still short of the ceiling is one a higher dial helps, and one
            // already given everything the app hands out for a single answer is not.
            const roomed = stopped.filter(item => item.because === 'room');
            const top = ROOM_SCALES[ROOM_SCALES.length - 1];
            const advice = roomed.length
                ? (roomed.some(item => !item.atTop) && scale < top
                    ? 'Give each scene more room under the Draft button, then Generate Chapter again to write them.'
                    : 'A scene cannot be given more room than that: give the chapter a longer length, or finish the scene by hand.')
                : stopped.length ? 'Generate Chapter again to write them.' : '';
            const message = `Wrote ${count(done, 'scene', 'scenes')} in "${title}"`
                + (detail ? `: ${detail}.` : '')
                + (advice ? ` ${advice}` : '');
            const tone = stopped.length ? 'warning' : 'success';
            const hold = stopped.length ? 14000 : 8000;
            setStatus(app, message, tone, hold);
            if (window.OutlineManager) window.OutlineManager.setNotice(app, message, tone, hold);
            return message;
        } catch (error) {
            if (!signal.aborted) {
                console.error('Chapter draft failed:', error);
                setStatus(app, error.message || 'The draft failed', 'error');
            } else {
                setStatus(app, done
                    ? `Draft cancelled after ${count(done, 'scene', 'scenes')}`
                    : 'Draft cancelled', 'info', 5000);
            }
            return '';
        } finally {
            active.delete(app.instanceKey || app);
            app.chapterDraftBusy = false;
            app.chapterDraftSceneId = '';
        }
    }

    function cancel(app) {
        active.get(app.instanceKey || app)?.abort();
    }

    const ChapterDraft = {
        plan, beatOf, run, cancel, promptForScene, SCENE_WORDS,
        // The dial beside the Draft button: the shares it offers, the share a
        // value means, the room a scene comes to at one of them, the rooms a
        // scene that runs out of its own is written in again, and whether a
        // failure is one more room would answer.
        ROOM_SCALES, roomScale, sceneRoom, tokenBudget, roomRounds, ranOutOfRoom
    };

    window.ChapterDraft = ChapterDraft;

    // Expose test helpers
    window.__test = window.__test || {};
    window.__test.ChapterDraft = ChapterDraft;
})();
