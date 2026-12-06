// Atomic project deletion: removes the project, its collection rows and the
// scene manuscripts in one transaction.
const { requireAuth } = require('./_lib/auth');
const { handler, readJson, sendJson, HttpError } = require('./_lib/http');
const { database } = require('./_lib/store');
const records = require('./_lib/records');
const { placeholders } = require('./_lib/sql');

module.exports = handler(async (req, res) => {
    requireAuth(req);
    if (req.method !== 'POST') throw new HttpError(405, 'Method not allowed');
    const { projectId } = await readJson(req);
    if (projectId === undefined || projectId === null || projectId === '') throw new HttpError(400, 'projectId is required');
    const id = String(projectId);

    const db = await database();
    const deleted = await db.transaction(async tx => {
        const sceneRows = await tx.query('SELECT id FROM ww_records WHERE store = $1 AND project_id = $2', ['scenes', id]);
        const sceneIds = sceneRows.map(row => row.id);
        if (sceneIds.length) {
            await tx.query(`DELETE FROM ww_records WHERE store = $1 AND id IN (${placeholders(sceneIds, 2)})`, ['content', ...sceneIds]);
        }
        await tx.query("DELETE FROM ww_records WHERE store <> 'projects' AND project_id = $1", [id]);
        return records.remove('projects', id, tx);
    });

    sendJson(res, 200, { ok: true, deleted });
});
