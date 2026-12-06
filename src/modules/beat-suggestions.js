// What a beat probably needs but does not name.
//
// A writer can pull context in by hand, from the Context Panel or with @name and
// #scene in the beat itself. This module reads what the beat says and what the
// scene it belongs to is about, and offers the entries and scene summaries that
// look like they belong in the prompt without anyone having asked for them: the
// point of view character's own entry, titles written out in the beat, and
// anything sharing a tag with the scene being written.
//
// Nothing is included without a click. A suggestion is only ever a suggestion.
(function () {
    // The signals, strongest first: the character the scene follows, a name the
    // writer actually typed, then what the scene is tagged with.
    const SIGNALS = ['pov', 'beat', 'tag'];

    // How many suggestions the panel offers at once. More than a handful stops
    // being a shortlist and starts being a second list of everything.
    const LIMIT = 6;

    const escapeRegExp = value => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    const sameName = (title, name) =>
        String(title || '').trim().toLowerCase() === String(name || '').trim().toLowerCase();

    /**
     * Whether the writer wrote this title in the beat, without the @[ ] markup.
     * Whole words only, so "Sable" does not answer for "Sables".
     * @param {string} title
     * @param {string} beat
     * @returns {boolean}
     */
    function namedInBeat(title, beat) {
        const name = String(title || '').trim();
        if (!name || !beat) return false;
        const word = '[^\\p{L}\\p{N}_]';
        return new RegExp(`(^|${word})${escapeRegExp(name)}(${word}|$)`, 'iu').test(beat);
    }

    const tagsOf = row => (Array.isArray(row && row.tags) ? row.tags : [])
        .map(tag => String(tag || '').trim()).filter(Boolean);

    const modesPicked = map => Object.entries(map || {}).filter(([, mode]) => !!mode).map(([id]) => id);

    // The rows the panel already includes, so they are not suggested back.
    async function alreadyIncluded(app, beat) {
        const panel = app.contextPanel || {};
        const compendiumIds = new Set(panel.compendiumIds || []);
        const compendiumTags = new Set(panel.compendiumTags || []);
        const sceneIds = new Set(modesPicked(panel.scenes));
        const chapterIds = new Set(modesPicked(panel.chapters));
        const sceneTags = new Set(panel.tags || []);
        // A mention in the beat, or an entry that is always sent, is in the prompt
        // already: the app resolves those the same way the prompt does.
        if (window.BeatMentions) {
            for (const entry of await window.BeatMentions.resolveCompendiumEntriesFromBeat(app, beat)) {
                compendiumIds.add(entry.id);
            }
            for (const scene of await window.BeatMentions.resolveSceneSummariesFromBeat(app, beat)) {
                sceneIds.add(scene.id);
            }
        }
        return { compendiumIds, compendiumTags, sceneIds, chapterIds, sceneTags };
    }

    /**
     * The compendium entries and scene summaries a beat probably needs.
     * @param {Object} app - Alpine app instance
     * @param {string} beat - What happens next
     * @returns {Promise<Object[]>} - { id, kind, title, category, signal, reason },
     *  strongest signal first, then by title
     */
    async function suggest(app, beat) {
        const projectId = app.currentProject?.id;
        const scene = app.currentScene;
        if (!projectId || !scene) return [];

        let entries = [];
        let scenes = [];
        try {
            entries = (await db.compendium.where('projectId').equals(projectId).toArray()) || [];
            scenes = (await db.scenes.where('projectId').equals(projectId).toArray()) || [];
        } catch (e) {
            return [];
        }

        const taken = await alreadyIncluded(app, beat);
        const pov = String(scene.povCharacter || '').trim();
        const sceneTags = tagsOf(scene);
        const found = [];

        // The point of view character's own entry, when the scene names them.
        if (pov) {
            for (const entry of entries) {
                if (sameName(entry.title, pov)) {
                    found.push({ row: entry, kind: 'compendium', signal: 'pov', reason: 'the point of view character' });
                }
            }
        }

        // Names the writer typed out in the beat.
        for (const entry of entries) {
            if (namedInBeat(entry.title, beat)) {
                found.push({ row: entry, kind: 'compendium', signal: 'beat', reason: 'named in the beat' });
            }
        }
        for (const other of scenes) {
            if (other.id !== scene.id && other.summary && namedInBeat(other.title, beat)) {
                found.push({ row: other, kind: 'scene', signal: 'beat', reason: 'named in the beat' });
            }
        }

        // What the scene itself is tagged with.
        for (const tag of sceneTags) {
            const shared = value => tagsOf(value).some(other => other.toLowerCase() === tag.toLowerCase());
            for (const entry of entries) {
                if (shared(entry)) {
                    found.push({ row: entry, kind: 'compendium', signal: 'tag', reason: `tagged "${tag}"`, tag });
                }
            }
            for (const other of scenes) {
                if (other.id !== scene.id && other.summary && shared(other)) {
                    found.push({ row: other, kind: 'scene', signal: 'tag', reason: `tagged "${tag}"`, tag });
                }
            }
        }

        // One line per row, keeping the strongest reason it was found, and leaving
        // out anything the panel already includes.
        const byRow = new Map();
        for (const item of found) {
            const key = item.kind + ':' + item.row.id;
            if (byRow.has(key)) continue;
            if (item.kind === 'scene' && (taken.sceneIds.has(item.row.id) || taken.chapterIds.has(item.row.chapterId))) continue;
            if (item.kind === 'compendium') {
                if (taken.compendiumIds.has(item.row.id)) continue;
                if (taken.compendiumTags.size && tagsOf(item.row).some(tag => taken.compendiumTags.has(tag))) continue;
            } else if (taken.sceneTags.size && tagsOf(item.row).some(tag => taken.sceneTags.has(tag))) continue;
            byRow.set(key, item);
        }

        return [...byRow.values()]
            .sort((one, other) => SIGNALS.indexOf(one.signal) - SIGNALS.indexOf(other.signal)
                || String(one.row.title).localeCompare(String(other.row.title)))
            .slice(0, LIMIT)
            .map(item => ({
                id: item.row.id,
                kind: item.kind,
                title: item.row.title || (item.kind === 'scene' ? 'Untitled Scene' : 'Untitled entry'),
                category: item.kind === 'compendium' ? item.row.category : undefined,
                signal: item.signal,
                reason: item.reason
            }));
    }

    /**
     * Put one suggestion into the context panel, the way the writer would by hand.
     * @param {Object} app - Alpine app instance
     * @param {Object} item - A suggestion from suggest()
     */
    function include(app, item) {
        if (!item || !app.contextPanel) return;
        if (item.kind === 'scene') {
            app.contextPanel.scenes[item.id] = 'summary';
        } else if (!app.contextPanel.compendiumIds.includes(item.id)) {
            app.contextPanel.compendiumIds.push(item.id);
        }
        app.saveContextPanel();
    }

    window.BeatSuggestions = { SIGNALS, LIMIT, namedInBeat, suggest, include };

    // Expose test helpers
    window.__test = window.__test || {};
    window.__test.BeatSuggestions = window.BeatSuggestions;
})();
