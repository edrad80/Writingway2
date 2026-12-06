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
        const mentions = Object.values(app.beatCompendiumMap || {});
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
                            mentions,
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

    window.Save = { saveScene, flush, saveProject, setNotice };
})();
