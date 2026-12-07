// The story bible page is split in two halves, one Main Menu entry each:
// characters and synopsis on one side, worldbuilding (places, items, lore) on
// the other. Each half opens as a full page of its own, with its own address,
// and lists, searches, creates, moves and exports only its own.
const assert = require('node:assert/strict');
const { run, openProject } = require('./browser-fixture');

const PANEL = '#compendium-panel';
const MENU = '.action-menu';
const categoryLabels = page => page.locator(`${PANEL} .comp-category-label`).allTextContents();
const title = async page => (await page.locator(`${PANEL} h3`).textContent()).trim();
const buttonCount = (page, label) => page.locator(`${PANEL} button:text-is("${label}")`).count();
const entryCount = page => page.locator(`${PANEL} .comp-entry`).count();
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

// The Main Menu is the dropdown that holds the two page entries.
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
    await page.waitForFunction(wanted => window.__test.getApp().codexPanelLabel === wanted,
        label === 'Worldbuilding' ? 'Worldbuilding' : 'Story Bible');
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

    // Both halves are separate entries in the Main Menu, one under the other.
    const menu = await mainMenu(page);
    const entries = await menu.locator('button').allTextContents();
    const storyAt = entries.findIndex(text => text.includes('Story Bible'));
    const worldAt = entries.findIndex(text => text.includes('Worldbuilding'));
    assert.ok(storyAt !== -1, `the Main Menu lists the Story Bible, saw ${entries.join(' | ')}`);
    assert.ok(worldAt !== -1, `the Main Menu lists Worldbuilding, saw ${entries.join(' | ')}`);
    assert.equal(worldAt, storyAt + 1, 'the two entries sit next to each other');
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

    // The page reopens on the half it was last on, from the project name button.
    await page.locator('.project-name-button').click();
    await open(page);
    assert.equal(await title(page), 'Story Bible', 'the project name reopens the page');

    // Each half carries its own title, its categories and its own export.
    assert.deepEqual(await categoryLabels(page), ['characters', 'synopsis'],
        'the Story Bible shows characters and synopsis');
    assert.equal(await buttonCount(page, 'Export Characters'), 1);
    assert.equal(await buttonCount(page, 'Export Worldbuilding'), 0,
        'the story bible page offers no worldbuilding export');

    // The three story bible steps stack, each with a Generate and an Import of the
    // sheet that step writes.
    const steps = page.locator(`${PANEL} .story-generate-steps .story-step`);
    assert.equal(await steps.count(), 3, 'the three steps are on the story bible page');
    assert.deepEqual(await steps.evaluateAll(rows => rows.map(row => row.querySelector('strong').textContent)),
        ['Characters', 'Worldbuilding', 'Outline'], 'in the order the story is built');
    const stacked = await steps.evaluateAll(rows => rows.map(row => {
        const rect = row.getBoundingClientRect();
        return { top: Math.round(rect.top), height: Math.round(rect.height) };
    }));
    assert.ok(stacked[1].top >= stacked[0].top + stacked[0].height,
        `the worldbuilding step sits under the characters step, saw ${JSON.stringify(stacked)}`);
    assert.ok(stacked[2].top >= stacked[1].top + stacked[1].height,
        'and the outline step under that, rather than the three sitting in a row');
    const stepImports = ['Import characters', 'Import worldbuilding', 'Import outline'];
    for (const [index, label] of stepImports.entries()) {
        assert.equal(await steps.nth(index).locator('.story-generate-button').count(), 1,
            `step ${index + 1} offers a Generate`);
        assert.equal(await steps.nth(index).locator(`.story-import-button:text-is("${label}")`).count(), 1,
            `and an ${label}`);
    }
    // Characters and outline carry the sheet input their import reads; the
    // worldbuilding step reads the one in the page header, which is always there.
    assert.equal(await steps.nth(0).locator('input[type="file"]').count(), 1,
        'the characters step carries its own sheet input');
    assert.equal(await steps.nth(2).locator('input[type="file"]').count(), 1,
        'and so does the outline step');
    assert.equal(await steps.nth(1).locator('input[type="file"]').count(), 0,
        'while the worldbuilding step reads the header input');
    assert.equal(await page.locator(`${PANEL} .story-generate-steps button:text-is("Import CSV")`).count(), 0,
        'there is no sheet-less import left at the steps');

    // The worldbuilding half has no steps of its own, so its sheet is imported in
    // the page header instead.
    await leave(page);
    await openFromMenu(page, 'Worldbuilding');
    assert.equal(await title(page), 'Worldbuilding');
    assert.equal(await address(page), '#worldbuilding', 'each half has its own address');
    assert.deepEqual(await categoryLabels(page), ['places', 'items', 'lore'],
        'the worldbuilding half shows places, items and lore');
    assert.equal(await buttonCount(page, 'Export Worldbuilding'), 1);
    assert.equal(await buttonCount(page, 'Export Characters'), 0,
        'the worldbuilding half offers no character export');
    assert.equal(await buttonCount(page, 'Import Worldbuilding'), 1,
        'and can take a worldbuilding sheet of its own');
    assert.equal(await page.locator(`${PANEL} .compendium-page-header input[type="file"]`).count(), 1,
        'the worldbuilding sheet has one file input, in the header');

    await page.evaluate(async projectId => window.__test.seedCompendium(projectId, [
        { category: 'characters', title: 'Clara Vance', fields: { Personality: 'Guarded' } },
        { category: 'places', title: 'The vault', fields: { Role: 'setting', Location: 'Beneath the tower' } }
    ]), project.id);

    // Neither half lists the categories of the other.
    await leave(page);
    await openFromMenu(page, 'Story Bible');
    assert.equal(await page.locator(`${PANEL} .comp-category`, { hasText: 'places' }).count(), 0,
        'the story bible page hides the place category');
    await page.locator(`${PANEL} .comp-category`, { hasText: 'characters' }).click();
    await page.locator(`${PANEL} .comp-entry-title`, { hasText: 'Clara Vance' }).click();
    await page.waitForFunction(() => window.__test.getApp().currentCompEntry?.title === 'Clara Vance');
    assert.equal(await page.locator(`${PANEL} .sheet-field-row`).count(), 20,
        'a character shows the character columns');

    // The other half opens with nothing of this one selected.
    await leave(page);
    await openFromMenu(page, 'Worldbuilding');
    assert.equal(await page.locator(`${PANEL} .comp-category`, { hasText: 'characters' }).count(), 0,
        'the worldbuilding half hides the character category');
    assert.equal(await page.evaluate(() => window.__test.getApp().currentCompEntry), null,
        'and opens with nothing selected');
    assert.equal(await page.locator(`${PANEL} .sheet-field-row`).count(), 0);
    await page.locator(`${PANEL} .comp-category`, { hasText: 'places' }).click();
    await page.locator(`${PANEL} .comp-entry-title`, { hasText: 'The vault' }).click();
    await page.waitForFunction(() => window.__test.getApp().currentCompEntry?.title === 'The vault');
    assert.deepEqual(await page.locator(`${PANEL} .sheet-field-name`).allTextContents(),
        ['Role', 'Other Names', 'Sensory Description', 'Location'], 'a place shows the setting columns');

    // A search inside one half does not reach into the other.
    const search = page.locator(`${PANEL} input[placeholder="🔍 Search entries..."]`);
    await search.fill('Guarded');
    await page.waitForFunction(() => document.querySelectorAll('#compendium-panel .comp-entry').length === 0);
    await search.fill('');
    await page.waitForFunction(() => document.querySelectorAll('#compendium-panel .comp-entry').length === 1);
    assert.deepEqual(await categoryLabels(page), ['places', 'items', 'lore'], 'the half keeps its own categories');

    // A new entry is created in the half that is on screen.
    await page.locator(`${PANEL} .comp-category`, { hasText: 'items' })
        .locator('button:has-text("New Entry")').click();
    await page.waitForFunction(() => window.__test.getApp().currentCompEntry?.category === 'items');
    const created = await page.evaluate(() => {
        const entry = window.__test.getApp().currentCompEntry;
        return { category: entry.category, role: (entry.fields || {}).Role };
    });
    assert.deepEqual(created, { category: 'items', role: 'item' }, 'a new item starts as an item');

    // "Move to" only offers the categories of the open half.
    const vaultRow = page.locator(`${PANEL} .comp-entry`, { hasText: 'The vault' });
    await vaultRow.locator('button:has-text("Options")').click();
    const moves = await vaultRow.locator('.move-select option').allTextContents();
    assert.deepEqual(moves.map(text => text.trim()).filter(text => text !== 'Choose category'),
        ['places', 'items', 'lore'], 'an entry can only be moved inside its own half');
    await vaultRow.locator('button:has-text("Options")').click();

    // The page covers the whole window, so the Main Menu is behind it: the page
    // itself carries the way back, and reopening it comes back to the same half.
    await leave(page);
    await page.locator('.project-name-button').click();
    await open(page);
    assert.equal(await title(page), 'Worldbuilding', 'the page reopens on the half it was last on');

    // The address is what decides which half is open, and an edit still open is
    // settled before the half changes.
    await page.locator(`${PANEL} .comp-entry-title`, { hasText: 'The vault' }).click();
    await page.waitForFunction(() => window.__test.getApp().currentCompEntry?.title === 'The vault');
    await page.locator(`${PANEL} .sheet-field-row`, { hasText: 'Location' }).locator('textarea')
        .fill('The new location');
    await page.waitForFunction(() => window.__test.getApp().compendiumDirty);

    await page.evaluate(() => { window.location.hash = '#story-bible'; });
    const modal = page.locator('.modal', { hasText: 'Leave this entry?' });
    await modal.waitFor({ state: 'visible' });
    assert.equal(await title(page), 'Worldbuilding', 'the half does not change until the edit is settled');
    await modal.locator('button:has-text("Leave without saving")').click();
    await page.waitForFunction(() => window.__test.getApp().codexPanelLabel === 'Story Bible');
    assert.equal(await title(page), 'Story Bible');
    assert.equal(await address(page), '#story-bible', 'the address follows the half that is on screen');
    assert.deepEqual(await categoryLabels(page), ['characters', 'synopsis']);
    assert.equal(await entryCount(page), 1, 'the story bible page shows the character entry');

    console.log('The Story Bible and the worldbuilding page are separate Main Menu pages.');
});
