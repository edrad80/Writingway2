// Atomic project restore/import: validates a snapshot, then replaces the
// project's rows and scene manuscripts in one transaction.
const { requireAuth } = require('./_lib/auth');
const { handler, readJson, sendJson, HttpError } = require('./_lib/http');
const { database } = require('./_lib/store');
const records = require('./_lib/records');
const { placeholders } = require('./_lib/sql');

const COLLECTIONS = ['chapters', 'scenes', 'compendium', 'prompts', 'codex', 'promptHistory', 'workshopSessions'];

function validate(projectId, data) {
    if (!projectId || data?.project?.id !== projectId ||
        !Array.isArray(data.chapters) || !Array.isArray(data.scenes) ||
        !data.sceneContents || typeof data.sceneContents !== 'object' || Array.isArray(data.sceneContents)) {
        throw new HttpError(400, 'Backup data is incomplete or belongs to a different project');
    }
    const rows = [];
    for (const name of COLLECTIONS) {
        if (!Object.hasOwn(data, name)) continue;
        const items = data[name];
        const valid = Array.isArray(items) && items.every(row =>
            row && ['string', 'number'].includes(typeof row.id) && row.id !== '' && row.projectId === projectId);
        if (!valid || new Set(items.map(row => row.id)).size !== items.length) {
            throw new HttpError(400, `Invalid ${name} in backup`);
        }
        rows.push([name, items]);
    }
    const ids = new Set(data.scenes.map(scene => String(scene.id)));
    const content = Object.entries(data.sceneContents);
    if (content.length !== ids.size || content.some(([id, text]) => !ids.has(id) || typeof text !== 'string')) {
        throw new HttpError(400, 'Backup scene contents do not match its scenes');
    }
    return rows;
}

module.exports = handler(async (req, res) => {
    requireAuth(req);
    if (req.method !== 'POST') throw new HttpError(405, 'Method not allowed');
    const { projectId, data } = await readJson(req);
    const id = String(projectId ?? '');
    const rows = validate(projectId, data);

    const db = await database();
    await db.transaction(async tx => {
        const existing = await tx.query('SELECT id FROM ww_records WHERE store = $1 AND project_id = $2', ['scenes', id]);
        const existingIds = existing.map(row => row.id);
        if (existingIds.length) {
            await tx.query(`DELETE FROM ww_records WHERE store = $1 AND id IN (${placeholders(existingIds, 2)})`, ['content', ...existingIds]);
        }
        const updatedAt = Math.max(Date.now(), ...(await tx.query('SELECT data FROM ww_records WHERE store = $1 AND project_id = $2', ['scenes', id]))
            .map(row => (row.data.updatedAt || 0) + 1));
        for (const [name, items] of rows) {
            await tx.query('DELETE FROM ww_records WHERE store = $1 AND project_id = $2', [name, id]);
            for (const row of items) await records.add(name, { ...row, updatedAt }, tx);
        }
        for (const scene of data.scenes) {
            const text = data.sceneContents[scene.id];
            await records.add('content', {
                sceneId: scene.id, text, updatedAt,
                wordCount: text.trim() ? text.trim().split(/\s+/).length : 0
            }, tx);
        }
        await records.put('projects', { ...data.project, updatedAt }, tx);
    });

    sendJson(res, 200, { ok: true });
});
