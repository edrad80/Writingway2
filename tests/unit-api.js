// API tests for the hosted database, auth and atomic endpoints.
// Runs against the embedded PGlite database (DATABASE_URL must be unset).
const test = require('node:test');
const assert = require('node:assert/strict');

process.env.APP_PASSWORD = 'test-password';
process.env.SESSION_SECRET = 'test-session-secret';
delete process.env.DATABASE_URL;
delete process.env.POSTGRES_URL;

const dbTable = require('../api/db/[table]');
const login = require('../api/login');
const sceneSave = require('../api/scene-save');
const projectDelete = require('../api/project-delete');
const projectRestore = require('../api/project-restore');

function invoke(handler, { method = 'POST', url = '/api/', query, body, cookie } = {}) {
    const req = { method, url, query, headers: cookie ? { cookie } : {} };
    if (body !== undefined) req.body = body;
    const headers = {};
    return new Promise(resolve => {
        const res = {
            statusCode: 200,
            setHeader: (name, value) => { headers[name.toLowerCase()] = value; },
            end: text => {
                let json = null;
                try { json = text ? JSON.parse(text) : null; } catch { /* not json */ }
                resolve({ status: res.statusCode, headers, json });
            }
        };
        handler(req, res);
    });
}

async function signIn() {
    const response = await invoke(login, { body: { password: 'test-password' } });
    assert.equal(response.status, 200);
    return response.headers['set-cookie'].split(';')[0];
}

const callDb = (cookie, table, message) => invoke(dbTable, { url: `/api/db/${table}`, query: { table }, body: message, cookie });

test('rejects requests without a session', async () => {
    const response = await callDb(undefined, 'projects', { op: 'query' });
    assert.equal(response.status, 401);
});

test('rejects an incorrect password', async () => {
    const response = await invoke(login, { body: { password: 'wrong' } });
    assert.equal(response.status, 401);
});

test('stores, queries and updates records', async () => {
    const cookie = await signIn();
    await callDb(cookie, 'projects', { op: 'add', record: { id: 'p1', name: 'Book', created: '1' } });
    const duplicate = await callDb(cookie, 'projects', { op: 'add', record: { id: 'p1', name: 'Dup' } });
    assert.equal(duplicate.status, 409);

    const stored = await callDb(cookie, 'projects', { op: 'query', id: 'p1' });
    assert.deepEqual(stored.json.rows, [{ id: 'p1', name: 'Book', created: '1' }]);

    await callDb(cookie, 'projects', { op: 'update', id: 'p1', patch: { name: 'Renamed' } });
    const updated = await callDb(cookie, 'projects', { op: 'query', id: 'p1' });
    assert.equal(updated.json.rows[0].name, 'Renamed');
});

test('atomic scene save resolves and reports conflicts', async () => {
    const cookie = await signIn();
    await callDb(cookie, 'scenes', { op: 'add', record: { id: 's1', projectId: 'p1', title: 'Scene', updatedAt: 100 } });
    await callDb(cookie, 'content', { op: 'add', record: { sceneId: 's1', text: '', wordCount: 0, updatedAt: 100 } });

    const saved = await invoke(sceneSave, { cookie, body: { sceneId: 's1', text: 'Hello world' } });
    assert.equal(saved.status, 200);
    assert.equal(saved.json.conflict, false);
    assert.ok(saved.json.scene.updatedAt > 100);

    const conflict = await invoke(sceneSave, { cookie, body: { sceneId: 's1', text: 'Stale', loadedUpdatedAt: 100 } });
    assert.equal(conflict.json.conflict, true);
    const overwrite = await invoke(sceneSave, { cookie, body: { sceneId: 's1', text: 'Fresh', loadedUpdatedAt: 100, overwrite: true } });
    assert.equal(overwrite.json.conflict, false);

    const content = await callDb(cookie, 'content', { op: 'query', id: 's1' });
    assert.equal(content.json.rows[0].text, 'Fresh');
});

