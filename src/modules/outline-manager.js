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
    const text = value => String(value === undefined || value === null ? '' : value).trim();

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

    // ---- The project's outline: the rows a chapter is written from ----
    // An import and a generated outline both leave their rows on the project, so a
    // chapter can be linked to the row it belongs to. The link is what a later
    // import follows rather than the chapter's title, and the row is where the
    // chapter's beats and its plan come from.

    // A row's id, taken from its name, so the same row keeps the same id however
    // often the outline is imported again.
    function rowId(name, rows) {
        const slug = String(name || '').trim().toLowerCase()
            .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
        const base = `orow-${slug || 'row'}`;
        let id = base;
        for (let n = 2; (rows || []).some(row => row.id === id && titleKey(row.name) !== titleKey(name)); n++) {
            id = `${base}-${n}`;
        }
        return id;
    }

    /**
     * Keep the outline's rows on the project: one row per chapter of the outline,
     * merged by name, so importing the same sheet again updates the rows it holds.
     * @param {Object} app - Alpine app instance
     * @param {Object[]} chapters - Rows from OutlineCsv.csvToChapters
     * @returns {Promise<Object[]>} - The rows the project now holds
     */
    async function keepRows(app, chapters) {
        const project = app && app.currentProject;
        if (!project) return [];
        const rows = (project.outline || []).map(row => ({ ...row }));
        for (const chapter of chapters || []) {
            const name = text(chapter.title);
            if (!name) continue;
            const kept = {
                id: rowId(name, rows),
                name,
                beats: [...(chapter.beats || [])],
                sceneTitles: [...(chapter.sceneTitles || [])],
                fields: { ...(chapter.fields || {}) }
            };
            const at = rows.findIndex(row => row.id === kept.id || titleKey(row.name) === titleKey(name));
            if (at === -1) rows.push(kept);
            else rows[at] = kept;
        }
        return saveRows(app, rows);
    }

    /**
     * Keep the rows on the project: they are the outline the Chapter Options dialog
     * links a chapter to, so they outlive the session.
     * @param {Object} app - Alpine app instance
     * @param {Object[]} rows - The rows the project now holds
     * @returns {Promise<Object[]>} - The rows
     */
    async function saveRows(app, rows) {
        const project = app && app.currentProject;
        if (!project) return rows || [];
        project.outline = rows;
        try {
            await db.projects.update(project.id, {
                outline: rows, modified: new Date(), updatedAt: Date.now()
            });
        } catch (error) {
            console.warn('Failed to keep the project outline:', error);
        }
        return rows;
    }

    /**
     * The outline row one chapter is written from, as a row of the shape keepRows
     * takes: a chapter carries the outline it was written from in its fields, and
     * its scenes carry the beats.
     * @param {Object} chapter
     * @returns {Object} - The row the chapter describes
     */
    function rowForChapter(chapter) {
        const csv = window.OutlineCsv;
        const fields = { ...((chapter && chapter.fields) || {}) };
        const scenes = (chapter && chapter.scenes) || [];
        const beats = !csv ? []
            : scenes.length ? csv.beatsOf(scenes) : csv.beatsIn(fields);
        const sceneTitles = !csv ? []
            : scenes.length
                ? scenes.map(scene => text(scene.title)).filter(Boolean)
                : csv.sceneTitlesIn(fields);
        return { title: text(chapter && chapter.title), beats, sceneTitles, fields };
    }

    /**
     * The outline a project's chapters describe, one row per chapter, in order.
     * @param {Object} app - Alpine app instance
     * @returns {Object[]} - Rows of the shape keepRows takes
     */
    function rowsFromChapters(app) {
        return ((app && app.chapters) || []).map(rowForChapter).filter(row => row.title);
    }

    /**
     * The row of the kept rows a chapter belongs to: the row it is linked to, the
     * row its name makes, or the row in its place among the chapters -- the
     * outline's rows run one per chapter, in the order the chapters run, so a
     * chapter past the last row is given the last row rather than none.
     * @param {Object} chapter
     * @param {Object[]} rows - The rows the project holds
     * @param {Object[]} [chapters] - The project's chapters, in story order
     * @returns {Object|null} - The row, or null when the project holds none
     */
    function rowOfChapter(chapter, rows, chapters) {
        const held = rows || [];
        if (!chapter || !held.length) return null;
        if (chapter.outlineId) {
            const linked = held.find(row => row.id === chapter.outlineId);
            if (linked) return linked;
        }
        const title = text(chapter.title);
        if (title) {
            const named = held.find(row => row.id === rowId(title, held));
            if (named) return named;
        }
        const at = (chapters || []).findIndex(item => item.id === chapter.id);
        if (at === -1) return null;
        return held[Math.min(at, held.length - 1)];
    }

    /**
     * The whole book's outline as the project holds it: every row an import or a
     * generated outline left on the project, and a row built from the chapter
     * itself for every chapter past those rows, so the rows cover every chapter
     * the project has made. A chapter that already has a row is left alone, rows
     * whose chapter is gone stay where they are, and a project whose rows cover
     * its chapters is not written to at all.
     * @param {Object} app - Alpine app instance
     * @returns {Promise<Object[]>} - The rows the project now holds
     */
    async function adoptChapters(app) {
        if (!app || !app.currentProject) return [];
        const held = app.currentProject.outline || [];
        const chapters = ((app.chapters) || []).filter(chapter => text(chapter.title));
        if (!chapters.length) return held;
        const rows = held.map(row => ({ ...row }));
        const made = new Set();
        for (const chapter of chapters) {
            const at = chapters.indexOf(chapter);
            const named = chapter.outlineId && rows.some(row => row.id === chapter.outlineId);
            const titled = titleKey(text(chapter.title));
            if (named || made.has(titled)) continue;
            // The row in this chapter's place, and the row its own name makes: a
            // chapter either already has one of them or is given a row of its own.
            if (at < rows.length) continue;
            if (rows.some(row => row.id === rowId(text(chapter.title), rows))) continue;
            const row = rowForChapter(chapter);
            rows.push({
                id: rowId(text(chapter.title), rows),
                name: text(chapter.title),
                beats: row.beats,
                sceneTitles: row.sceneTitles,
                fields: row.fields
            });
            made.add(titled);
        }
        if (rows.length === held.length) return held;
        return saveRows(app, rows);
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
        keepRows,
        adoptChapters,
        rowsFromChapters,
        rowForChapter,
        rowOfChapter,
        rowId,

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
            // The row of this outline each row belongs to, and the chapter linked to
            // it: a chapter linked to a row is that row's chapter whatever it has
            // been renamed to, so the link is followed before the title match.
            const rowIds = new Map();
            for (const row of chapters) {
                const id = rowId(row.title, app.currentProject.outline || []);
                rowIds.set(titleKey(row.title), id);
                const linked = (existingChapters || []).find(chapter => chapter.outlineId === id);
                if (linked) byTitle.set(titleKey(row.title), linked);
            }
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
                // The row this chapter is the outline's chapter of: a chapter keeps
                // the link, so the next import of the same outline finds it again.
                const link = {
                    outlineId: rowIds.get(titleKey(row.title)) || '',
                    outlineName: text(row.title)
                };
                let chapter = byTitle.get(titleKey(row.title));
                if (chapter) {
                    await db.chapters.update(chapter.id, {
                        fields,
                        ...link,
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
                        fields,
                        ...link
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

            // The outline itself is kept on the project, so its rows can be linked
            // to chapters now and later
            await keepRows(app, chapters);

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

        /**
         * Link a chapter to a row of the project's outline, or take the link off
         * with an empty row id. The row gives the chapter its plan -- its beats and
         * the sheet's own columns -- and a chapter with no scenes of its own takes
         * the row's beats as its scenes.
         * @param {Object} app - Alpine app instance
         * @param {Object} chapter
         * @param {string} rowId - The row to link to, or '' for no link
         * @returns {Promise<string>} - What it did, for the dialog to say
         */
        async linkChapter(app, chapter, rowId) {
            if (!app || !app.currentProject || !chapter || !window.OutlineCsv) return '';
            const row = (app.currentProject.outline || []).find(item => item.id === rowId) || null;
            // The panel's fields and the chapter's own text are the writer's: land
            // them before the row's plan takes their place.
            if (window.Save && typeof window.Save.flush === 'function') await window.Save.flush(app);

            const fields = row ? { ...row.fields } : {};
            const link = { outlineId: row ? row.id : '', outlineName: row ? row.name : '' };
            chapter.fields = fields;
            chapter.outlineId = link.outlineId;
            chapter.outlineName = link.outlineName;
            await db.chapters.update(chapter.id, {
                fields, ...link, modified: new Date(), updatedAt: Date.now()
            });

            let added = 0;
            const beats = row ? window.OutlineCsv.scenesFromBeats(row.beats, row.sceneTitles) : [];
            if (row && beats.length && !(chapter.scenes || []).length) {
                const landed = await landScenes(app, chapter, planScenes(beats, []), {
                    settings: window.OutlineCsv.povSettings(fields),
                    known: new Map(),
                    stamp: Date.now(),
                    idPrefix: 'l-',
                    nextOrder: 0
                });
                added = landed.added;
            }

            await settle(app, app.currentProject.id, Date.now());
            if (!row) return `"${chapter.title}" is not linked to the outline any more`;
            return added
                ? `Linked to "${row.name}": its ${count(added, 'beat', 'beats')} are now this chapter's scenes`
                : `Linked to "${row.name}": the chapter's plan is that row of the outline`;
        },

    };

    // Export to window
    window.OutlineManager = OutlineManager;

    // Expose test helpers
    window.__test = window.__test || {};
    window.__test.OutlineManager = OutlineManager;
})();
