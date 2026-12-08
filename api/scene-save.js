// Atomic scene save: scene metadata and manuscript text commit together, with
// the same cross-tab conflict check the browser client already ran.
const { requireAuth } = require('./_lib/auth');
const { handler, readJson, sendJson, HttpError } = require('./_lib/http');
const { database } = require('./_lib/store');
const records = require('./_lib/records');

module.exports = handler(async (req, res) => {
    requireAuth(req);
    if (req.method !== 'POST') throw new HttpError(405, 'Method not allowed');
    const body = await readJson(req);
    const sceneId = body.sceneId;
    if (sceneId === undefined || sceneId === null || sceneId === '') throw new HttpError(400, 'sceneId is required');
    const id = String(sceneId);
    const text = typeof body.text === 'string' ? body.text : '';
    const settings = body.settings && typeof body.settings === 'object' ? body.settings : {};
    // What the save knows about the scene itself rather than about the prose: the
    // chapter draft marks a scene it stopped short of, and the editor's own save
    // takes that mark off. Carried apart from the settings so the two do not mix.
    const marks = body.marks && typeof body.marks === 'object' ? body.marks : {};
    const mentions = Array.isArray(body.mentions) ? body.mentions : [];

    const db = await database();
    const result = await db.transaction(async tx => {
        const sceneRows = await tx.query('SELECT data FROM ww_records WHERE store = $1 AND id = $2', ['scenes', id]);
        if (!sceneRows.length) return { missing: true };
        const previous = sceneRows[0].data;
        const contentRows = await tx.query('SELECT data FROM ww_records WHERE store = $1 AND id = $2', ['content', id]);
        const content = contentRows.length ? contentRows[0].data : null;

        const conflict =
            (body.loadedUpdatedAt != null && (previous.updatedAt || 0) > body.loadedUpdatedAt) ||
            (body.contentLoadedUpdatedAt != null && (content?.updatedAt || 0) > body.contentLoadedUpdatedAt);
        if (conflict && !body.overwrite) return { conflict: true };

        const updatedAt = Math.max(Date.now(), (previous.updatedAt || 0) + 1, (content?.updatedAt || 0) + 1);
        const modified = new Date().toISOString();
        const wordCount = text.trim() ? text.trim().split(/\s+/).length : 0;
        const patch = { ...settings, ...marks, modified, updatedAt, wordCount };
        if (mentions.length) patch.mentionedEntries = mentions;
        if (previous.summary && (content?.text || '') !== text) patch.summaryStale = true;

        await records.put('scenes', { ...previous, ...patch }, tx);
        await records.put('content', { ...(content || {}), sceneId: id, text, wordCount, modified, updatedAt }, tx);
        return { scene: { ...previous, ...patch } };
    });

    if (result.missing) throw new HttpError(404, 'Scene no longer exists');
    sendJson(res, 200, { ok: true, conflict: !!result.conflict, scene: result.scene || null });
});
