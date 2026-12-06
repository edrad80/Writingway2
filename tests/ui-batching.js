// The project read path asks for a project in a handful of requests no matter how
// many scenes it holds: chapters, their scenes and the prose of every scene come
// back together (ProjectData.tree) instead of one request per chapter and per
// scene. Startup must not read every scene either; the repair for scenes missing
// a projectId runs once on the server now.
const assert = require('node:assert/strict');
const { run } = require('./browser-fixture');

// The table of an /api/db request, ignoring the query string a single-record read
// carries, so one row read and a batched read land in the same bucket.
const tableOf = url => {
    const at = url.indexOf('/api/db/');
    return at === -1 ? null : url.slice(at + '/api/db/'.length).split(/[?#]/)[0];
};

run(async page => {
    // Startup: a fresh load of the app must not read the scenes table at all. The
    // old repair scanned every scene there before the landing page appeared.
    const bootScenes = [];
    const bootWatch = request => {
        if (tableOf(request.url()) === 'scenes') bootScenes.push(request.method());
    };
    page.on('request', bootWatch);
    await page.reload();
    await page.waitForFunction(() => window.__test?.getApp()?.appReady, null, { timeout: 30000 });
    page.off('request', bootWatch);
    assert.deepEqual(bootScenes, [], 'startup read the scenes table');

    // Seed a project with one chapter and six scenes, then count the requests the
    // app makes to open it. A per-scene read would cost at least six here.
    const seeded = await page.evaluate(async () => {
        const project = await window.__test.seedProject('Batching manuscript');
        const chapter = await window.__test.seedChapter(project.id, 'Only chapter');
        const scenes = [];
        for (let i = 1; i <= 6; i++) {
            const scene = await window.__test.seedScene(project.id, chapter.id, `Scene ${i}`);
            await db.content.update(scene.id, { text: `Prose ${i}`, wordCount: 2 });
            scenes.push(scene);
        }
        return { project, chapter, scenes };
    });

    const counts = {};
    const collect = request => {
        const table = tableOf(request.url());
        if (table) counts[table] = (counts[table] || 0) + 1;
    };
    page.on('request', collect);
    const loaded = await page.evaluate(async id => {
        await window.__test.getApp().openProject(id);
        return window.__test.getApp().scenes.map(scene => ({ title: scene.title, wordCount: scene.wordCount }));
    }, seeded.project.id);
    page.off('request', collect);

    // One batched read of the prose plus the open scene; a per-scene read cost one
    // request each, so six scenes would be seven.
    assert.ok((counts.content || 0) <= 3, `opening read content ${counts.content} times for 6 scenes: ${JSON.stringify(counts)}`);
    assert.ok((counts.scenes || 0) <= 2, `opening read scenes ${counts.scenes} times: ${JSON.stringify(counts)}`);
    assert.ok((counts.chapters || 0) <= 1, `opening read chapters ${counts.chapters} times: ${JSON.stringify(counts)}`);
    assert.deepEqual(loaded.map(scene => scene.title), ['Scene 1', 'Scene 2', 'Scene 3', 'Scene 4', 'Scene 5', 'Scene 6']);
    assert.deepEqual(loaded.map(scene => scene.wordCount), [2, 2, 2, 2, 2, 2]);

    // The tree and its grouping, read directly.
    const shapes = await page.evaluate(async ({ project, chapter, scenes }) => {
        const tree = await window.ProjectData.tree(project.id);
        const grouped = window.ProjectData.byChapter(tree.chapters, tree.scenes);
        const orphan = window.ProjectData.byChapter(['not-a-chapter-id'], tree.scenes);
        return {
            chapters: tree.chapters.map(row => row.id),
            sceneCount: tree.scenes.length,
            texts: scenes.map(scene => tree.content.get(String(scene.id))?.text || null),
            grouped: (grouped.get(String(chapter.id)) || []).map(scene => scene.title),
            dropped: [...orphan.values()].reduce((total, list) => total + list.length, 0)
        };
    }, seeded);

    assert.deepEqual(shapes.chapters, [seeded.chapter.id]);
    assert.equal(shapes.sceneCount, 6);
    assert.deepEqual(shapes.texts, ['Prose 1', 'Prose 2', 'Prose 3', 'Prose 4', 'Prose 5', 'Prose 6']);
    assert.deepEqual(shapes.grouped, ['Scene 1', 'Scene 2', 'Scene 3', 'Scene 4', 'Scene 5', 'Scene 6']);
    assert.equal(shapes.dropped, 0);

    // The four exports read the same batched data. They run through the menu's own
    // confirmExport, with the download side stubbed out, and what they wrote is checked.
    const exported = await page.evaluate(async () => {
        const app = window.__test.getApp();
        const files = [];
        // JSZip is loaded on demand now, so load it before patching its prototype.
        await window.__test.ProjectManager.loadJSZip();
        const realFile = window.JSZip.prototype.file;
        window.JSZip.prototype.file = function (name, content) {
            files.push({ name, content: typeof content === 'string' ? content : null });
            return realFile.apply(this, arguments);
        };
        const realCreate = URL.createObjectURL;
        const realRevoke = URL.revokeObjectURL;
        const realClick = HTMLAnchorElement.prototype.click;
        const blobs = [];
        URL.createObjectURL = value => { blobs.push(value); return 'blob:test'; };
        URL.revokeObjectURL = () => {};
        HTMLAnchorElement.prototype.click = function () { /* no download */ };
        try {
            app.exportFormat = 'txt';
            await app.confirmExport();
            const txt = await blobs.pop().text();
            app.exportFormat = 'html';
            await app.confirmExport();
            const html = await blobs.pop().text();
            files.length = 0;
            app.exportFormat = 'zip';
            await app.confirmExport();
            const zip = files.filter(entry => entry.name.startsWith('scenes/'));
            files.length = 0;
            app.exportFormat = 'epub';
            await app.confirmExport();
            return {
                txt, html,
                zipNames: zip.map(entry => entry.name),
                zipText: zip.map(entry => entry.content),
                epubNames: files.map(entry => entry.name),
                epubChapter: files.find(entry => entry.name === 'OEBPS/chapter1.xhtml')?.content || ''
            };
        } finally {
            window.JSZip.prototype.file = realFile;
            URL.createObjectURL = realCreate;
            URL.revokeObjectURL = realRevoke;
            HTMLAnchorElement.prototype.click = realClick;
        }
    });

    for (const prose of ['Prose 1', 'Prose 2', 'Prose 3', 'Prose 4', 'Prose 5', 'Prose 6']) {
        assert.ok(exported.txt.includes(prose), `the text export is missing ${prose}`);
        assert.ok(exported.html.includes(`<p>${prose}</p>`), `the HTML export is missing ${prose}`);
    }
    assert.ok(exported.txt.includes('Batching manuscript') && exported.txt.includes('Only chapter'));
    assert.ok(exported.html.includes('<h1>Batching manuscript</h1>') && exported.html.includes('<h2>Only chapter</h2>'));
    assert.equal(exported.zipNames.length, 6);
    assert.deepEqual(exported.zipText, ['Prose 1', 'Prose 2', 'Prose 3', 'Prose 4', 'Prose 5', 'Prose 6']);
    assert.ok(exported.zipNames[0].includes('Scene 1'), `unexpected scene file name: ${exported.zipNames[0]}`);
    assert.ok(exported.epubNames.includes('META-INF/container.xml') && exported.epubNames.includes('OEBPS/content.opf'));
    assert.ok(exported.epubChapter.includes('Prose 1') && exported.epubChapter.includes('Prose 6'));

    console.log(`Opened 6 scenes in ${counts.scenes || 0} scene, ${counts.content || 0} content and ` +
        `${counts.chapters || 0} chapter requests; no scene read at startup; four exports carried all six scenes.`);
});
