// Scene Planner: the scenes a chapter is written as, decided by the model rather
// than by a beat per line. It reads what the story has settled (the story bible),
// the chapter's own plan, and the chapter before it, asks how many scenes this
// chapter needs and what happens in each, and lands them on the chapter the way
// an outline's scenes are landed: in order, with the chapter's POV and tense, and
// with the beats and the scene titles written back onto the chapter's outline.
//
// The wording it sends lives in src/modules/instructions.js, with the rest of the
// app's own instructions. The count is the model's to decide, so nothing here
// asks for a number.
(function () {
    const instr = () => window.Instructions || {};
    const text = value => String(value === undefined || value === null ? '' : value).trim();
    const byOrder = (one, other) => (one.order || 0) - (other.order || 0);
    const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

    // A runaway answer is cut here rather than landing hundreds of scenes.
    const MAX_SCENES = 24;
    // How much of the chapter before this one is carried, from its end: what the
    // next chapter follows on from is where the last one left the story.
    const BEFORE_TAIL = 1500;
    // Room for the JSON alone. This step is asked for without the model's thinking
    // first (see AI_TASKS in src/modules/ai-settings.js), so the whole of this is
    // the answer: a chapter's scenes are a few hundred words of JSON, and a long
    // chapter's are more.
    const MAX_TOKENS = 2000;

    let statusTimer = null;
    const active = new WeakMap();

    // The line in the chapter strip that says what the planner is doing.
    function setStatus(app, message, tone = '', clearAfter = 0) {
        app.scenePlanStatus = message;
        app.scenePlanTone = tone;
        clearTimeout(statusTimer);
        statusTimer = null;
        if (clearAfter) {
            statusTimer = setTimeout(() => { app.scenePlanStatus = ''; }, clearAfter);
        }
    }

    // The scenes the chapter holds right now, read from the chapter list the app
    // is showing. A chapter's scenes come with it, so this needs no query.
    function heldScenes(chapter) {
        return ((chapter && chapter.scenes) || []).slice().sort(byOrder);
    }

    // The chapter's plan, as the prompt carries it: the writer's own outline text,
    // in whatever shape they left it (beats, or a braindump), then the chapter's
    // other plan boxes. A writer's plan shapes a first set of scenes; on a
    // regeneration that text is the previous run's own answer, and handing it back
    // would return the same scenes, so the chapter's other boxes go on their own.
    function planBlock(fields, regenerate) {
        const csv = window.OutlineCsv;
        if (!csv || typeof csv.planText !== 'function') return '';
        const block = csv.planText(fields || {}, regenerate ? '' : undefined);
        if (!block) return '';
        return `${instr().SCENES_PLAN_LABEL || "THE CHAPTER'S PLAN:"}\n${block}`;
    }

    // What the chapter before this one left behind: its summary when it has one,
    // and the tail of its prose. The plan of the scenes to come follows on from it.
    async function previousChapterText(app, chapter) {
        const chapters = (app.chapters || []).slice().sort(byOrder);
        const at = chapters.findIndex(item => item.id === chapter.id);
        const before = at > 0 ? chapters[at - 1] : null;
        if (!before) return '';
        const pieces = [];
        const summary = text(before.summary);
        if (summary) pieces.push(summary);
        try {
            const rows = await db.scenes.where('projectId').equals(chapter.projectId).toArray();
            const mine = rows.filter(scene => scene.chapterId === before.id).sort(byOrder);
            const prose = [];
            for (const scene of mine) {
                const content = await db.content.get(scene.id);
                const held = text(content && content.text);
                if (held) prose.push(held);
            }
            const all = prose.join('\n\n');
            if (all) {
                pieces.push('THE END OF IT:\n' +
                    (all.length > BEFORE_TAIL ? all.slice(all.length - BEFORE_TAIL) : all));
            }
        } catch (error) {
            // A chapter that cannot be read is simply left out of the prompt.
        }
        if (!pieces.length) return '';
        const label = typeof instr().SCENES_BEFORE_LABEL === 'function'
            ? instr().SCENES_BEFORE_LABEL(text(before.title) || 'untitled')
            : 'THE CHAPTER BEFORE THIS ONE:';
        return `${label}\n\n${pieces.join('\n\n')}`;
    }

    /**
     * The messages that ask for a chapter's scenes.
     * @param {Object} app - Alpine app instance
     * @param {Object} chapter
     * @param {Object} [fields] - The chapter's outline fields, when the panel holds
     *  edits the chapter itself has not saved
     * @param {boolean} [regenerate] - The chapter already holds scenes, so its
     *  beats are the previous run's answer
     * @returns {Promise<{role: string, content: string}[]>}
     */
    async function buildPrompt(app, chapter, fields, regenerate = false) {
        const rules = (instr().SCENES_RULES || []).map(rule => `- ${rule}`).join('\n');
        const system = [instr().SCENES_SYSTEM, rules, instr().SCENES_SHAPE]
            .filter(Boolean).join('\n\n');
        const parts = [];
        // The story's settled facts: the cast and the world. The chapter's own
        // plan follows, in the form the outline writes it.
        const bible = window.StoryBible && typeof window.StoryBible.promptText === 'function'
            ? await window.StoryBible.promptText(app, { plan: false })
            : '';
        if (bible) parts.push(bible);
        const before = await previousChapterText(app, chapter);
        if (before) parts.push(before);
        const plan = planBlock(fields, regenerate);
        if (plan) parts.push(plan);
        const ask = typeof instr().scenesAsk === 'function'
            ? instr().scenesAsk(text(chapter.title) || 'this chapter')
            : `Break "${text(chapter.title) || 'this chapter'}" into the scenes it is written as.`;
        parts.push(ask);
        // The shape again, after the question: the rules the model read first are a
        // long way back by the time it answers, and the last thing it reads is what
        // its answer tends to look like.
        const shape = instr().SCENES_SHAPE;
        if (shape) parts.push(shape);
        return [
            { role: 'system', content: system },
            { role: 'user', content: parts.join('\n\n') }
        ];
    }

    // A scene's title from its beat, when the answer forgot to name one
    function leadWords(beat) {
        const words = text(beat).replace(/\s+/g, ' ').split(' ');
        return words.slice(0, 6).join(' ').replace(/[,.;:]+$/, '');
    }

    // One entry of an answer read as a scene: the object the prompt asks for, or
    // the bare string a model sometimes writes in its place. Anything that names
    // neither a title nor a beat is not a scene and is left out.
    function sceneFrom(item) {
        if (typeof item === 'string') {
            const title = text(item);
            return title ? { title, beat: '' } : null;
        }
        if (!item || typeof item !== 'object') return null;
        const beat = text(item.beat || item.summary || item.scene || item.text || item.description);
        const said = text(item.title || item.name) || leadWords(beat);
        if (!said) return null;
        return { title: said, beat };
    }

    // Every complete `{...}` in a piece of text, innermost first. This is how a
    // half-written answer is read: a stream can be cut before the closing bracket
    // (the provider's connection, the token budget), and each scene object that
    // did finish is still a scene the writer asked for.
    function objectsIn(source) {
        const pieces = [];
        const starts = [];
        let quoted = false;
        let escaped = false;
        for (let index = 0; index < source.length; index++) {
            const character = source[index];
            if (quoted) {
                if (escaped) escaped = false;
                else if (character === '\\') escaped = true;
                else if (character === '"') quoted = false;
                continue;
            }
            if (character === '"') quoted = true;
            else if (character === '{') starts.push(index);
            else if (character === '}' && starts.length) {
                pieces.push(source.slice(starts.pop(), index + 1));
            }
        }
        return pieces;
    }

    /**
     * The scenes in an answer: the JSON the prompt asked for, read as loosely as
     * it can be while still being scenes. Anything that is not a scene is left
     * out, and the answer is cut at MAX_SCENES.
     * @param {string} answer
     * @returns {{ title: string, beat: string }[]}
     */
    function readScenes(answer) {
        const raw = String(answer || '').replace(/```(?:json)?/gi, '');
        // The answer is asked for as an object around the list, but a model that
        // answers with the list alone is read the same way: the first enclosure
        // that holds JSON wins.
        let parsed = null;
        for (const [open, close] of [['{', '}'], ['[', ']']]) {
            const start = raw.indexOf(open);
            const end = raw.lastIndexOf(close);
            if (start === -1 || end <= start) continue;
            try {
                const candidate = JSON.parse(raw.slice(start, end + 1));
                if (candidate && typeof candidate === 'object') {
                    parsed = candidate;
                    break;
                }
            } catch (error) {
                // Not this shape: try the next one.
            }
        }
        const list = Array.isArray(parsed) ? parsed
            : (parsed && Array.isArray(parsed.scenes) ? parsed.scenes : null);
        const scenes = [];
        for (const item of list || []) {
            const scene = sceneFrom(item);
            if (scene) scenes.push(scene);
            if (scenes.length >= MAX_SCENES) break;
        }
        if (scenes.length) return scenes;
        // The answer held no JSON that read as a whole: the model wrote prose
        // around it, or the answer was cut before the closing bracket. The scene
        // objects it did finish are read one by one.
        for (const piece of objectsIn(raw)) {
            let item = null;
            try {
                item = JSON.parse(piece);
            } catch (error) {
                continue;
            }
            const scene = sceneFrom(item);
            if (scene) scenes.push(scene);
            if (scenes.length >= MAX_SCENES) break;
        }
        return scenes;
    }

    // Why an answer held no scenes, in words the writer can act on: the three
    // ways it happens want different things done about them.
    function noScenesMessage(answer, finishReason) {
        const said = String(answer || '');
        if (/"scenes"\s*:\s*\[\s*\]/.test(said)) {
            return 'The model found nothing in this chapter to plan. Give the chapter a plan, ' +
                'then try again.';
        }
        const opened = (said.match(/{/g) || []).length;
        const closed = (said.match(/}/g) || []).length;
        if (finishReason === 'length' || opened > closed) {
            return 'The model ran out of room before it named the scenes. Try again, or pick a ' +
                'model for Scene planning that answers without thinking first, in AI Settings.';
        }
        return 'The model answered with notes rather than scenes. Try again.';
    }

    // The scenes a chapter held, dropped with the prose written in them: a
    // regeneration replaces the plan rather than adding a second one to it.
    async function dropScenes(app, chapter, scenes) {
        const ids = new Set(scenes.map(scene => scene.id));
        for (const id of ids) {
            await db.scenes.delete(id);
            await db.content.delete(id);
        }
        if (app.currentScene && ids.has(app.currentScene.id)) app.currentScene = null;
        if (app.chapterDraftSceneId && ids.has(app.chapterDraftSceneId)) app.chapterDraftSceneId = '';
    }

    /**
     * Decide a chapter's scenes and land them on it.
     * @param {Object} app - Alpine app instance
     * @param {Object} chapter
     * @param {{ fields?: Object }} [options] - The chapter's outline fields, when
     *  the panel holds edits the chapter itself has not saved
     * @returns {Promise<string>} - What happened, for tests
     */
    async function run(app, chapter, options = {}) {
        if (!app || !chapter || app.chapterScenesBusy || !app.currentProject) return '';
        if (!window.Generation || !window.OutlineManager
            || typeof window.OutlineManager.landScenes !== 'function') return '';
        const title = text(chapter.title) || 'this chapter';
        if (app.aiStatus !== 'ready') {
            setStatus(app, 'Add an API key in AI Settings to plan the scenes', 'error');
            return '';
        }

        const held = heldScenes(chapter);
        if (held.length) {
            const words = held.reduce((total, scene) => total + (Number(scene.wordCount) || 0), 0);
            const prose = words ? ` The ${words.toLocaleString('en-US')} words written in them go too` : '';
            const ask = `Replace the ${count(held.length, 'scene', 'scenes')} of "${title}" with ` +
                `scenes planned from the story bible?${prose}.`;
            if (!window.confirm(ask)) return '';
        }

        const controller = new AbortController();
        const { signal } = controller;
        active.set(app.instanceKey || app, controller);
        app.chapterScenesBusy = true;
        try {
            // Whatever the writer has just typed is saved before the plan is
            // asked for, so the prompt reads what is really on the page.
            if (window.Save && typeof window.Save.flush === 'function') await window.Save.flush(app);
            signal.throwIfAborted();

            const fields = options.fields || chapter.fields || {};
            const prompt = await buildPrompt(app, chapter, fields, held.length > 0);
            setStatus(app, `Deciding the scenes of "${title}"…`);
            let answer = '';
            const result = await window.Generation.streamGeneration(prompt, token => {
                answer += token;
            }, app, { signal, task: 'scenes', maxTokens: MAX_TOKENS });
            signal.throwIfAborted();

            const planned = readScenes(answer);
            if (!planned.length) {
                // What the model did answer is what says why this failed, and a
                // writer who reports it needs the answer to hand.
                console.warn('Scene planning read no scenes from the answer:', answer);
                throw new Error(noScenesMessage(answer, result && result.finishReason));
            }
            if (held.length) await dropScenes(app, chapter, held);

            const stamp = Date.now();
            const landed = await window.OutlineManager.landScenes(app, chapter,
                planned.map(scene => ({ title: scene.title, summary: scene.beat, scene: null })),
                {
                    settings: window.OutlineCsv.povSettings(fields),
                    known: new Map(),
                    stamp,
                    idPrefix: `${chapter.id}-`,
                    nextOrder: 0
                });

            // The beats and the scene titles go back onto the chapter, so its
            // outline shows the scenes it now holds.
            const csv = window.OutlineCsv;
            const saved = { ...fields };
            if (csv) {
                saved[csv.BEATS_COLUMN] = planned.map(scene => scene.beat).join('\n');
                saved[csv.SCENES_COLUMN] = planned.map(scene => scene.title).join('\n');
            }
            await db.chapters.update(chapter.id, { fields: saved, modified: new Date(), updatedAt: stamp });
            await window.OutlineManager.settle(app, app.currentProject.id, stamp);

            const message = `Planned ${count(landed.added, 'scene', 'scenes')} for "${title}"`;
            setStatus(app, message, 'success', 8000);
            window.OutlineManager.setNotice(app, message, 'success', 8000);
            return message;
        } catch (error) {
            if (!signal.aborted) {
                console.error('Scene planning failed:', error);
                setStatus(app, error.message || 'The scenes could not be planned', 'error');
            } else {
                setStatus(app, 'Scene planning cancelled', 'info', 5000);
            }
            return '';
        } finally {
            active.delete(app.instanceKey || app);
            app.chapterScenesBusy = false;
        }
    }

    function cancel(app) {
        active.get(app.instanceKey || app)?.abort();
    }

    const ScenePlanner = { run, cancel, readScenes, buildPrompt, MAX_SCENES };

    window.ScenePlanner = ScenePlanner;

    // Expose test helpers
    window.__test = window.__test || {};
    window.__test.ScenePlanner = ScenePlanner;
})();
