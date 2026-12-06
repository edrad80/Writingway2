// Serialize saves and commit scene metadata and manuscript text together.
(function () {
    const pending = new WeakMap();

    async function saveScene(app, options = {}) {
        if (window.TabSync && !window.TabSync.isPrimaryTab()) {
            app.saveStatus = 'Read-only tab';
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
                        if (app.currentScene === scene) app.saveStatus = 'Save conflict';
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
                if (app.currentScene === scene) app.saveStatus = 'Save failed';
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

    window.Save = { saveScene, flush };
})();
