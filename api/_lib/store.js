// Postgres access for the hosted app. Uses DATABASE_URL (Neon or any Postgres);
// without it, local development falls back to an embedded PGlite database.
const SCHEMA = `
CREATE TABLE IF NOT EXISTS ww_records (
    store text NOT NULL,
    id text NOT NULL,
    project_id text,
    data jsonb NOT NULL,
    saved_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (store, id)
);
CREATE INDEX IF NOT EXISTS ww_records_project ON ww_records (store, project_id);
CREATE TABLE IF NOT EXISTS ww_backups (
    id text PRIMARY KEY,
    project_id text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    size integer NOT NULL,
    data jsonb NOT NULL
);
CREATE INDEX IF NOT EXISTS ww_backups_project ON ww_backups (project_id, created_at DESC);
CREATE TABLE IF NOT EXISTS ww_meta (
    key text PRIMARY KEY,
    applied_at timestamptz NOT NULL DEFAULT now()
);
`;

// Repairs for data that predates the current shape, remembered in ww_meta so each
// runs once. They used to be done in the browser on every start, where the work
// cost a full-table read before the app was usable.
const REPAIRS = [
    {
        // Every row carries its project in the project_id column, which is what a
        // project read filters on (indexed as ww_records (store, project_id)). A row
        // written before the column existed has only the copy in its JSON.
        key: 'project-id-column-backfill',
        statements: [`
            UPDATE ww_records
               SET project_id = data ->> 'projectId'
             WHERE project_id IS NULL AND data ? 'projectId'`]
    },
    {
        // A scene saved without a projectId is invisible to the project it belongs
        // to. Take the project from the scene's chapter, and, for a scene whose
        // chapter is gone or itself orphaned, fall back to the earliest project.
        key: 'orphan-scene-project-ids',
        statements: [`
            UPDATE ww_records s
               SET data = jsonb_set(s.data, '{projectId}', to_jsonb(c.project_id), true),
                   project_id = c.project_id
              FROM ww_records c
             WHERE s.store = 'scenes' AND s.project_id IS NULL
               AND c.store = 'chapters' AND c.id = (s.data ->> 'chapterId')
               AND c.project_id IS NOT NULL`, `
            UPDATE ww_records s
               SET data = jsonb_set(s.data, '{projectId}', to_jsonb(p.id), true),
                   project_id = p.id
              FROM (SELECT id FROM ww_records WHERE store = 'projects' ORDER BY saved_at ASC, id ASC LIMIT 1) p
             WHERE s.store = 'scenes' AND s.project_id IS NULL`]
    }
];

let ready = null;

async function runOneTimeRepairs(db) {
    const keys = REPAIRS.map(repair => repair.key);
    const listed = keys.map((_, index) => `$${index + 1}`).join(', ');
    const applied = new Set((await db.query(`SELECT key FROM ww_meta WHERE key IN (${listed})`, keys))
        .map(row => row.key));
    for (const repair of REPAIRS) {
        if (applied.has(repair.key)) continue;
        for (const statement of repair.statements) await db.query(statement, []);
        await db.query('INSERT INTO ww_meta (key) VALUES ($1) ON CONFLICT (key) DO NOTHING', [repair.key]);
    }
}

async function connectPostgres(url) {
    const { Pool } = require('pg');
    const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
    const pool = new Pool({ connectionString: url, max: 3, ssl: local ? false : { rejectUnauthorized: true } });
    return {
        query: async (sql, params) => (await pool.query(sql, params)).rows,
        async transaction(fn) {
            const client = await pool.connect();
            try {
                await client.query('BEGIN');
                const result = await fn({ query: async (sql, params) => (await client.query(sql, params)).rows });
                await client.query('COMMIT');
                return result;
            } catch (error) {
                await client.query('ROLLBACK').catch(() => {});
                throw error;
            } finally {
                client.release();
            }
        },
        exec: sql => pool.query(sql)
    };
}

async function connectPglite() {
    if (process.env.VERCEL) throw new Error('DATABASE_URL is not configured');
    const { PGlite } = await import('@electric-sql/pglite');
    const pg = new PGlite(process.env.PGLITE_DIR || undefined);
    await pg.waitReady;
    return {
        query: async (sql, params) => (await pg.query(sql, params)).rows,
        transaction: fn => pg.transaction(tx => fn({ query: async (sql, params) => (await tx.query(sql, params)).rows })),
        exec: sql => pg.exec(sql)
    };
}

function database() {
    ready ||= (async () => {
        const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
        const db = url ? await connectPostgres(url) : await connectPglite();
        await db.exec(SCHEMA);
        await runOneTimeRepairs(db);
        return db;
    })().catch(error => {
        ready = null;
        throw error;
    });
    return ready;
}

module.exports = { database, SCHEMA, runOneTimeRepairs };