test('a scene save carries the marks the draft sets and the writer clears', async () => {
    const cookie = await signIn();
    await callDb(cookie, 'scenes', { op: 'add', record: { id: 's2', projectId: 'p1', title: 'Cut', updatedAt: 100 } });

    // The chapter draft writes a scene it stopped short of and says so, beside the
    // writer's own settings rather than mixed in with them.
    const cut = await invoke(sceneSave, { cookie, body: {
        sceneId: 's2', text: 'It\'s a GREAT duck. E',
        settings: { pov: 'Clara' }, marks: { stoppedShort: true }
    } });
    assert.equal(cut.status, 200);
    assert.equal(cut.json.scene.pov, 'Clara', 'the writer\'s settings still land');
    assert.equal(cut.json.scene.stoppedShort, true, 'and so does the draft\'s mark');
    assert.equal((await callDb(cookie, 'scenes', { op: 'query', id: 's2' })).json.rows[0].stoppedShort, true,
        'the mark is stored on the scene');

    // The editor's own save carries the mark as false: the writer has been in the
    // scene since, so it is finished as far as the app is concerned.
    const typed = await invoke(sceneSave, { cookie, body: {
        sceneId: 's2', text: 'It\'s a GREAT duck. End of the scene.', marks: { stoppedShort: false }
    } });
    assert.equal(typed.json.scene.stoppedShort, false, 'the writer\'s own save clears the mark');

    // A save that says nothing about the marks leaves them where they were.
    await invoke(sceneSave, { cookie, body: { sceneId: 's2', text: 'Rewritten', marks: { stoppedShort: true } } });
    const untouched = await invoke(sceneSave, { cookie, body: { sceneId: 's2', text: 'Rewritten again' } });
    assert.equal(untouched.json.scene.stoppedShort, true, 'a save with no marks disturbs none');
});

test('project restore validates and replaces atomically', async () => {
    const cookie = await signIn();
    await callDb(cookie, 'projects', { op: 'add', record: { id: 'p2', name: 'Two' } });
    await callDb(cookie, 'chapters', { op: 'add', record: { id: 'ch1', projectId: 'p2', title: 'Old', order: 0 } });
    await callDb(cookie, 'scenes', { op: 'add', record: { id: 'sc1', projectId: 'p2', title: 'Old scene', updatedAt: 1 } });
    await callDb(cookie, 'content', { op: 'add', record: { sceneId: 'sc1', text: 'old', wordCount: 1 } });

    const rejected = await invoke(projectRestore, { cookie, body: { projectId: 'p2', data: { project: { id: 'p2' } } } });
    assert.equal(rejected.status, 400);

    const data = {
        project: { id: 'p2', name: 'Two' },
        chapters: [{ id: 'ch2', projectId: 'p2', title: 'New', order: 0 }],
        scenes: [{ id: 'sc2', projectId: 'p2', title: 'New scene', order: 0 }],
        compendium: [], prompts: [], codex: [], promptHistory: [], workshopSessions: [],
        sceneContents: { sc2: 'fresh manuscript' }
    };
    const restored = await invoke(projectRestore, { cookie, body: { projectId: 'p2', data } });
    assert.equal(restored.status, 200);

    assert.equal((await callDb(cookie, 'scenes', { op: 'query', id: 'sc1' })).json.rows.length, 0);
    assert.equal((await callDb(cookie, 'content', { op: 'query', id: 'sc2' })).json.rows[0].text, 'fresh manuscript');
});

test('a where field given a list matches any of the values in one query', async () => {
    const cookie = await signIn();
    for (const [id, chapterId] of [['b1', 'ch-a'], ['b2', 'ch-b'], ['b3', 'ch-a'], ['b4', 'ch-c']]) {
        await callDb(cookie, 'scenes', { op: 'add', record: { id, projectId: 'pb', chapterId } });
    }

    const two = await callDb(cookie, 'scenes', { op: 'query', where: { chapterId: ['ch-a', 'ch-b'] } });
    assert.equal(two.status, 200);
    assert.deepEqual(two.json.rows.map(row => row.id).sort(), ['b1', 'b2', 'b3']);

    const none = await callDb(cookie, 'scenes', { op: 'query', where: { chapterId: [] } });
    assert.deepEqual(none.json.rows, []);

    const one = await callDb(cookie, 'scenes', { op: 'query', where: { projectId: 'pb', chapterId: ['ch-c'] } });
    assert.deepEqual(one.json.rows.map(row => row.id), ['b4']);
});

// A project has a column of its own, indexed as ww_records (store, project_id),
// and every other field is read out of the row's JSON. Which one a query went to
// only shows in the statement it sends, until a database is large enough for the
// planner to choose differently.
test('a project filter uses the indexed column and other fields read the JSON', async () => {
    const { list } = require('../api/_lib/records');
    const seen = [];
    const run = { query: async (sql, params) => { seen.push({ sql, params }); return []; } };

    await list('scenes', { where: { projectId: 'p1' } }, run);
    assert.match(seen[0].sql, / AND project_id = \$2$/);
    assert.doesNotMatch(seen[0].sql, /data ->>/);
    assert.deepEqual(seen[0].params, ['scenes', 'p1']);

    seen.length = 0;
    await list('scenes', { where: { projectId: ['p1', 'p2'] } }, run);
    assert.match(seen[0].sql, / AND project_id IN \(\$2, \$3\)$/);
    assert.deepEqual(seen[0].params, ['scenes', 'p1', 'p2']);

    seen.length = 0;
    await list('scenes', { where: { projectId: 'p1', chapterId: 'c1' } }, run);
    assert.match(seen[0].sql, / AND project_id = \$2 AND data ->> \$3 = \$4$/);
    assert.deepEqual(seen[0].params, ['scenes', 'p1', 'chapterId', 'c1']);

    seen.length = 0;
    assert.deepEqual(await list('scenes', { where: { projectId: [] } }, run), []);
    assert.equal(seen.length, 0);
});

