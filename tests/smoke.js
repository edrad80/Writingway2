const assert = require('node:assert/strict');
const { run } = require('./browser-fixture');

run(async page => {
    // JSZip is kept off the critical path: it should not be defined at startup,
    // and the local test helpers and updater should be present on a loopback
    // host (the hosted page leaves both out).
    assert.deepEqual(await page.evaluate(() => ({
        database: typeof db,
        tables: db.tables.length,
        archive: typeof JSZip,
        motion: typeof (window.gsap && window.gsap.to),
        testHelpers: typeof window.__test.seedProject,
        updater: typeof window.UpdateChecker,
        appReady: window.__test.getApp().appReady
    })), {
        database: 'object', tables: 9, archive: 'undefined', motion: 'function',
        testHelpers: 'function', updater: 'object', appReady: true
    });

    const archive = await page.evaluate(async () => {
        const JSZipCtor = await window.__test.ProjectManager.loadJSZip();
        return typeof JSZipCtor;
    });
    assert.equal(archive, 'function', 'JSZip should load on first use');

    console.log('Offline assets and application startup passed.');
});
