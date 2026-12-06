// Generic record endpoint backing the client's db.<table> shim.
const { requireAuth } = require('../_lib/auth');
const { handler, readJson, sendJson, query, HttpError } = require('../_lib/http');
const records = require('../_lib/records');

function tableName(req) {
    if (req.query && req.query.table) return String(req.query.table);
    const path = new URL(req.url, 'http://localhost').pathname;
    return decodeURIComponent(path.split('/').filter(Boolean).pop() || '');
}

async function runQuery(req, table) {
    const params = query(req);
    if (params.id !== undefined) return records.list(table, { id: params.id });
    if (params.ids !== undefined) return records.list(table, { ids: JSON.parse(params.ids || '[]') });
    const where = params.where ? JSON.parse(params.where) : undefined;
    return records.list(table, { where });
}

module.exports = handler(async (req, res) => {
    requireAuth(req);
    const table = records.assertTable(tableName(req));

    if (req.method === 'GET') {
        sendJson(res, 200, { ok: true, rows: await runQuery(req, table) });
        return;
    }
    if (req.method !== 'POST') throw new HttpError(405, 'Method not allowed');

    const body = await readJson(req);
    const op = body.op;
    switch (op) {
        case 'query':
            sendJson(res, 200, { ok: true, rows: await records.list(table, { where: body.where, ids: body.ids, id: body.id }) });
            return;
        case 'add':
            sendJson(res, 200, { ok: true, row: await records.add(table, body.record) });
            return;
        case 'put':
            sendJson(res, 200, { ok: true, row: await records.put(table, body.record) });
            return;
        case 'update':
            sendJson(res, 200, { ok: true, count: await records.update(table, body.id, body.patch) });
            return;
        case 'delete':
            sendJson(res, 200, { ok: true, count: await records.remove(table, body.id) });
            return;
        case 'bulkAdd':
            for (const record of body.records || []) await records.add(table, record);
            sendJson(res, 200, { ok: true });
            return;
        case 'bulkPut':
            for (const record of body.records || []) await records.put(table, record);
            sendJson(res, 200, { ok: true });
            return;
        case 'bulkDelete':
            for (const id of body.ids || []) await records.remove(table, id);
            sendJson(res, 200, { ok: true });
            return;
        default:
            throw new HttpError(400, `Unknown operation: ${op}`);
    }
});
