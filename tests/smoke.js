const assert = require('node:assert/strict');
const { run } = require('./browser-fixture');

run(async page => {
    assert.deepEqual(await page.evaluate(() => ({
        database: typeof db,
        tables: db.tables.length,
        archive: typeof JSZip,
        appReady: window.__test.getApp().appReady
    })), { database: 'object', tables: 9, archive: 'function', appReady: true });
    console.log('Offline assets and application startup passed.');
});
