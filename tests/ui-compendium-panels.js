// The Main Menu opens four pages of the story: the notes every prompt carries
// (the Story Bible), the characters, the worldbuilding and the outline. Each opens
// as a full page of its own, with its own address, and lists, searches, creates,
// moves and exports only its own. The notes page is the notes and nothing else:
// the characters, the world and the outline are built on the pages that hold them.
const assert = require('node:assert/strict');
const { run, openProject } = require('./browser-fixture');

const PANEL = '#compendium-panel';
const MENU = '.action-menu';
// Every page of the four is in the DOM at once, hidden behind x-show, so the
// checks look at what the open page actually shows.
const categoryLabels = page => page.locator(`${PANEL} .comp-category-label:visible`).allTextContents();
const title = async page => (await page.locator(`${PANEL} h3`).textContent()).trim();
const buttonCount = (page, label) => page.locator(`${PANEL} button:text-is("${label}"):visible`).count();
const entryCount = page => page.locator(`${PANEL} .comp-entry:visible`).count();
const pageBox = page => page.evaluate(selector => {
    const rect = document.querySelector(selector).getBoundingClientRect();
    return { left: Math.round(rect.left), top: Math.round(rect.top),
        width: Math.round(rect.width), height: Math.round(rect.height) };
}, PANEL);
const address = page => page.evaluate(() => window.location.hash);
const open = page => page.waitForSelector(`${PANEL}.open`);
// The page slides in across the window, so wait for it to come to rest before
// measuring where it is.
const settled = page => page.waitForFunction(() => {
    const rect = document.querySelector('#compendium-panel').getBoundingClientRect();
    return Math.abs(rect.left) < 0.4;
});
const closed = page => page.waitForFunction(() => !window.__test.getApp().showCodexPanel);

// The Main Menu is the dropdown that holds the page entries.
async function mainMenu(page) {
    await page.locator('button[title="Main Menu"]').click();
    const menu = page.locator(MENU, { hasText: 'Back to Projects' });
    await menu.waitFor({ state: 'visible' });
    return menu;
}

async function openFromMenu(page, label) {
    const menu = await mainMenu(page);
    await menu.locator(`button:has-text("${label}")`).click();
    await open(page);
    await page.waitForFunction(wanted => window.__test.getApp().codexPanelLabel === wanted, label);
}

// The page covers the window, so the way out is the page's own button, which
// takes the page and its address back with it.
async function leave(page) {
    await page.locator(`${PANEL} button:text-is("Back to the editor")`).click();
    await closed(page);
    await page.waitForFunction(() => !window.location.hash);
}

