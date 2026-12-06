// Table operations shared by the hosted API and the local dev server.
// Every row lives in ww_records as { store, id, project_id, data } so the
// existing client records (which have arbitrary fields) round-trip unchanged.
const { database } = require('./store');
const { HttpError } = require('./http');

const TABLES = ['projects', 'chapters', 'scenes', 'content', 'prompts', 'codex', 'compendium', 'promptHistory', 'workshopSessions'];
// The content table is keyed by sceneId rather than id.
const KEY_FIELD = { content: 'sceneId' };

function assertTable(table) {
    if (!TABLES.includes(table)) throw new HttpError(404, `Unknown table: ${table}`);
    return table;
}

function keyOf(table, record) {
    if (!record || typeof record !== 'object') throw new HttpError(400, 'Invalid record');
    const value = record[KEY_FIELD[table] || 'id'];
    if (value === undefined || value === null || value === '') {
        throw new HttpError(400, `Record is missing its key`);
    }
    return String(value);
}

function projectIdOf(record) {
    const value = record?.projectId;
    return value === undefined || value === null ? null : String(value);
}

function placeholders(values, start = 1) {
    return values.map((_, index) => `$${start + index}`).join(', ');
}

async function list(table, { where, ids, id } = {}, run) {
    const db = run || (await database());
    if (id !== undefined && id !== null) {
        const rows = await db.query('SELECT data FROM ww_records WHERE store = $1 AND id = $2', [table, String(id)]);
        return rows.map(row => row.data);
    }
    if (Array.isArray(ids)) {
        if (!ids.length) return [];
        const keys = ids.map(String);
        const rows = await db.query(`SELECT data FROM ww_records WHERE store = $1 AND id IN (${placeholders(keys, 2)})`, [table, ...keys]);
        return rows.map(row => row.data);
    }
    let sql = 'SELECT data FROM ww_records WHERE store = $1';
    const params = [table];
    if (where && typeof where === 'object') {
        for (const [field, value] of Object.entries(where)) {
            if (value === undefined) continue;
            // The one field with a column of its own. Filtering a project there is a
            // lookup in ww_records (store, project_id) rather than reading the JSON
            // of every row in the store, which is what the rest of the fields need.
            const column = field === 'projectId' ? 'project_id' : null;
            // A list of values is one request for many records, which is what a
            // caller wants when it is loading the rows behind a list of ids.
            if (Array.isArray(value)) {
                if (!value.length) return [];
                if (column) {
                    sql += ` AND ${column} IN (${placeholders(value, params.length + 1)})`;
                    params.push(...value.map(String));
                } else {
                    sql += ` AND data ->> $${params.length + 1} IN (${placeholders(value, params.length + 2)})`;
                    params.push(field, ...value.map(String));
                }
                continue;
            }
            if (column) {
                sql += ` AND ${column} = $${params.length + 1}`;
                params.push(String(value));
                continue;
            }
            sql += ` AND data ->> $${params.length + 1} = $${params.length + 2}`;
            params.push(field, String(value));
        }
    }
    const rows = await db.query(sql, params);
    return rows.map(row => row.data);
}

async function add(table, record, run) {
    const db = run || (await database());
    const id = keyOf(table, record);
    const rows = await db.query(
        'INSERT INTO ww_records (store, id, project_id, data) VALUES ($1, $2, $3, $4::jsonb) ON CONFLICT (store, id) DO NOTHING RETURNING id',
        [table, id, projectIdOf(record), JSON.stringify(record)]);
    if (!rows.length) throw new HttpError(409, `A record with id ${id} already exists in ${table}`);
    return record;
}

async function put(table, record, run) {
    const db = run || (await database());
    const id = keyOf(table, record);
    await db.query(
        'INSERT INTO ww_records (store, id, project_id, data) VALUES ($1, $2, $3, $4::jsonb) ON CONFLICT (store, id) DO UPDATE SET data = EXCLUDED.data, project_id = EXCLUDED.project_id, saved_at = now()',
        [table, id, projectIdOf(record), JSON.stringify(record)]);
    return record;
}

async function update(table, id, patch, run) {
    const db = run || (await database());
    if (!patch || typeof patch !== 'object') throw new HttpError(400, 'Invalid patch');
    const rows = await db.query(
        `UPDATE ww_records SET data = data || $3::jsonb,
            project_id = COALESCE(($3::jsonb) ->> 'projectId', project_id), saved_at = now()
         WHERE store = $1 AND id = $2 RETURNING id`,
        [table, String(id), JSON.stringify(patch)]);
    return rows.length;
}

async function remove(table, id, run) {
    const db = run || (await database());
    const rows = await db.query('DELETE FROM ww_records WHERE store = $1 AND id = $2 RETURNING id', [table, String(id)]);
    return rows.length;
}

module.exports = { TABLES, KEY_FIELD, assertTable, keyOf, projectIdOf, list, add, put, update, remove };
