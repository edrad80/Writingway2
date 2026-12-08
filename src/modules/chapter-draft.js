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
// many scenes it will write and roughly how many words that is.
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
        const perSceneWords = targetWords > 0
            ? Math.max(1, Math.round(targetWords / scenes.length))
            : SCENE_WORDS;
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
        return window.Generation.buildBeatPrompt(app, beatOf(entries[at].scene), '', false, {
            chapterSoFar: soFar(before),
            // The chapter draft is its own feature, with its own provider and
            // model, so its prompts follow that model's window.
            task: 'drafting',
            chapter,
            chapterFields: fields && Object.keys(fields).length ? fields : (chapter.fields || {})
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
            const perScene = before.targetWords > 0
                ? Math.max(1, Math.round(before.targetWords / entries.length))
                : SCENE_WORDS;
            // The room each scene is given: the share the chapter's own reminder
            // divides between its scenes, at the dial beside the Draft button. A
            // scene that runs out of its room is the writer's to give more to, and
            // that dial is where they give it.
            const scale = roomScale(options.roomScale === undefined ? app.chapterSceneRoom : options.roomScale);
            const roomWords = sceneRoom(perScene, scale);
            // The chapter's plan, from the outline: what the panel is showing, else
            // what the chapter itself holds. Every scene is written to it.
            const chapterFields = options.fields && Object.keys(options.fields).length
                ? options.fields
                : (chapter.fields || {});

            let written = '';
            let position = 0;
            // The scenes the model stopped short of the end of, by title, so the
            // writer is told which ones are not finished rather than finding them.
            const stopped = [];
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
                app.chapterDraftSceneId = entry.scene.id;
                setStatus(app, `Writing "${title}"… scene ${done + 1} of ${write.length} ` +
                    `(${wordCount(roomWords)} words each)`);
                const prompt = await window.Generation.buildBeatPrompt(app, beat, '', false, {
                    chapterSoFar: soFar(written),
                    // The chapter draft is its own feature, with its own provider and
                    // model, so its prompts follow that model's window.
                    task: 'drafting',
                    // The chapter's plan from the bible, so every scene it writes
                    // serves what the outline gave this chapter.
                    chapter,
                    chapterFields
                });
                signal.throwIfAborted();

                let prose = '';
                const answer = await window.Generation.streamGeneration(prompt, token => {
                    signal.throwIfAborted();
                    prose += token;
                }, app, { signal, task: 'drafting', maxTokens: tokenBudget(roomWords) });
                signal.throwIfAborted();
                if (!prose.trim()) throw new Error(`The model returned no prose for "${entry.scene.title}".`);
                // An answer that stopped before its own end is kept rather than
                // thrown away, and the scene is marked: what it holds is not a
                // finished scene, so the writer is told, and the next draft writes
                // it again instead of counting it as done. Why it stopped is kept
                // with the mark, since the two are the writer's to tell apart: a
                // scene that ran out of its room wants more room, which is theirs
                // to give, and one whose stream was cut off wants the draft run
                // again (see readResponse in src/generation.js).
                const stoppedShort = !!(answer && answer.truncated);
                const because = stoppedShort ? text(answer.stoppedBecause) : '';

                await window.Save.writeSceneText(app, entry.scene, prose.trim(), { stoppedShort, because });
                flashWritten(app);
                await remember(app, entry.scene, beat, prompt);
                entry.text = prose.trim();
                written += (written ? '\n\n' : '') + entry.text;
                done++;
                if (stoppedShort) {
                    stopped.push({
                        title: text(entry.scene.title) || 'an untitled scene', because
                    });
                }
                // The chapter box takes what the chapter is now, scene by scene, so
                // the chapter comes together in one place as it is written rather
                // than appearing whole at the end or leaving only the last scene on
                // the page. A draft the writer stops keeps what it got this far.
                await saveChapterText(app, chapter, assembled(entries, position));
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
            // them. A scene that ran out of its room wants more room, which the
            // dial beside the Draft button gives it; one whose answer was cut off
            // wants no more than the draft run again.
            const named = stopped.map(item => {
                const phrase = shortPhrase(item.because);
                return phrase ? `${item.title}, ${phrase}` : item.title;
            }).join('; ');
            const advice = stopped.some(item => item.because === 'room')
                ? 'Give each scene more room under the Draft button, then Generate Chapter again to write them.'
                : 'Generate Chapter again to write them.';
            const message = stopped.length
                ? `Wrote ${count(done, 'scene', 'scenes')} in "${title}": ` +
                    `${stopped.length} stopped short of the end (${named}). ${advice}`
                : `Wrote ${count(done, 'scene', 'scenes')} in "${title}"`;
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
        // value means, and the room a scene comes to at one of them.
        ROOM_SCALES, roomScale, sceneRoom, tokenBudget
    };

    window.ChapterDraft = ChapterDraft;

    // Expose test helpers
    window.__test = window.__test || {};
    window.__test.ChapterDraft = ChapterDraft;
})();
