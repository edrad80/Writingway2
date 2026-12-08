// Serialize saves and commit scene metadata and manuscript text together.
(function () {
    const pending = new WeakMap();
    const NOTICE_DURATION_MS = 3000;

    // One shared notice line reports both manual database saves and JSON downloads.
    function setNotice(app, message, tone = 'success', durationMs = 0) {
        if (!app) return;
        clearTimeout(app.saveNoticeTimeout);
        app.saveNoticeTimeout = null;
        app.saveNoticeTone = tone;
        app.saveNotice = message;
        if (durationMs > 0) {
            app.saveNoticeTimeout = setTimeout(() => {
                app.saveNotice = '';
                app.saveNoticeTimeout = null;
            }, durationMs);
        }
    }

    async function saveScene(app, options = {}) {
        if (window.TabSync && !window.TabSync.isPrimaryTab()) {
            app.saveStatus = 'Read-only tab';
            app.saveError = 'This tab cannot write. Editing happens in the primary tab.';
            return false;
        }

        const key = app.instanceKey || app;
        const scene = app.currentScene;
        if (!scene) return false;
        clearTimeout(app.saveTimeout);
        app.saveTimeout = null;

        const text = scene.content || '';
        const settings = {
            povCharacter: app.povCharacter ?? scene.povCharacter ?? '',
            pov: app.pov || scene.pov || '3rd person limited',
            tense: app.tense || scene.tense || 'past'
        };
        const wordCount = text.trim() ? text.trim().split(/\s+/).length : 0;

        app.isSaving = true;
        app.saveStatus = 'Saving...';
        const task = (pending.get(key) || Promise.resolve()).then(async () => {
            try {
                async function commit(overwrite) {
                    const response = await fetch('/api/scene-save', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            sceneId: scene.id,
                            text,
                            settings,
                            // A scene's links are resolved from the beat it is written
                            // from at draft time: a save carries no mentions.
                            mentions: [],
                            // A save from the editor is the writer's own, so it takes
                            // the draft's "stopped short" mark off the scene, and the
                            // reason it carried with it.
                            marks: { stoppedShort: false, stoppedWhy: '' },
                            loadedUpdatedAt: scene.loadedUpdatedAt,
                            contentLoadedUpdatedAt: scene.contentLoadedUpdatedAt,
                            overwrite
                        })
                    });
                    const result = await response.json().catch(() => ({}));
                    if (!response.ok || !result.ok) throw new Error(result.error || `Save failed (HTTP ${response.status})`);
                    if (result.conflict) return null;
                    return result.scene;
                }

                let saved = await commit(false);
                if (!saved) {
                    if (options.autosave || !confirm('This scene changed in another tab. Overwrite it with your edits?')) {
                        if (app.currentScene === scene) {
                            app.saveStatus = 'Save conflict';
                            app.saveError = 'This scene changed in another tab.';
                        }
                        return false;
                    }
                    saved = await commit(true);
                }

                const fields = {
                    wordCount, summaryStale: saved.summaryStale,
                    // The scene is the writer's now, so a mark the draft left on it
                    // comes off, and the reason that went with it: what it holds is
                    // written by hand from here.
                    stoppedShort: false,
                    stoppedWhy: '',
                    loadedUpdatedAt: saved.updatedAt, contentLoadedUpdatedAt: saved.updatedAt
                };
                Object.assign(scene, fields);
                const chapter = app.chapters?.find(item => item.id === saved.chapterId);
                for (const list of [app.scenes, chapter?.scenes]) {
                    const item = list?.find(entry => entry.id === scene.id);
                    if (item) Object.assign(item, saved);
                }

                if (app.currentScene === scene && pending.get(key) === task) {
                    app.saveStatus = scene.content === text && Object.keys(settings).every(key =>
                        app[key] == null || app[key] === settings[key]) ? 'Saved' : 'Unsaved';
                    app.saveError = '';
                }
                try {
                    window.TabSync?.broadcast(window.TabSync.MSG_TYPES.SCENE_SAVED, {
                        id: scene.id, projectId: saved.projectId, chapterId: saved.chapterId, updatedAt: saved.updatedAt
                    });
                } catch (error) {
                    console.warn('Could not notify other tabs of scene save:', error);
                }
                return true;
            } catch (error) {
                console.error('Scene save failed:', error);
                if (app.currentScene === scene) {
                    app.saveStatus = 'Save failed';
                    app.saveError = error.message || String(error);
                }
                return false;
            }
        });
        pending.set(key, task);
        try {
            return await task;
        } finally {
            if (pending.get(key) === task) {
                pending.delete(key);
                app.isSaving = false;
            }
        }
    }

    /**
     * Write prose into a scene that is not the one on screen: the chapter draft
     * streams a scene at a time, and only the last of them is open. The scene and
     * its content commit together, as a save from the editor does, and leaving
     * the loaded timestamps out skips the cross-tab conflict check (there is no
     * editor copy to lose).
     * @param {Object} app - Alpine app instance
     * @param {Object} scene - The scene record to write into
     * @param {string} text - The prose
     * @param {{ stoppedShort?: boolean, because?: string }} [options] - whether the
     *  answer stopped before the end of the scene, which the scene carries so the
     *  writer is told and the next draft writes it again, and why it stopped
     *  ('room' for an answer that ran out of the room it was given, 'stream' for
     *  one that was cut off)
     * @returns {Promise<Object>} - The saved scene
     */
    async function writeSceneText(app, scene, text, options = {}) {
        if (!scene || !scene.id) throw new Error('No scene to write.');
        const settings = {
            povCharacter: scene.povCharacter ?? app.povCharacter ?? '',
            pov: scene.pov || app.pov || '3rd person limited',
            tense: scene.tense || app.tense || 'past'
        };
        const stoppedShort = !!options.stoppedShort;
        // Why it stopped, kept with the mark: a scene that ran out of its room is
        // the writer's to give more to, and one whose answer was cut off is not.
        const stoppedWhy = stoppedShort ? String(options.because || '') : '';
        const response = await fetch('/api/scene-save', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                sceneId: scene.id, text, settings, mentions: [],
                // The scene's own marks rather than its settings: whether this is a
                // whole scene or the start of one, and why it is one or the other.
                marks: { stoppedShort, stoppedWhy }
            })
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || !result.ok) throw new Error(result.error || `Save failed (HTTP ${response.status})`);
        const saved = result.scene || null;
        const updatedAt = saved ? saved.updatedAt : Date.now();
        const wordCount = text.trim() ? text.trim().split(/\s+/).length : 0;

        Object.assign(scene, { wordCount, stoppedShort, stoppedWhy, updatedAt });
        for (const list of [app.scenes, ...(app.chapters || []).map(chapter => chapter.scenes)]) {
            const item = list?.find(entry => entry.id === scene.id);
            if (item) {
                Object.assign(item,
                    { title: scene.title, summary: scene.summary, wordCount, updatedAt, stoppedShort, stoppedWhy });
            }
        }
        // The scene on screen is bound to the editor: show the new prose at once.
        if (app.currentScene && app.currentScene.id === scene.id) {
            Object.assign(app.currentScene, {
                content: text,
                wordCount,
                stoppedShort,
                stoppedWhy,
                summaryStale: saved ? saved.summaryStale : app.currentScene.summaryStale,
                loadedUpdatedAt: updatedAt,
                contentLoadedUpdatedAt: updatedAt
            });
        }
        try {
            window.TabSync?.broadcast(window.TabSync.MSG_TYPES.SCENE_SAVED, {
                id: scene.id, projectId: scene.projectId, chapterId: scene.chapterId, updatedAt
            });
        } catch (error) {
            console.warn('Could not notify other tabs of the scene write:', error);
        }
        return saved || scene;
    }

    async function flush(app) {
        if (!app.currentScene) return true;
        await pending.get(app.instanceKey || app);
        if (app.saveTimeout || ['Unsaved', 'Save failed', 'Save conflict'].includes(app.saveStatus)) {
            if (window.TabSync && !window.TabSync.isPrimaryTab()) return true;
            return saveScene(app);
        }
        return true;
    }

    function setProjectSaveState(app, state) {
        clearTimeout(app.projectSaveTimeout);
        app.projectSaveTimeout = null;
        app.projectSaveState = state;
        if (state === 'saved' || state === 'error') {
            app.projectSaveTimeout = setTimeout(() => {
                if (app.projectSaveState === state) app.projectSaveState = 'idle';
                app.projectSaveTimeout = null;
            }, NOTICE_DURATION_MS);
        }
    }

    // The sidebar "Save" button: push any pending scene edits to the database now.
    async function saveProject(app) {
        if (!app || !app.currentProject) return { ok: false, error: 'No project selected' };
        if (app.projectSaving) return { ok: false, error: 'Save already in progress' };
        if (window.TabSync && !window.TabSync.isPrimaryTab()) {
            app.saveStatus = 'Read-only tab';
            app.projectSaveError = 'This tab cannot save. Editing happens in the primary tab.';
            setProjectSaveState(app, 'error');
            setNotice(app, app.projectSaveError, 'error');
            return { ok: false, error: app.projectSaveError };
        }

        app.projectSaving = true;
        app.projectSaveError = '';
        setProjectSaveState(app, 'saving');
        setNotice(app, 'Saving to database...', 'info');
        try {
            const inFlight = pending.get(app.instanceKey || app);
            if (inFlight) await inFlight;
            const saved = app.currentScene ? await flush(app) : true;
            if (!saved) throw new Error(app.saveError || app.saveStatus || 'Save failed');
            setProjectSaveState(app, 'saved');
            setNotice(app, app.currentScene ? 'Saved to database' : 'Project saved to database',
                'success', NOTICE_DURATION_MS);
            return { ok: true };
        } catch (error) {
            console.error('Project save failed:', error);
            app.projectSaveError = error.message || String(error);
            setProjectSaveState(app, 'error');
            setNotice(app, `Save failed: ${app.projectSaveError}`, 'error');
            return { ok: false, error: app.projectSaveError };
        } finally {
            app.projectSaving = false;
        }
    }

    window.Save = { saveScene, writeSceneText, flush, saveProject, setNotice };
})();
