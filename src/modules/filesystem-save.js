// Project download module. The hosted app has no writable local filesystem,
// so "save to disk" becomes a JSON download the author can re-import later.
// The database save lives in src/save-utils.js (window.Save.saveProject).
(function () {
    const SUCCESS_MESSAGE_DURATION_MS = 2500;

    function setFilesystemSaveMessage(app, message, tone = 'success', durationMs = 0) {
        window.Save?.setNotice(app, message, tone, durationMs);
    }

    async function buildProjectSnapshot(app) {
        if (!app?.currentProject) throw new Error('No project selected');
        return window.ProjectData.snapshot(app.currentProject.id);
    }

    function download(name, snapshot) {
        const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = name;
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
    }

    async function saveCurrentProject(app) {
        if (!app || !app.currentProject) {
            return { ok: false, error: 'No project selected' };
        }

        if (app.filesystemSaving) return { ok: false, error: 'Download already in progress' };
        const projectId = app.currentProject.id;
        app.filesystemSaving = true;
        setFilesystemSaveMessage(app, 'Preparing download...', 'info');

        try {
            const canEdit = !window.TabSync || window.TabSync.isPrimaryTab();
            if (canEdit && app.currentScene) {
                const saved = await window.Save.saveScene(app);
                if (!saved) {
                    throw new Error(app.saveError || app.saveStatus || 'Scene save failed');
                }
            }

            const snapshot = await window.ProjectData.snapshot(projectId);
            const safeName = (snapshot.project?.name || 'writingway-project').replace(/[^a-z0-9._-]+/gi, '-');
            const filename = `${safeName}--${projectId}.json`;
            download(filename, snapshot);

            app.lastFilesystemSavePath = filename;
            setFilesystemSaveMessage(app, `Downloaded ${filename}`, 'success', SUCCESS_MESSAGE_DURATION_MS);
            return { ok: true, path: filename };
        } catch (e) {
            console.error('Project download failed:', e);
            setFilesystemSaveMessage(app, `Download failed: ${e.message || e}`, 'error');
            return { ok: false, error: e.message || String(e) };
        } finally {
            app.filesystemSaving = false;
        }
    }

    window.FileSystemSave = {
        buildProjectSnapshot,
        saveCurrentProject
    };
})();
