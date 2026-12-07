// Outline Manager: the chapter outline sheet, chapters and their scenes in one
// CSV. Export writes every chapter of the project (one row each, with its scenes
// in the Beats and Scenes columns); import reads the same sheet back and creates
// a scene for every beat. Nothing is ever deleted: a chapter whose Name already
// exists is updated, a beat whose scene title already exists updates that scene's
// summary, and everything else is added.
//
// A chapter also carries the outline it is written from: its beats and its scene
// titles are chapter fields, shown and edited in the Chapter outline panel, and
// given back to it when the scenes are planned (see src/modules/scene-planner.js)
// or imported.
(function () {
    // Result line shown under the editor header after an outline import or export
    let noticeTimer = null;

    function outlineFileName(projectName) {
        const base = String(projectName || 'project').replace(/[\\/:*?"<>|]+/g, '-').trim() || 'project';
        return `${base} outline.csv`;
    }

    const titleKey = title => String(title || '').trim().toLowerCase();

    // A beat, compared on its words alone, so a rewrapped line still matches.
    const beatKey = beat => String(beat || '').replace(/\s+/g, ' ').trim().toLowerCase();

    const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

    /**
     * The scenes an outline names, each with the scene the chapter already holds
     * for it: the one carrying that title, or the one whose beat is the same text,
     * so a scene that was renamed is updated rather than copied. A scene is only
     * claimed once, however many beats would match it.
     * @param {{ title: string, summary: string }[]} scenes - From scenesFromBeats
     * @param {Object[]} held - The scenes the chapter already has
     * @returns {{ title: string, summary: string, scene: (Object|null) }[]}
     */
    function planScenes(scenes, held) {
        const byTitle = new Map();
        const byBeat = new Map();
        for (const scene of held || []) {
            byTitle.set(titleKey(scene.title), scene);
            const beat = beatKey(scene.summary);
            if (beat && !byBeat.has(beat)) byBeat.set(beat, scene);
        }
        return (scenes || []).map(scene => {
            const match = byTitle.get(titleKey(scene.title)) || byBeat.get(beatKey(scene.summary)) || null;
            if (match) {
                byTitle.delete(titleKey(match.title));
                byBeat.delete(beatKey(match.summary));
            }
            return { title: scene.title, summary: scene.summary, scene: match };
        });
    }

    /**
     * How an outline of rows would land in a project: which chapters are new,
     * which are updated, and how many scenes each brings.
     * @param {Object[]} chapters - Rows from OutlineCsv.csvToChapters
     * @param {Map<string, Object>} byTitle - Existing chapters, keyed by title
     * @param {Map<string, Map<string, Object>>} scenesByChapter - Existing scenes
     * @returns {Object} - The rows with their chapter match and scene counts
     */
    function planImport(chapters, byTitle, scenesByChapter) {
        return chapters.map(row => {
            const match = byTitle.get(titleKey(row.title));
            const held = match ? Array.from((scenesByChapter.get(match.id) || new Map()).values()) : [];
            const plan = planScenes(window.OutlineCsv.scenesFromBeats(row.beats, row.sceneTitles), held);
            return {
                row,
                chapter: match,
                scenes: plan,
                added: plan.filter(item => !item.scene).length,
                changed: plan.filter(item => item.scene).length
            };
        });
    }

    /**
     * Land a chapter's planned scenes: a scene the chapter already holds is given
     * the beat it now carries, every other scene is added after the ones it holds,
     * and nothing is deleted.
     * @param {Object} app - Alpine app instance
     * @param {Object} chapter
     * @param {Object[]} plan - From planScenes
     * @param {Object} options - settings, known (the scenes this run added, by
     *  title), nextOrder, stamp, idPrefix
     * @returns {Promise<{ added: number, changed: number, nextOrder: number }>}
     */
    async function landScenes(app, chapter, plan, options) {
        const { settings, known, stamp, idPrefix } = options;
        let order = options.nextOrder;
        let added = 0;
        let changed = 0;
        for (const item of plan) {
            const seen = item.scene || known.get(titleKey(item.title));
            if (seen) {
                await db.scenes.update(seen.id, {
                    summary: item.summary,
                    modified: new Date(),
                    updatedAt: Date.now()
                });
                changed++;
                continue;
            }
            // The outline's own wording sets the POV and tense of new scenes.
            const record = {
                id: `${stamp}-s${idPrefix}${order}`,
                projectId: chapter.projectId,
                chapterId: chapter.id,
                title: item.title,
                order,
                summary: item.summary,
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
            known.set(titleKey(record.title), record);
            added++;
            order++;
        }
        return { added, changed, nextOrder: order };
    }

    // Bring the app's own lists back in step once scenes have been written.
    async function settle(app, projectId, stamp) {
        await app.normalizeAllOrders();
        await app.loadChapters();
        // One broadcast is enough: a chapter message makes the other tabs reload
        // the whole chapter and scene list.
        if (window.TabSync) {
            window.TabSync.broadcast(window.TabSync.MSG_TYPES.CHAPTER_SAVED, {
                id: '',
                projectId,
                updatedAt: stamp
            });
        }
    }

    // What an outline did to a project, as the numbers the two callers report.
    function totalOf(plan) {
        const newChapters = plan.filter(item => !item.chapter).length;
        return {
            total: plan.length,
            addedChapters: newChapters,
            updatedChapters: plan.length - newChapters,
            addedScenes: plan.reduce((total, item) => total + item.added, 0),
            changedScenes: plan.reduce((total, item) => total + item.changed, 0)
        };
    }

    /**
     * The result of an outline, as the notice line reports it: "(2 new, 0
     * updated) and 9 new scenes".
     * @param {Object} numbers - From totalOf
     * @returns {string}
     */
    function summary(numbers) {
        const scenes = count(numbers.addedScenes, 'new scene', 'new scenes');
        return `(${numbers.addedChapters} new, ${numbers.updatedChapters} updated) and ${scenes}` +
            (numbers.changedScenes ? `, ${numbers.changedScenes} scenes updated` : '');
    }

    const OutlineManager = {
        summary,
        planScenes,
        landScenes,
        settle,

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
                const label = count(chapters.length, 'chapter', 'chapters');
                const result = await this.applyOutline(app, chapters, {
                    confirmLabel: `Import ${label} from ${file.name}`
                });
                if (result.cancelled) {
                    this.setNotice(app, 'Import cancelled', 'info', 3000);
                    return;
                }
                this.setNotice(app, `Imported ${label} ${summary(result)}`, 'success');
            } catch (e) {
                console.error('Failed to import outline CSV:', e);
                this.setNotice(app, `Import failed: ${e && e.message ? e.message : 'unknown error'}`, 'error');
            }
        },

        /**
         * Add outline rows to the project. A row whose Name matches a chapter
         * updates that chapter, every beat becomes a scene, and nothing is ever
         * deleted. The outline sheet import and a generated outline both come
         * through here, so both leave the project in the same shape.
         * @param {Object} app - Alpine app instance
         * @param {Object[]} chapters - Rows from OutlineCsv.csvToChapters
         * @param {{ confirmLabel?: string }} [options] - What the confirmation asks
         * @returns {Promise<Object>} - The numbers summary() reports, plus cancelled
         */
        async applyOutline(app, chapters, options = {}) {
            if (!app.currentProject || !window.OutlineCsv) return { cancelled: true, total: 0 };
            const projectId = app.currentProject.id;
            const existingChapters = await db.chapters.where('projectId').equals(projectId).toArray();
            const byTitle = new Map((existingChapters || []).map(chapter => [titleKey(chapter.title), chapter]));
            const scenesByChapter = new Map();
            // Scenes a run adds, per chapter: what landScenes matches on, and the
            // only thing it may look a scene up by. A scene the chapter already
            // held is never matched here, so two beats cannot land on one scene.
            const addedByChapter = new Map();
            const nextSceneOrder = new Map();
            for (const scene of await db.scenes.where('projectId').equals(projectId).toArray()) {
                const chapterId = scene.chapterId || '';
                if (!scenesByChapter.has(chapterId)) scenesByChapter.set(chapterId, new Map());
                scenesByChapter.get(chapterId).set(titleKey(scene.title), scene);
                nextSceneOrder.set(chapterId, Math.max(nextSceneOrder.get(chapterId) || 0, (scene.order || 0) + 1));
            }

            // The write reloads the chapter list, so land pending prose first.
            if (window.Save && typeof window.Save.flush === 'function') await window.Save.flush(app);

            // Say what will happen before doing any of it.
            const plan = planImport(chapters, byTitle, scenesByChapter);
            const numbers = totalOf(plan);
            const detail = [
                `${count(numbers.addedChapters, 'new chapter', 'new chapters')}`,
                numbers.updatedChapters ? `${numbers.updatedChapters} updating an existing chapter` : '',
                `${count(numbers.addedScenes, 'new scene', 'new scenes')}`,
                numbers.changedScenes ? `${numbers.changedScenes} scenes updated` : ''
            ].filter(Boolean).join(', ');
            const label = options.confirmLabel || `Add ${count(chapters.length, 'chapter', 'chapters')}`;
            if (!window.confirm(`${label}? (${detail})`)) return { cancelled: true, ...numbers };

            let chapterOrder = (existingChapters || [])
                .reduce((max, chapter) => Math.max(max, (chapter.order || 0) + 1), 0);
            const stamp = Date.now();
            let addedChapters = 0;
            let updated = 0;
            let addedScenes = 0;
            let changedScenes = 0;

            for (let index = 0; index < plan.length; index++) {
                const { row, scenes } = plan[index];
                const fields = row.fields;
                let chapter = byTitle.get(titleKey(row.title));
                if (chapter) {
                    await db.chapters.update(chapter.id, {
                        fields,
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
                        fields
                    };
                    await db.chapters.add(chapter);
                    byTitle.set(titleKey(row.title), chapter);
                    addedChapters++;
                }

                if (!addedByChapter.has(chapter.id)) addedByChapter.set(chapter.id, new Map());
                const landed = await landScenes(app, chapter, scenes, {
                    settings: window.OutlineCsv.povSettings(fields),
                    known: addedByChapter.get(chapter.id),
                    stamp,
                    idPrefix: `${index}-`,
                    nextOrder: nextSceneOrder.get(chapter.id) || 0
                });
                addedScenes += landed.added;
                changedScenes += landed.changed;
                nextSceneOrder.set(chapter.id, landed.nextOrder);
            }

            await settle(app, projectId, stamp);
            // The numbers reported are the ones that landed, not the plan.
            return {
                ...numbers,
                cancelled: false,
                addedChapters,
                updatedChapters: updated,
                addedScenes,
                changedScenes
            };
        },

    };

    // Export to window
    window.OutlineManager = OutlineManager;

    // Expose test helpers
    window.__test = window.__test || {};
    window.__test.OutlineManager = OutlineManager;
})();
