// Shared project-scoped operations: reading a project in one pass, and the
// snapshots, restores and deletions that go with it. Snapshots are assembled from
// the remote store; the mutating operations (restore, delete) run atomically on
// the server.
(function () {
    const collections = ['chapters', 'scenes', 'compendium', 'prompts', 'codex', 'promptHistory', 'workshopSessions'];
    const projectRows = (name, id) => db[name].where('projectId').equals(id);

    /**
     * A project's chapters, its scenes and their prose, in a few requests rather
     * than one per row: every chapter and scene used to be asked for on its own,
     * which a project of a few hundred scenes felt on the way in and on the way
     * out. The scenes stay flat and their chapter is not attached here, since the
     * callers each want them shaped a little differently.
     * @param {string} projectId
     * @returns {Promise<{ chapters: Object[], scenes: Object[], content: Map<string, Object> }>}
     */
    async function tree(projectId) {
        const chapters = (await projectRows('chapters', projectId).sortBy('order')) || [];
        const scenes = (await projectRows('scenes', projectId).sortBy('order')) || [];
        const ids = scenes.map(scene => String(scene.id));
        const content = new Map();
        if (ids.length) {
            const rows = await db.content.bulkGet(ids);
            rows.forEach((row, index) => { if (row) content.set(ids[index], row); });
            // A database restored from an older export can hold a content row under a
            // key that is not the scene id: those are found by the `sceneId` field,
            // all of them in one request.
            const missing = ids.filter(id => !content.has(id));
            if (missing.length) {
                const found = await db.content.where('sceneId').equals(missing).toArray().catch(() => []);
                for (const row of found) {
                    const id = String(row.sceneId);
                    if (!content.has(id)) content.set(id, row);
                }
            }
        }
        return { chapters, scenes, content };
    }

    /**
     * The scenes of each chapter, in the order they were read. A scene whose
     * chapter is not in the list is left out, which is what the chapter-by-chapter
     * queries did before.
     * @param {Object[]} chapters
     * @param {Object[]} scenes
     * @returns {Map<string, Object[]>} - Chapter id to its scenes
     */
    function byChapter(chapters, scenes) {
        const grouped = new Map(chapters.map(chapter => [String(chapter.id), []]));
        for (const scene of scenes) {
            const list = grouped.get(String(scene.chapterId));
            if (list) list.push(scene);
        }
        return grouped;
    }

    async function snapshot(projectId) {
        const project = await db.projects.get(projectId);
        if (!project) throw new Error('Project not found');
        const data = { version: '2.1-filesystem', exportedAt: new Date().toISOString(), project };
        for (const name of collections) {
            const rows = projectRows(name, projectId);
            data[name] = ['chapters', 'scenes'].includes(name) ? await rows.sortBy('order') : await rows.toArray();
        }
        const content = await db.content.bulkGet(data.scenes.map(scene => scene.id));
        data.sceneContents = Object.fromEntries(data.scenes.map((scene, index) => [scene.id, content[index]?.text ?? '']));
        return data;
    }

    async function post(endpoint, payload) {
        const response = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || !result.ok) throw new Error(result.error || `Request failed (HTTP ${response.status})`);
        return result;
    }

    async function remove(projectId) {
        return post('/api/project-delete', { projectId });
    }

    async function restore(projectId, data) {
        if (!projectId || data?.project?.id !== projectId ||
            !Array.isArray(data.chapters) || !Array.isArray(data.scenes) ||
            !data.sceneContents || typeof data.sceneContents !== 'object' || Array.isArray(data.sceneContents)) {
            throw new Error('Backup data is incomplete or belongs to a different project');
        }
        for (const name of collections) {
            if (!Object.hasOwn(data, name)) continue;
            const records = data[name];
            if (!Array.isArray(records) ||
                records.some(row => !row || !['string', 'number'].includes(typeof row.id) ||
                    row.id === '' || row.projectId !== projectId) ||
                new Set(records.map(row => row.id)).size !== records.length) {
                throw new Error(`Invalid ${name} in backup`);
            }
        }

        const ids = new Set(data.scenes.map(scene => String(scene.id)));
        const content = Object.entries(data.sceneContents);
        if (content.length !== ids.size || content.some(([id, text]) => !ids.has(id) || typeof text !== 'string')) {
            throw new Error('Backup scene contents do not match its scenes');
        }

        return post('/api/project-restore', { projectId, data });
    }

    window.ProjectData = { snapshot, remove, restore, tree, byChapter };
})();
