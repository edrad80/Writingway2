const assert = require('node:assert/strict');
const { run, openProject } = require('./browser-fixture');

const SAVE_BUTTON = '.sidebar-header button[aria-label="Save to database"]';
const SAVE_LABEL = `document.querySelector('${SAVE_BUTTON}').textContent.trim()`;

function saveState(page, sceneId) {
    return page.evaluate(async id => {
        const app = window.__test.getApp();
        return {
            status: app.saveStatus,
            notice: app.saveNotice,
            pending: !!app.saveTimeout || app.isSaving,
            stored: (await db.content.get(id))?.text
        };
    }, sceneId);
}

// Autosave runs on a debounce, so poll from here: a promise returned by a
// page-side waitForFunction predicate is truthy and would resolve immediately.
async function waitForStoredScene(page, sceneId, text) {
    const deadline = Date.now() + 20000;
    let state = await saveState(page, sceneId);
    while (Date.now() < deadline) {
        if (state.status === 'Saved' && !state.pending && state.stored === text) return state;
        await page.waitForTimeout(100);
        state = await saveState(page, sceneId);
    }
    throw new Error(`Scene never settled as saved: ${JSON.stringify(state)} (wanted ${JSON.stringify(text)})`);
}

run(async page => {
    await openProject(page);
    const editor = page.locator('.editor-textarea');
    const saveButton = page.locator(SAVE_BUTTON);
    const scene = await page.evaluate(() => window.__test.getApp().currentScene.id);

    // The backup hint must not claim the only copy lives in the browser.
    const banner = await page.locator('.backup-warning-banner').textContent();
    assert.match(banner, /saved to the database/i);
    assert.doesNotMatch(banner, /data will be lost|AUTO BACKUP NOT ENABLED/i);

    // Count blob URLs so we can prove saving no longer downloads a file.
    await page.evaluate(() => {
        window.__blobs = [];
        const real = URL.createObjectURL;
        URL.createObjectURL = value => { window.__blobs.push(value); return real.call(URL, value); };
    });

    // Autosave: typing alone must reach the database and settle as saved.
    await editor.fill('Autosaved sentence.');
    assert.equal((await waitForStoredScene(page, scene, 'Autosaved sentence.')).status, 'Saved');
    assert.equal(await page.evaluate(() => window.__test.getApp().saveStatus), 'Saved');

    // Saving with nothing pending still reports success and downloads nothing.
    await saveButton.click();
    await page.waitForFunction(`(${SAVE_LABEL}) === 'Saved'`);
    assert.deepEqual(await page.evaluate(() => ({
        notice: window.__test.getApp().saveNotice,
        blobs: window.__blobs.length
    })), { notice: 'Saved to database', blobs: 0 });

    // Saving straight after an edit persists it before the autosave timer fires.
    await editor.fill('Manual save text.');
    await saveButton.click();
    await page.waitForFunction(`(${SAVE_LABEL}) === 'Saved'`);
    assert.equal((await waitForStoredScene(page, scene, 'Manual save text.')).stored, 'Manual save text.');

    // A failed database write is reported and leaves the stored text alone.
    await page.evaluate(() => {
        window.__realFetch = window.fetch;
        window.fetch = (url, options) => String(url).endsWith('/api/scene-save')
            ? Promise.resolve(Response.json({ ok: false, error: 'Injected scene save failure' }, { status: 500 }))
            : window.__realFetch(url, options);
    });
    await editor.fill('Doomed edit.');
    await saveButton.click();
    await page.waitForFunction(`(${SAVE_LABEL}) === 'Save failed'`);
    const failure = await page.evaluate(async id => {
        const result = {
            notice: window.__test.getApp().saveNotice,
            title: document.querySelector('.sidebar-header button[aria-label="Save to database"]').title,
            stored: (await db.content.get(id)).text
        };
        window.fetch = window.__realFetch;
        return result;
    }, scene);
    assert.match(failure.notice, /^Save failed: Injected scene save failure$/);
    assert.match(failure.title, /Last save failed: Injected scene save failure/);
    assert.equal(failure.stored, 'Manual save text.');

    // The JSON backup is still reachable from the main menu.
    await page.locator('.sidebar-header button[title="Main Menu"]').click();
    const backup = page.locator('.sidebar-header .action-menu button', { hasText: 'Download Backup' });
    assert.match((await backup.textContent()).trim(), /^💾 Download Backup\s+\(\.json\)$/);
    await backup.click();
    await page.waitForFunction(() => window.__blobs.length === 1);

    console.log('Autosave, database save, failure reporting and JSON backup download passed.');
});
