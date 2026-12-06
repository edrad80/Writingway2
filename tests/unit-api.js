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
