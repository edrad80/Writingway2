// Beat Mentions: the @[Title] and #[Title] mentions a scene's beat can carry.
// A beat written as "Mira pays at @[The Bell Docks] before #[The long walk home]"
// pulls that compendium entry's text and that scene's summary into the prompt the
// chapter draft writes the scene from, so the passage keeps to what the entry and
// the other scene hold.
//
// The mentions are typed into the beat row rather than picked from a menu: the
// beat is a row in the chapter strip, not a box with a search behind it. The
// wording a mention has to match is the entry's or the scene's title.
(function () {
    const BeatMentions = {
        /**
         * The compendium entries a beat names, with the entries marked
         * alwaysInContext, which ride with every passage.
         * @param {Object} app - Alpine app instance
         * @param {string} beatText - The beat to read
         * @returns {Promise<Array>} The entries
         */
        async resolveCompendiumEntriesFromBeat(app, beatText) {
            const projectId = app.currentProject?.id;
            if (!projectId) return [];
            const entries = await db.compendium.where('projectId').equals(projectId).toArray();
            const ids = resolveMentionIds(entries, beatText, /@\[([^\]]+)\]/g);
            // The older mention shape a writer's pasted text may still carry.
            for (const [, id] of (beatText || '').matchAll(/\[\[comp:([^\]]+)\]\]/g)) ids.add(id);
            return entries.filter(entry => entry.alwaysInContext === true || ids.has(entry.id));
        },

        /**
         * The summaries of the scenes a beat names, for the ones that have a
         * summary to give.
         * @param {Object} app - Alpine app instance
         * @param {string} beatText - The beat to read
         * @returns {Promise<Array>} The scenes, as { id, title, summary }
         */
        async resolveSceneSummariesFromBeat(app, beatText) {
            const projectId = app.currentProject?.id;
            if (!projectId || !beatText) return [];
            const scenes = await db.scenes.where('projectId').equals(projectId).toArray();
            const ids = resolveMentionIds(scenes, beatText, /#\[([^\]]+)\]/g);
            return scenes.filter(scene => ids.has(scene.id) && scene.summary)
                .map(({ id, title, summary }) => ({ id, title, summary }));
        }
    };

    // The ids a mention names: by title, and only when exactly one row answers to
    // it, so an ambiguous title pulls nothing rather than the wrong thing.
    function resolveMentionIds(rows, beat, pattern) {
        const ids = new Set();
        for (const [, title] of (beat || '').matchAll(pattern)) {
            const matches = rows.filter(row => row.title === title);
            if (matches.length === 1) ids.add(matches[0].id);
        }
        return ids;
    }

    // Export to window
    window.BeatMentions = BeatMentions;

    // Expose test helpers
    window.__test = window.__test || {};
    window.__test.BeatMentions = BeatMentions;
})();
