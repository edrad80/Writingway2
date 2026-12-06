// Simple Compendium module backed by the shared `db` client defined in src/db.js
(function () {
    // The text an entry contributes to AI context and search: the per-column
    // fields a character sheet fills in, then the free-text body.
    function entryText(entry) {
        if (!entry) return '';
        const parts = [];
        for (const [name, value] of Object.entries(entry.fields || {})) {
            const text = String(value || '').trim();
            if (text) parts.push(name + ': ' + text);
        }
        const body = String(entry.body || '').trim();
        if (body) parts.push(body);
        return parts.join('\n');
    }

    try {
        const Compendium = {
            entryText,

            async createEntry(projectId, { category = 'lore', title = '', body = '', summary = '', tags = [], fields = {}, order = 0 } = {}) {
                const id = Date.now().toString() + '-' + Math.random().toString(36).slice(2, 8);
                const now = new Date();
                const entry = { id, projectId, category, title, body, summary, tags: (tags || []).slice(0, 10), fields: fields || {}, created: now, modified: now, order };
                await db.compendium.add(entry);
                return entry;
            },

            async updateEntry(id, updates) {
                updates.modified = new Date();
                await db.compendium.update(id, updates);
                return db.compendium.get(id);
            },

            async deleteEntry(id) {
                await db.compendium.delete(id);
            },

            async getEntry(id) {
                return db.compendium.get(id);
            },

            async listByCategory(projectId, category) {
                return db.compendium.where({ projectId, category }).sortBy('order');
            },

            async search(projectId, q, options = {}) {
                q = (q || '').trim().toLowerCase();
                const limit = options.limit || 20;
                if (!q) {
                    return (await db.compendium.where('projectId').equals(projectId).limit(limit).toArray()) || [];
                }
                const all = await db.compendium.where('projectId').equals(projectId).toArray();
                const results = all.filter(e => {
                    const hay = ((e.title || '') + '\n' + (e.tags || []).join(' ') + '\n' + entryText(e)).toLowerCase();
                    return hay.indexOf(q) !== -1;
                }).slice(0, limit);
                return results;
            },

            async summaries(projectId, ids = []) {
                const out = {};
                for (const id of ids) {
                    const e = await db.compendium.get(id);
                    if (!e) continue;
                    if (e.summary && e.summary.length > 10) out[id] = e.summary;
                    else {
                        const text = entryText(e);
                        out[id] = text.slice(0, 300) + (text.length > 300 ? '…' : '');
                    }
                }
                return out;
            },

            async export(projectId) {
                return db.compendium.where('projectId').equals(projectId).toArray();
            },

            async import(projectId, items = [], opts = { merge: true }) {
                const added = [];
                for (const it of items) {
                    const entry = Object.assign({}, it);
                    entry.projectId = projectId;
                    entry.id = entry.id || (Date.now().toString() + '-' + Math.random().toString(36).slice(2, 6));
                    entry.created = entry.created ? new Date(entry.created) : new Date();
                    entry.modified = new Date();
                    await db.compendium.put(entry);
                    added.push(entry);
                }
                return added;
            }
        };

        window.Compendium = Compendium;

        // Test helper
        window.__test = window.__test || {};
        window.__test.seedCompendium = async function (projectId, entries) {
            const created = [];
            for (const e of (entries || [])) {
                const en = await Compendium.createEntry(projectId, e);
                created.push(en);
            }
            return created;
        };
    } catch (e) {
        console.warn('Failed to attach Compendium module:', e && e.message ? e.message : e);
    }
})();
