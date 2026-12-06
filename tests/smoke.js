const assert = require('node:assert/strict');
const { run } = require('./browser-fixture');

run(async page => {
    assert.deepEqual(await page.evaluate(() => ({
        database: typeof db,
        tables: db.tables.length,
        archive: typeof JSZip,
        motion: typeof (window.gsap && window.gsap.to),
        appReady: window.__test.getApp().appReady
    })), { database: 'object', tables: 9, archive: 'function', motion: 'function', appReady: true });
    console.log('Offline assets and application startup passed.');
});