// Both one-time repairs, on the database handed to us: a row whose project lives
// only in its JSON gets the column filled in, and a scene with no project at all
// is adopted by its chapter's project, or, with no chapter either, by the
// earliest project there is.
test('the one-time repairs fill the project column and adopt orphan scenes', async () => {
    const { database, runOneTimeRepairs } = require('../api/_lib/store');
    const db = await database();
    await db.query(`INSERT INTO ww_records (store,id,project_id,data) VALUES ('projects','repair-p1','repair-p1','{"id":"repair-p1","name":"Repair"}'::jsonb)`, []);
    await db.query(`INSERT INTO ww_records (store,id,project_id,data) VALUES ('chapters','repair-c1','repair-p1','{"id":"repair-c1","projectId":"repair-p1"}'::jsonb)`, []);
    // Written before the column existed.
    await db.query(`INSERT INTO ww_records (store,id,project_id,data) VALUES ('scenes','repair-old',NULL,'{"id":"repair-old","projectId":"repair-p1","chapterId":"repair-c1"}'::jsonb)`, []);
    // A scene whose chapter knows the project, and one with no chapter at all.
    await db.query(`INSERT INTO ww_records (store,id,project_id,data) VALUES ('scenes','repair-s1',NULL,'{"id":"repair-s1","chapterId":"repair-c1"}'::jsonb)`, []);
    await db.query(`INSERT INTO ww_records (store,id,project_id,data) VALUES ('scenes','repair-s2',NULL,'{"id":"repair-s2"}'::jsonb)`, []);
    await db.query(`DELETE FROM ww_meta WHERE key IN ('project-id-column-backfill','orphan-scene-project-ids')`, []);

    await runOneTimeRepairs(db);

    const rows = await db.query(`SELECT id, project_id, data ->> 'projectId' AS in_data FROM ww_records
        WHERE store = 'scenes' AND id LIKE 'repair-%' ORDER BY id`, []);
    assert.deepEqual(rows.map(row => row.id), ['repair-old', 'repair-s1', 'repair-s2']);
    for (const row of rows) {
        assert.ok(row.project_id && row.project_id === row.in_data,
            `${row.id} carries its project in the column and in its JSON`);
    }
    const markers = await db.query(`SELECT key FROM ww_meta
        WHERE key IN ('project-id-column-backfill','orphan-scene-project-ids')`, []);
    assert.equal(markers.length, 2, 'each repair recorded that it ran');

    // And the read the app makes, which filters on that column, finds them.
    const listed = await db.query(`SELECT id FROM ww_records WHERE store = 'scenes' AND project_id = 'repair-p1'`, []);
    const ids = listed.map(row => row.id);
    assert.ok(ids.includes('repair-old') && ids.includes('repair-s1'),
        `the backfilled and adopted scenes are found by project (${ids.join(', ')})`);
});

test('project delete removes rows and manuscripts', async () => {
    const cookie = await signIn();
    await callDb(cookie, 'projects', { op: 'add', record: { id: 'p3', name: 'Three' } });
    await callDb(cookie, 'scenes', { op: 'add', record: { id: 'sc3', projectId: 'p3' } });
    await callDb(cookie, 'content', { op: 'add', record: { sceneId: 'sc3', text: 'x' } });
    await callDb(cookie, 'compendium', { op: 'add', record: { id: 'e3', projectId: 'p3' } });

    const deleted = await invoke(projectDelete, { cookie, body: { projectId: 'p3' } });
    assert.equal(deleted.status, 200);

    assert.equal((await callDb(cookie, 'projects', { op: 'query', id: 'p3' })).json.rows.length, 0);
    assert.equal((await callDb(cookie, 'content', { op: 'query', id: 'sc3' })).json.rows.length, 0);
    assert.equal((await callDb(cookie, 'compendium', { op: 'query', where: { projectId: 'p3' } })).json.rows.length, 0);
});
