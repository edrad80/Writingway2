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

// Repairs for data imported from the old local database, remembered in ww_meta
// so each runs once. The orphan scene repair used to run in the browser on every
// start, where reading every scene to find the few without a projectId cost a
// full-table pull before the app was usable.
const ORPHAN_SCENE_REPAIR = 'orphan-scene-project-ids';

let ready = null;

async function runOneTimeRepairs(db) {
    const applied = await db.query('SELECT 1 FROM ww_meta WHERE key = $1', [ORPHAN_SCENE_REPAIR]);
    if (applied.length) return;
    // A scene saved without a projectId is invisible to the project it belongs to
    // (everything is read by projectId). Take it from the scene's chapter...
    await db.query(`
        UPDATE ww_records s
           SET data = jsonb_set(s.data, '{projectId}', to_jsonb(c.project_id), true),
               project_id = c.project_id
          FROM ww_records c
         WHERE s.store = 'scenes' AND s.project_id IS NULL
           AND c.store = 'chapters' AND c.id = (s.data ->> 'chapterId')
           AND c.project_id IS NOT NULL`, []);
    // ...and, for a scene whose chapter is gone or itself orphaned, fall back to
    // the earliest project, which is what the browser repair did.
    await db.query(`
        UPDATE ww_records s
           SET data = jsonb_set(s.data, '{projectId}', to_jsonb(p.id), true),
               project_id = p.id
          FROM (SELECT id FROM ww_records WHERE store = 'projects' ORDER BY saved_at ASC, id ASC LIMIT 1) p
         WHERE s.store = 'scenes' AND s.project_id IS NULL`, []);
    await db.query('INSERT INTO ww_meta (key) VALUES ($1) ON CONFLICT (key) DO NOTHING', [ORPHAN_SCENE_REPAIR]);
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

module.exports = { database, SCHEMA };
