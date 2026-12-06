// Outline Manager: the chapter outline sheet, chapters and their scenes in one
// CSV. Export writes every chapter of the project (one row each, with its scenes
// in the Beats and Scenes columns); import reads the same sheet back and creates
// a scene for every beat. Nothing is ever deleted: a chapter whose Name already
// exists is updated, a beat whose scene title already exists updates that scene's
// summary, and everything else is added.
(function () {
    // Result line shown under the editor header after an outline import or export
    let noticeTimer = null;

    function outlineFileName(projectName) {
        const base = String(projectName || 'project').replace(/[\\/:*?"<>|]+/g, '-').trim() || 'project';
        return `${base} outline.csv`;
    }

    const titleKey = title => String(title || '').trim().toLowerCase();

    const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

    const OutlineManager = {
        /**
         * Show the result of an import or export, above the editor
         * @param {Object} app - Alpine app instance
         * @param {string} message
         * @param {string} [tone] - 'success', 'error' or 'info'
         * @param {number} [duration] - Clear the line after this many milliseconds
         */
        setNotice(app, message, tone = 'info', duration = 0) {
            clearTimeout(noticeTimer);
            noticeTimer = null;
            app.outlineNoticeTone = tone;
            app.outlineNotice = message;
            if (duration) {
                noticeTimer = setTimeout(() => {
                    app.outlineNotice = '';
                    noticeTimer = null;
                }, duration);
            }
        },

        /**
         * Download every chapter of the project as an outline sheet
         * @param {Object} app - Alpine app instance
         */
        async exportOutline(app) {
            if (!app.currentProject || !window.OutlineCsv) return;
            try {
                const chapters = app.chapters || [];
                if (!chapters.length) {
                    this.setNotice(app, 'No chapters to export yet', 'error');
                    return;
                }
                const rows = chapters.map(chapter =>
                    window.OutlineCsv.chapterToRow(chapter, chapter.scenes || []));
                const scenes = chapters.reduce((total, chapter) => total + (chapter.scenes || []).length, 0);
                const blob = new Blob([window.OutlineCsv.chaptersToCsv(rows)], { type: 'text/csv;charset=utf-8' });
                const url = URL.createObjectURL(blob);
                const link = document.createElement('a');
                link.href = url;
                link.download = outlineFileName(app.currentProject.name);
                document.body.appendChild(link);
                link.click();
                link.remove();
                URL.revokeObjectURL(url);
                this.setNotice(app, `Exported ${count(chapters.length, 'chapter', 'chapters')} (${count(scenes, 'scene', 'scenes')})`, 'success');
            } catch (e) {
                console.error('Failed to export outline CSV:', e);
                this.setNotice(app, `Export failed: ${e && e.message ? e.message : 'unknown error'}`, 'error');
            }
        },

        /**
         * Import an outline sheet: chapters from the rows, one scene per beat.
         * A chapter whose Name matches an existing chapter is updated in place.
         * @param {Object} app - Alpine app instance
         * @param {File} file - The chosen CSV file
         */
        async importOutline(app, file) {
            if (!app.currentProject || !file || !window.OutlineCsv) return;
            try {
                const { chapters } = window.OutlineCsv.csvToChapters(await file.text());
                if (!chapters.length) {
                    this.setNotice(app, 'No rows with a Name found in that file', 'error');
                    return;
                }

                const projectId = app.currentProject.id;
                const existingChapters = await db.chapters.where('projectId').equals(projectId).toArray();
                const byTitle = new Map((existingChapters || []).map(chapter => [titleKey(chapter.title), chapter]));
                const scenesByChapter = new Map();
                const nextSceneOrder = new Map();
                for (const scene of await db.scenes.where('projectId').equals(projectId).toArray()) {
                    const chapterId = scene.chapterId || '';
                    if (!scenesByChapter.has(chapterId)) scenesByChapter.set(chapterId, new Map());
                    scenesByChapter.get(chapterId).set(titleKey(scene.title), scene);
                    nextSceneOrder.set(chapterId, Math.max(nextSceneOrder.get(chapterId) || 0, (scene.order || 0) + 1));
                }

                // The import reloads the chapter list, so land pending prose first.
                if (window.Save && typeof window.Save.flush === 'function') await window.Save.flush(app);

                // Say what will happen before doing any of it.
                const plan = chapters.map(row => {
                    const match = byTitle.get(titleKey(row.title));
                    const scenes = window.OutlineCsv.scenesFromBeats(row.beats, row.sceneTitles);
                    const known = match ? scenesByChapter.get(match.id) || new Map() : new Map();
                    return {
                        row,
                        chapter: match,
                        scenes,
                        added: scenes.filter(scene => !known.has(titleKey(scene.title))).length,
                        changed: scenes.filter(scene => known.has(titleKey(scene.title))).length
                    };
                });
                const newChapters = plan.filter(item => !item.chapter).length;
                const updatedChapters = plan.length - newChapters;
                const newScenes = plan.reduce((total, item) => total + item.added, 0);
                const updatedScenes = plan.reduce((total, item) => total + item.changed, 0);
                const counts = [
                    `${count(newChapters, 'new chapter', 'new chapters')}`,
                    updatedChapters ? `${updatedChapters} updating an existing chapter` : '',
                    `${count(newScenes, 'new scene', 'new scenes')}`,
                    updatedScenes ? `${updatedScenes} scenes updated` : ''
                ].filter(Boolean).join(', ');
                if (!window.confirm(`Import ${count(chapters.length, 'chapter', 'chapters')} from ${file.name}? (${counts})`)) {
                    this.setNotice(app, 'Import cancelled', 'info', 3000);
                    return;
                }

                let chapterOrder = (existingChapters || [])
                    .reduce((max, chapter) => Math.max(max, (chapter.order || 0) + 1), 0);
                const stamp = Date.now();
                let addedChapters = 0;
                let updated = 0;
                let addedScenes = 0;
                let changedScenes = 0;

                for (let index = 0; index < plan.length; index++) {
                    const { row, scenes } = plan[index];
                    let chapter = byTitle.get(titleKey(row.title));
                    if (chapter) {
                        await db.chapters.update(chapter.id, {
                            fields: row.fields,
                            modified: new Date(),
                            updatedAt: Date.now()
                        });
                        updated++;
                    } else {
                        chapter = {
                            id: `${stamp}-o${index}`,
                            projectId,
                            title: row.title,
                            order: chapterOrder++,
                            created: new Date(),
                            modified: new Date(),
                            updatedAt: stamp,
                            fields: row.fields
                        };
                        await db.chapters.add(chapter);
                        byTitle.set(titleKey(row.title), chapter);
                        addedChapters++;
                    }

                    if (!scenesByChapter.has(chapter.id)) scenesByChapter.set(chapter.id, new Map());
                    const known = scenesByChapter.get(chapter.id);
                    // The outline's own wording sets the POV and tense of new scenes.
                    const settings = window.OutlineCsv.povSettings(row.fields);
                    for (const scene of scenes) {
                        const seen = known.get(titleKey(scene.title));
                        if (seen) {
                            await db.scenes.update(seen.id, {
                                summary: scene.summary,
                                modified: new Date(),
                                updatedAt: Date.now()
                            });
                            changedScenes++;
                            continue;
                        }
                        const order = nextSceneOrder.get(chapter.id) || 0;
                        const record = {
                            id: `${stamp}-s${index}-${order}`,
                            projectId,
                            chapterId: chapter.id,
                            title: scene.title,
                            order,
                            summary: scene.summary,
                            povCharacter: settings.povCharacter || app.povCharacter || '',
                            pov: settings.pov || app.pov || '3rd person limited',
                            tense: settings.tense || app.tense || 'past',
                            created: new Date(),
                            modified: new Date(),
                            updatedAt: Date.now()
                        };
                        await db.scenes.add(record);
                        await db.content.add({
                            sceneId: record.id,
                            text: '',
                            wordCount: 0,
                            updatedAt: record.updatedAt
                        });
                        known.set(titleKey(scene.title), record);
                        nextSceneOrder.set(chapter.id, order + 1);
                        addedScenes++;
                    }
                }

                await app.normalizeAllOrders();
                await app.loadChapters();
                // One broadcast is enough: a chapter message makes the other tabs
                // reload the whole chapter and scene list.
                if (window.TabSync) {
                    window.TabSync.broadcast(window.TabSync.MSG_TYPES.CHAPTER_SAVED, {
                        id: '',
                        projectId,
                        updatedAt: stamp
                    });
                }
                this.setNotice(app, `Imported ${count(plan.length, 'chapter', 'chapters')} ` +
                    `(${addedChapters} new, ${updated} updated) and ${count(addedScenes, 'new scene', 'new scenes')}` +
                    (changedScenes ? `, ${changedScenes} scenes updated` : ''), 'success');
            } catch (e) {
                console.error('Failed to import outline CSV:', e);
                this.setNotice(app, `Import failed: ${e && e.message ? e.message : 'unknown error'}`, 'error');
            }
        }
    };

    // Export to window
    window.OutlineManager = OutlineManager;

    // Expose test helpers
    window.__test = window.__test || {};
    window.__test.OutlineManager = OutlineManager;
})();
