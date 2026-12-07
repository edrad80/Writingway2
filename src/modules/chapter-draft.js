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

    // The scene a draft has just written glows in the editor for a moment, so the
    // prose that just arrived on the page is what the eye lands on. Only the scene
    // on screen: a draft walks the scenes, and every one of them is shown in turn.
    let highlightTimer = null;
    function flashWritten(app, scene) {
        if (!app.currentScene || app.currentScene.id !== scene.id) return;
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
        // empty scenes around it.
        const write = scenes.filter(scene => !(scene.wordCount > 0));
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

    // Enough output tokens for a scene's worth of prose.
    function tokenBudget(sceneWords) {
        return Math.min(MAX_TOKENS, Math.max(600, Math.round(sceneWords * 2)));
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

    // Keep the chapter's own text in view while a draft fills it. With a plan of
    // several scenes the box sits under them in the strip, and a chapter that grows
    // where the writer cannot see it is no better than one that arrives at the end.
    // Scrolled by the box's own overflow rather than the page, so nothing else moves.
    function showChapterText() {
        const body = document.querySelector('.chapter-scene-strip-body');
        const box = document.querySelector('.chapter-text');
        if (!body || !box) return;
        const room = body.getBoundingClientRect();
        const held = box.getBoundingClientRect();
        if (held.bottom > room.bottom) body.scrollTop += held.bottom - room.bottom + 8;
    }

    // The chapter's own text, assembled from the scenes it was written from. It
    // is what the chapter box under the scene rows holds, and what the writer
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
        const chapterPlan = plan(chapter, fields);
        const perScene = chapterPlan.targetWords > 0 && entries.length
            ? Math.max(1, Math.round(chapterPlan.targetWords / entries.length))
            : SCENE_WORDS;
        const before = entries.slice(0, at)
            .map(entry => entry.text.trim()).filter(Boolean).join('\n\n');
        return window.Generation.buildBeatPrompt(app, beatOf(entries[at].scene), '', false, {
            chapterSoFar: soFar(before),
            wordTarget: perScene,
            // The chapter draft is its own feature, with its own provider and
            // model, so its prompts follow that model's window.
            task: 'drafting',
            scenePosition: { index: at + 1, total: entries.length },
            chapterTitle: text(chapter.title) || 'this chapter',
            chapter,
            chapterFields: fields && Object.keys(fields).length ? fields : (chapter.fields || {})
        });
    }

    /**
     * Write the chapter's prose from its scenes, one scene at a time.
     * @param {Object} app - Alpine app instance
     * @param {Object} chapter - The chapter to draft
     * @param {{ fields?: Object }} [options] - The chapter's outline fields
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
            const write = entries.filter(entry => !entry.text.trim());
            if (!write.length) {
                setStatus(app, `Every one of the ${entries.length} scenes already has prose.`, 'info', 6000);
                return '';
            }
            const perScene = before.targetWords > 0
                ? Math.max(1, Math.round(before.targetWords / entries.length))
                : SCENE_WORDS;
            // The chapter's plan, from the outline: what the panel is showing, else
            // what the chapter itself holds. Every scene is written to it.
            const chapterFields = options.fields && Object.keys(options.fields).length
                ? options.fields
                : (chapter.fields || {});

            let written = '';
            let position = 0;
            for (const entry of entries) {
                signal.throwIfAborted();
                position++;
                if (entry.text.trim()) {
                    // A scene that already holds prose still counts as part of the
                    // chapter the next scene has to keep the thread of.
                    written += (written ? '\n\n' : '') + entry.text.trim();
                    continue;
                }
                const beat = beatOf(entry.scene);
                app.chapterDraftSceneId = entry.scene.id;
                // The editor follows the scene being written, so the chapter reads
                // itself onto the page as it is drafted.
                if (typeof app.loadScene === 'function') await app.loadScene(entry.scene.id);
                setStatus(app, `Writing "${title}"… scene ${done + 1} of ${write.length} (${wordCount(perScene)} words)`);
                const prompt = await window.Generation.buildBeatPrompt(app, beat, '', false, {
                    chapterSoFar: soFar(written),
                    wordTarget: perScene,
                    // The chapter draft is its own feature, with its own provider and
                    // model, so its prompts follow that model's window.
                    task: 'drafting',
                    // Which scene of the chapter this is, so the prompt can say that
                    // the chapter is not finished here.
                    scenePosition: { index: position, total: entries.length },
                    chapterTitle: title,
                    // The chapter's plan from the bible, so every scene it writes
                    // serves what the outline gave this chapter.
                    chapter,
                    chapterFields
                });
                signal.throwIfAborted();

                let prose = '';
                await window.Generation.streamGeneration(prompt, token => {
                    signal.throwIfAborted();
                    prose += token;
                }, app, { signal, task: 'drafting', maxTokens: tokenBudget(perScene) });
                signal.throwIfAborted();
                if (!prose.trim()) throw new Error(`The model returned no prose for "${entry.scene.title}".`);

                await window.Save.writeSceneText(app, entry.scene, prose.trim());
                flashWritten(app, entry.scene);
                await remember(app, entry.scene, beat, prompt);
                entry.text = prose.trim();
                written += (written ? '\n\n' : '') + entry.text;
                done++;
                // The chapter box takes what the chapter is now, scene by scene, so
                // the chapter comes together in one place as it is written rather
                // than appearing whole at the end or leaving only the last scene on
                // the page. A draft the writer stops keeps what it got this far.
                await saveChapterText(app, chapter, assembled(entries, position));
                showChapterText();
                setStatus(app, `Wrote scene ${done} of ${write.length} in "${title}"`, 'info');
            }

            // The chapter as one piece of prose, from the scenes it was written
            // from, in the order it tells them: this takes in the scenes after the
            // last one written, which already held prose of their own.
            await saveChapterText(app, chapter, assembled(entries, entries.length));
            showChapterText();

            const message = `Wrote ${count(done, 'scene', 'scenes')} in "${title}"`;
            setStatus(app, message, 'success', 8000);
            if (window.OutlineManager) window.OutlineManager.setNotice(app, message, 'success', 8000);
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

    const ChapterDraft = { plan, beatOf, run, cancel, promptForScene, SCENE_WORDS };

    window.ChapterDraft = ChapterDraft;

    // Expose test helpers
    window.__test = window.__test || {};
    window.__test.ChapterDraft = ChapterDraft;
})();
