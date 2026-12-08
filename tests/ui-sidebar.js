const assert = require('node:assert/strict');
const { run, openProject } = require('./browser-fixture');

const scenesVisible = page => page.evaluate(() =>
    !!document.querySelector('.chapter-item .chapter-scenes')?.getClientRects().length);

run(async page => {
    const { first } = await openProject(page);
    const scene = page.locator('.scene-item').filter({ hasText: 'First scene' });
    await scene.waitFor();
    await page.getByTitle('Chapter actions').click();
    await page.getByRole('button', { name: /Collapse/ }).click();
    await scene.waitFor({ state: 'hidden' });
    await page.getByTitle('Chapter actions').click();
    await page.getByRole('button', { name: /Expand/ }).click();
    await scene.waitFor();

    // The chapter's name is the chapter: a chapter that is not the one in hand is
    // opened with it, and the chapter already in hand folds its scenes away and
    // back rather than doing nothing at all.
    await page.evaluate(async id => window.__test.getApp().loadScene(id), first.id);
    await page.waitForFunction(id => window.__test.getApp().currentScene?.id === id, first.id);
    const name = page.locator('.chapter-item .chapter-open').first();
    assert.equal(await name.getAttribute('title'), 'Open First chapter: its scenes and its own text',
        'on a chapter the writer is not in, the name offers to open it');
    await name.click();
    await page.waitForSelector('.chapter-text-pane .chapter-text');
    assert.equal(await page.evaluate(() => window.__test.getApp().currentScene), null,
        'and it opens the chapter, putting the scene down');
    assert.equal(await scenesVisible(page), true, 'with its scenes showing');
    assert.equal(await name.getAttribute('title'), "Hide First chapter's scenes",
        'now the name holds the scenes, and says so');

    await name.click();
    await page.waitForFunction(() => !document.querySelector('.chapter-item .chapter-scenes')?.getClientRects().length);
    assert.equal(await scenesVisible(page), false, 'a second click folds the scenes away');
    assert.equal(await page.evaluate(() => window.__test.getApp().chapters[0].expanded), false,
        'and the chapter remembers it is folded');
    assert.equal(await name.getAttribute('title'), "Show First chapter's scenes");

    await name.click();
    await page.waitForFunction(() => !!document.querySelector('.chapter-item .chapter-scenes')?.getClientRects().length);
    assert.equal(await scenesVisible(page), true, 'and the next click brings them back');
    assert.equal(await page.evaluate(() => window.__test.getApp().chapters[0].expanded), true);

    // A scene of the chapter in hand still has the page, so the chapter itself is
    // not on screen and its name opens it, as it always did.
    await page.evaluate(async id => window.__test.getApp().loadScene(id), first.id);
    await page.waitForFunction(id => window.__test.getApp().currentScene?.id === id, first.id);
    assert.equal(await name.getAttribute('title'), 'Open First chapter: its scenes and its own text');
    await name.click();
    await page.waitForSelector('.chapter-text-pane .chapter-text');
    assert.equal(await scenesVisible(page), true, 'and its scenes are showing with it');

    console.log('Chapter expand and collapse, and the chapter\'s name doing both, passed.');
});
