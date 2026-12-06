// Find and replace: the bar over the open scene, its two options, stepping
// through the matches, replacing one and replacing them all, and the scene it
// writes to.
const assert = require('node:assert/strict');
const { run, openProject } = require('./browser-fixture');

const BAR = '.find-replace-bar';
const QUERY = '#findQueryInput';
const NOTICE = `${BAR} .find-notice`;
const REPLACE_WITH = `${BAR} input[placeholder="Replace with"]`;
const FIND_BUTTON = 'button[title="Find and replace in this scene (Ctrl+F)"]';
// Words that a whole-word search has to leave alone: rains, rainbow.
const TEXT = 'rain. Rain. rains. rainbow. rain.';
const CASE = `${BAR} .find-option:has-text("Match case") input`;
const WHOLE = `${BAR} .find-option:has-text("Whole word") input`;

const selection = page => page.evaluate(() => {
    const area = document.querySelector('.editor-textarea');
    return [area.selectionStart, area.selectionEnd];
});
const savedText = (page, sceneId) => page.evaluate(async id => (await db.content.get(id)).text, sceneId);
// The bar says what it did before the scene is saved, so wait for the save
// itself before reading it back.
const waitForSaved = (page, sceneId, text) => page.waitForFunction(
    async ({ id, wanted }) => (await db.content.get(id)).text === wanted,
    { id: sceneId, wanted: text });

run(async page => {
    const { first, second } = await openProject(page);
    await page.evaluate(id => window.__test.getApp().loadScene(id), first.id);
    await page.locator('.editor-textarea').fill(TEXT);

    // Ctrl+F over the editor opens the bar and puts the cursor in the search box.
    await page.locator('.editor-textarea').click();
    await page.keyboard.press('Control+f');
    await page.waitForSelector(BAR, { state: 'visible' });
    await page.waitForFunction(() => document.activeElement === document.getElementById('findQueryInput'));
    assert.equal(await page.evaluate(() => window.__test.getApp().showFindReplace), true);

    // Escape closes it again, and the toolbar button brings it back.
    await page.keyboard.press('Escape');
    await page.waitForSelector(BAR, { state: 'hidden' });
    await page.locator(FIND_BUTTON).click();
    await page.waitForSelector(BAR, { state: 'visible' });

    // The count follows the search and its two options.
    await page.locator(QUERY).fill('rain');
    assert.equal(await page.locator(NOTICE).textContent(), '5 matches', 'every rain, whatever its case');
    await page.locator(WHOLE).check();
    assert.equal(await page.locator(NOTICE).textContent(), '3 matches',
        'whole word leaves rains and rainbow out');
    await page.locator(CASE).check();
    assert.equal(await page.locator(NOTICE).textContent(), '2 matches',
        'and match case leaves the capital Rain out');
    await page.locator(QUERY).fill('');
    assert.equal(await page.locator(NOTICE).textContent(), 'No matches', 'an empty search matches nothing');
    await page.locator(QUERY).fill('rain');
    assert.equal(await page.locator(NOTICE).textContent(), '2 matches');

    // Next and Prev walk the matches in the scene and select each one.
    await page.locator(`${BAR} button:text-is("Next")`).click();
    assert.equal(await page.locator(NOTICE).textContent(), '1 of 2');
    assert.deepEqual(await selection(page), [0, 4], 'the first match is selected in the editor');
    await page.locator(`${BAR} button:text-is("Next")`).click();
    assert.equal(await page.locator(NOTICE).textContent(), '2 of 2');
    assert.deepEqual(await selection(page), [28, 32]);
    await page.locator(`${BAR} button:text-is("Next")`).click();
    assert.deepEqual(await selection(page), [0, 4], 'and it wraps round to the first');
    await page.locator(`${BAR} button:text-is("Prev")`).click();
    assert.deepEqual(await selection(page), [28, 32], 'Prev steps back');

    // Replacing takes the match the editor is on, saves the scene, and says so.
    await page.locator(REPLACE_WITH).fill('snow');
    assert.deepEqual(await selection(page), [28, 32], 'the match the editor is on is the one replaced');
    await page.locator(`${BAR} button:text-is("Replace")`).click();
    await page.waitForFunction(() => document.querySelector('.editor-textarea').value.endsWith('snow.'));
    await waitForSaved(page, first.id, 'rain. Rain. rains. rainbow. snow.');
    assert.equal(await page.locator(NOTICE).textContent(), 'Replaced 1, no more matches');
    assert.equal(await page.locator('.editor-textarea').inputValue(), 'rain. Rain. rains. rainbow. snow.',
        'the scene text is the replaced one');

    // Replacing all takes every match the options allow.
    await page.locator(CASE).uncheck();
    await page.locator(WHOLE).uncheck();
    await page.waitForFunction(() => document.querySelector('.find-notice').textContent === '4 matches');
    await page.locator(`${BAR} button:text-is("Replace all")`).click();
    await page.waitForFunction(() => document.querySelector('.editor-textarea').value.startsWith('snow.'));
    await waitForSaved(page, first.id, 'snow. snow. snows. snowbow. snow.');
    assert.equal(await page.locator(NOTICE).textContent(), 'Replaced 4 matches');
    assert.equal(await page.locator('.editor-textarea').inputValue(), 'snow. snow. snows. snowbow. snow.');

    // The search belongs to the open scene: another scene is searched, not the
    // project, and its own text is what the bar counts.
    await page.evaluate(id => window.__test.getApp().loadScene(id), second.id);
    await page.waitForFunction(() => document.querySelector('.find-notice').textContent === 'No matches');
    await page.locator('.editor-textarea').fill('Snow again.');
    await page.locator(QUERY).fill('snow');
    assert.equal(await page.locator(NOTICE).textContent(), '1 match', 'the open scene is the one searched');
    assert.equal(await savedText(page, first.id), 'snow. snow. snows. snowbow. snow.',
        'and the scene that is not open is left alone');

    // Closing leaves the scene as it was.
    await page.locator(`${BAR} button[title="Close find and replace"]`).click();
    await page.waitForSelector(BAR, { state: 'hidden' });
    assert.equal(await page.evaluate(() => window.__test.getApp().findNotice), '');

    // The bar wraps rather than running off a phone screen.
    await page.locator(FIND_BUTTON).click();
    await page.waitForSelector(BAR, { state: 'visible' });
    await page.setViewportSize({ width: 390, height: 800 });
    const fits = await page.evaluate(() => {
        const bar = document.querySelector('.find-replace-bar');
        return {
            pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            barOverflow: bar.scrollWidth - bar.clientWidth,
            right: Math.round(bar.getBoundingClientRect().right)
        };
    });
    console.log('     phone layout: ' + JSON.stringify(fits));
    assert.deepEqual([fits.pageOverflow, fits.barOverflow], [0, 0],
        'the find bar holds its controls without overflowing');
    assert.ok(fits.right <= 390, 'and stays inside the screen');

    console.log('Find and replace: the bar, its options, stepping, replacing and one scene passed.');
});