run(async page => {
    const { project } = await openProject(page);
    const viewport = page.viewportSize();

    // Every page of the story is an entry of its own in the Main Menu, one under
    // the other, and the entry that held the whole compendium is gone.
    const menu = await mainMenu(page);
    const entries = await menu.locator('button').allTextContents();
    const storyAt = entries.findIndex(text => text.includes('Story Bible'));
    const castAt = entries.findIndex(text => text.includes('Characters'));
    const worldAt = entries.findIndex(text => text.includes('Worldbuilding'));
    const outlineAt = entries.findIndex(text => text.includes('Outline'));
    assert.ok(storyAt !== -1, `the Main Menu lists the Story Bible, saw ${entries.join(' | ')}`);
    assert.ok(castAt !== -1, 'the Main Menu lists the Characters');
    assert.ok(worldAt !== -1, 'the Main Menu lists the Worldbuilding');
    assert.ok(outlineAt !== -1, 'the Main Menu lists the Outline');
    assert.deepEqual([castAt, worldAt, outlineAt], [storyAt + 1, storyAt + 2, storyAt + 3],
        'the four pages sit next to each other, the story in the order it is written');
    assert.ok(!entries.some(text => text.includes('Compendium')),
        'the panel is named the Story Bible now');
    await menu.locator('button:has-text("Story Bible")').click();
    await open(page);

    // The page is a page: the whole window, with the editor behind it, and its own
    // address, which Back leaves.
    await settled(page);
    const storyPage = await pageBox(page);
    assert.equal(storyPage.left, 0, 'the page starts at the left edge');
    assert.equal(storyPage.top, 0, 'and at the top');
    assert.equal(storyPage.width, viewport.width, `the page takes the window width, saw ${storyPage.width}`);
    assert.equal(storyPage.height, viewport.height, `and its height, saw ${storyPage.height}`);
    assert.equal(await address(page), '#story-bible', 'the address names the page it is on');

    await page.goBack();
    await closed(page);
    assert.equal(await address(page), '', 'Back leaves the page and the address with it');
    await openFromMenu(page, 'Story Bible');
    assert.equal(await address(page), '#story-bible', 'opening it again puts it back');
    await page.locator(`${PANEL} button:text-is("Back to the editor")`).click();
    await closed(page);
    assert.equal(await address(page), '', 'the page button takes the address back too');

    // The page reopens on the one it was last on, from the project name button.
    await page.locator('.project-name-button').click();
    await open(page);
    assert.equal(await title(page), 'Story Bible', 'the project name reopens the page');

    // The story bible is the notes and nothing else: no categories, no entry list,
    // no step, and no sheet to export.
    await page.waitForSelector(`${PANEL} .story-details`, { state: 'visible' });
    assert.deepEqual(await page.locator(`${PANEL} .story-details`).locator('textarea').count(), 4,
        'the braindump, the synopsis, the style examples and the banned words are the notes');
    assert.equal(await page.locator(`${PANEL} .comp-category:visible`).count(), 0,
        'the story bible lists no categories');
    assert.equal(await page.locator(`${PANEL} .compendium-panel-body`).isVisible(), false,
        'and holds no entry list');
    assert.equal(await page.locator(`${PANEL} .story-generate-steps:visible`).count(), 0,
        'nothing is built on the story bible page');
    assert.equal(await buttonCount(page, 'Export Characters'), 0,
        'and there is no sheet to export from it');
    assert.equal(await buttonCount(page, 'Export Worldbuilding'), 0);
    assert.equal(await buttonCount(page, 'Export Outline'), 0);
    assert.equal(await page.locator('.story-label-row .story-generate-button').count(), 1,
        'the synopsis keeps the button that writes it from the notes');

    // The characters page: the character entries, their export, and the step that
    // builds them from the notes.
    await leave(page);
    await openFromMenu(page, 'Characters');
    assert.equal(await title(page), 'Characters');
    assert.equal(await address(page), '#characters', 'each page has its own address');
    assert.deepEqual(await categoryLabels(page), ['characters'], 'the characters page shows the characters');
    assert.equal(await buttonCount(page, 'Export Characters'), 1);
    assert.equal(await buttonCount(page, 'Export Worldbuilding'), 0,
        'the characters page offers no worldbuilding export');
    assert.equal(await buttonCount(page, 'Export Outline'), 0, 'and no outline export');
    const castSteps = page.locator(`${PANEL} .story-generate-steps .story-step:visible`);
    assert.equal(await castSteps.count(), 1, 'the characters page carries one step');
    assert.equal(await castSteps.locator('strong').textContent(), 'Characters');
    assert.equal(await castSteps.locator('.story-generate-button').count(), 1, 'with a Generate');
    assert.equal(await castSteps.locator('.story-import-button:text-is("Import characters")').count(), 1,
        'and the import of the character sheet');
    assert.equal(await castSteps.locator('input[type="file"]').count(), 1,
        'which has a sheet input of its own');
    assert.equal(await page.locator(`${PANEL} .compendium-page-header input[type="file"]`).count(), 0,
        'the page header carries no sheet of its own');

    // The worldbuilding page: places, items and lore, its own sheet in the header,
    // and the step that builds them.
    await leave(page);
    await openFromMenu(page, 'Worldbuilding');
    assert.equal(await title(page), 'Worldbuilding');
    assert.equal(await address(page), '#worldbuilding');
    assert.deepEqual(await categoryLabels(page), ['places', 'items', 'lore'],
        'the worldbuilding page shows places, items and lore');
    assert.equal(await buttonCount(page, 'Export Worldbuilding'), 1);
    assert.equal(await buttonCount(page, 'Export Characters'), 0,
        'the worldbuilding page offers no character export');
    assert.equal(await buttonCount(page, 'Import Worldbuilding'), 1,
        'and can take a worldbuilding sheet of its own');
    assert.equal(await page.locator(`${PANEL} .compendium-page-header input[type="file"]`).count(), 1,
        'the worldbuilding sheet has one file input, in the header');
    const worldSteps = page.locator(`${PANEL} .story-generate-steps .story-step:visible`);
    assert.equal(await worldSteps.locator('strong').textContent(), 'Worldbuilding',
        'the page builds its own half of the story');
    assert.equal(await worldSteps.locator('.story-import-button').count(), 0,
        'and reads the sheet in the header rather than one of its own');
    assert.equal(await worldSteps.locator('input[type="file"]').count(), 0);

    // The outline page: the outline the project holds, its rows to edit, and the
    // import and export of an outline sheet, which used to sit on the Main Menu.
    await leave(page);
    await openFromMenu(page, 'Outline');
    assert.equal(await title(page), 'Outline');
    assert.equal(await address(page), '#outline');
    assert.equal(await buttonCount(page, 'Export Outline'), 1, 'the outline page exports the book');
    assert.equal(await buttonCount(page, 'Import Outline'), 1, 'and takes an outline sheet back in');
    assert.equal(await page.locator(`${PANEL} .compendium-page-header input[type="file"]`).count(), 1,
        'with one file input for it');
    assert.equal(await buttonCount(page, 'Export Characters'), 0,
        'and nothing of the cast or the world');
    assert.equal(await page.locator(`${PANEL} .comp-category:visible`).count(), 0,
        'the outline page lists no categories');
    const outlineSteps = page.locator(`${PANEL} .story-generate-steps .story-step:visible`);
    assert.equal(await outlineSteps.locator('strong').textContent(), 'Outline', 'it builds the outline');
    assert.equal(await outlineSteps.locator('.story-generate-button').count(), 1);
    assert.equal(await page.locator(`${PANEL} .outline-page-row`).count(), 0,
        'a project with no outline of its own holds no rows');
    await page.waitForSelector(`${PANEL} .outline-page-empty`, { state: 'visible' });

    await page.evaluate(async projectId => window.__test.seedCompendium(projectId, [
        { category: 'characters', title: 'Clara Vance', fields: { Personality: 'Guarded' } },
        { category: 'places', title: 'The vault', fields: { Role: 'setting', Location: 'Beneath the tower' } }
    ]), project.id);

    // Neither page lists the categories of another.
    await leave(page);
    await openFromMenu(page, 'Characters');
    assert.equal(await page.locator(`${PANEL} .comp-category:visible`, { hasText: 'places' }).count(), 0,
        'the characters page hides the place category');
    await page.locator(`${PANEL} .comp-category:visible`, { hasText: 'characters' }).click();
    await page.locator(`${PANEL} .comp-entry-title:visible`, { hasText: 'Clara Vance' }).click();
    await page.waitForFunction(() => window.__test.getApp().currentCompEntry?.title === 'Clara Vance');
    assert.equal(await page.locator(`${PANEL} .sheet-field-row:visible`).count(), 20,
        'a character shows the character columns');

    // The other page opens with nothing of this one selected.
    await leave(page);
    await openFromMenu(page, 'Worldbuilding');
    assert.equal(await page.locator(`${PANEL} .comp-category:visible`, { hasText: 'characters' }).count(), 0,
        'the worldbuilding page hides the character category');
    assert.equal(await page.evaluate(() => window.__test.getApp().currentCompEntry), null,
        'and opens with nothing selected');
    assert.equal(await page.locator(`${PANEL} .sheet-field-row:visible`).count(), 0);
    await page.locator(`${PANEL} .comp-category:visible`, { hasText: 'places' }).click();
    await page.locator(`${PANEL} .comp-entry-title:visible`, { hasText: 'The vault' }).click();
    await page.waitForFunction(() => window.__test.getApp().currentCompEntry?.title === 'The vault');
    assert.deepEqual(await page.locator(`${PANEL} .sheet-field-name:visible`).allTextContents(),
        ['Role', 'Other Names', 'Sensory Description', 'Location'], 'a place shows the setting columns');

    // A search inside one page does not reach into another.
    const shownEntriesIs = (wanted) => page.waitForFunction(count =>
        [...document.querySelectorAll('#compendium-panel .comp-entry')]
            .filter(element => element.getBoundingClientRect().height > 0).length === count, wanted);
    const search = page.locator(`${PANEL} input[placeholder="Search entries..."]`);
    await search.fill('Guarded');
    await shownEntriesIs(0);
    await search.fill('');
    await shownEntriesIs(1);
    assert.deepEqual(await categoryLabels(page), ['places', 'items', 'lore'], 'the page keeps its own categories');

    // A new entry is created in the page that is on screen.
    await page.locator(`${PANEL} .comp-category:visible`, { hasText: 'items' })
        .locator('button:has-text("New Entry")').click();
    await page.waitForFunction(() => window.__test.getApp().currentCompEntry?.category === 'items');
    const created = await page.evaluate(() => {
        const entry = window.__test.getApp().currentCompEntry;
        return { category: entry.category, role: (entry.fields || {}).Role };
    });
    assert.deepEqual(created, { category: 'items', role: 'item' }, 'a new item starts as an item');

    // "Move to" only offers the categories of the open page.
    const vaultRow = page.locator(`${PANEL} .comp-entry:visible`, { hasText: 'The vault' });
    await vaultRow.locator('button:has-text("Options")').click();
    const moves = await vaultRow.locator('.move-select option').allTextContents();
    assert.deepEqual(moves.map(text => text.trim()).filter(text => text !== 'Choose category'),
        ['places', 'items', 'lore'], 'an entry can only be moved inside its own half');
    await vaultRow.locator('button:has-text("Options")').click();

    // The page covers the whole window, so the Main Menu is behind it: the page
    // itself carries the way back, and reopening it comes back to the same page.
    await leave(page);
    await page.locator('.project-name-button').click();
    await open(page);
    assert.equal(await title(page), 'Worldbuilding', 'the page reopens on the page it was last on');

    // The address is what decides which page is open, and an edit still open is
    // settled before the page changes.
    await page.locator(`${PANEL} .comp-entry-title:visible`, { hasText: 'The vault' }).click();
    await page.waitForFunction(() => window.__test.getApp().currentCompEntry?.title === 'The vault');
    await page.locator(`${PANEL} .sheet-field-row:visible`, { hasText: 'Location' }).locator('textarea')
        .fill('The new location');
    await page.waitForFunction(() => window.__test.getApp().compendiumDirty);

    await page.evaluate(() => { window.location.hash = '#characters'; });
    const modal = page.locator('.modal', { hasText: 'Leave this entry?' });
    await modal.waitFor({ state: 'visible' });
    assert.equal(await title(page), 'Worldbuilding', 'the page does not change until the edit is settled');
    await modal.locator('button:has-text("Leave without saving")').click();
    await page.waitForFunction(() => window.__test.getApp().codexPanelLabel === 'Characters');
    assert.equal(await title(page), 'Characters');
    assert.equal(await address(page), '#characters', 'the address follows the page that is on screen');
    assert.deepEqual(await categoryLabels(page), ['characters']);
    assert.equal(await entryCount(page), 1, 'the characters page shows the character entry');

    console.log('The story notes, the characters, the worldbuilding and the outline are pages of their own.');
});
