// The Compendium panel is split in two halves, one Main Menu entry each:
// characters and synopsis on one side, worldbuilding (places, items, lore) on
// the other. Each half lists, searches, creates, moves and exports only its own.
const assert = require('node:assert/strict');
const { run, openProject } = require('./browser-fixture');

const PANEL = '#compendium-panel';
const MENU = '.action-menu';
const categoryLabels = page => page.locator(`${PANEL} .comp-category-label`).allTextContents();
const title = async page => (await page.locator(`${PANEL} h3`).textContent()).trim();
const buttonCount = (page, label) => page.locator(`${PANEL} button:has-text("${label}")`).count();
const entryCount = page => page.locator(`${PANEL} .comp-entry`).count();

// The Main Menu is the dropdown that holds the two panel entries.
async function mainMenu(page) {
    await page.locator('button[title="Main Menu"]').click();
    const menu = page.locator(MENU, { hasText: 'Back to Projects' });
    await menu.waitFor({ state: 'visible' });
    return menu;
}

async function openFromMenu(page, label) {
    const menu = await mainMenu(page);
    await menu.locator(`button:has-text("${label}")`).click();
    await page.waitForSelector(`${PANEL}.open`);
    await page.waitForFunction(wanted => window.__test.getApp().codexPanelLabel === wanted,
        label === 'Worldbuilding' ? 'Worldbuilding' : 'Compendium');
}

run(async page => {
    const { project } = await openProject(page);

    // Both halves are separate entries in the Main Menu, one under the other.
    const menu = await mainMenu(page);
    const entries = await menu.locator('button').allTextContents();
    const compendiumAt = entries.findIndex(text => text.includes('Compendium'));
    const worldAt = entries.findIndex(text => text.includes('Worldbuilding'));
    assert.ok(compendiumAt !== -1, `the Main Menu lists the Compendium, saw ${entries.join(' | ')}`);
    assert.ok(worldAt !== -1, `the Main Menu lists Worldbuilding, saw ${entries.join(' | ')}`);
    assert.equal(worldAt, compendiumAt + 1, 'the two compendium entries sit next to each other');
    await menu.locator('button:has-text("Compendium")').click();
    await page.waitForSelector(`${PANEL}.open`);

    // Each half carries its own title, its categories and its own export.
    assert.equal(await title(page), 'Compendium');
    assert.deepEqual(await categoryLabels(page), ['characters', 'synopsis'],
        'the Compendium shows characters and synopsis');
    assert.equal(await buttonCount(page, 'Export Characters'), 1);
    assert.equal(await buttonCount(page, 'Export Worldbuilding'), 0,
        'the character half offers no worldbuilding export');
    assert.equal(await buttonCount(page, 'Import CSV'), 1, 'either half can import either sheet');

    await openFromMenu(page, 'Worldbuilding');
    assert.equal(await title(page), 'Worldbuilding');
    assert.deepEqual(await categoryLabels(page), ['places', 'items', 'lore'],
        'the worldbuilding half shows places, items and lore');
    assert.equal(await buttonCount(page, 'Export Worldbuilding'), 1);
    assert.equal(await buttonCount(page, 'Export Characters'), 0,
        'the worldbuilding half offers no character export');

    await page.evaluate(async projectId => window.__test.seedCompendium(projectId, [
        { category: 'characters', title: 'Clara Vance', fields: { Personality: 'Guarded' } },
        { category: 'places', title: 'The vault', fields: { Role: 'setting', Location: 'Beneath the tower' } }
    ]), project.id);

    // Neither half lists the categories of the other.
    await openFromMenu(page, 'Compendium');
    assert.equal(await page.locator(`${PANEL} .comp-category`, { hasText: 'places' }).count(), 0,
        'the character half hides the place category');
    await page.locator(`${PANEL} .comp-category`, { hasText: 'characters' }).click();
    await page.locator(`${PANEL} .comp-entry-title`, { hasText: 'Clara Vance' }).click();
    await page.waitForFunction(() => window.__test.getApp().currentCompEntry?.title === 'Clara Vance');
    assert.equal(await page.locator(`${PANEL} .sheet-field-row`).count(), 20,
        'a character shows the character columns');

    // Switching halves leaves the other half's entry behind.
    await openFromMenu(page, 'Worldbuilding');
    assert.equal(await page.locator(`${PANEL} .comp-category`, { hasText: 'characters' }).count(), 0,
        'the worldbuilding half hides the character category');
    assert.equal(await page.evaluate(() => window.__test.getApp().currentCompEntry), null,
        'the other half opens with nothing selected');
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

    // The project name button toggles the half that was open, and asking for the
    // other half with unsaved edits is guarded.
    await page.locator('.project-name-button').click();
    await page.waitForFunction(() => !window.__test.getApp().showCodexPanel);
    await page.locator('.project-name-button').click();
    await page.waitForSelector(`${PANEL}.open`);
    assert.equal(await title(page), 'Worldbuilding', 'the panel reopens on the half it was last on');

    await page.locator(`${PANEL} .comp-entry-title`, { hasText: 'The vault' }).click();
    await page.waitForFunction(() => window.__test.getApp().currentCompEntry?.title === 'The vault');
    await page.locator(`${PANEL} .sheet-field-row`, { hasText: 'Location' }).locator('textarea')
        .fill('The new location');
    await page.waitForFunction(() => window.__test.getApp().compendiumDirty);

    const guard = await mainMenu(page);
    await guard.locator('button:has-text("Compendium")').click();
    const modal = page.locator('.modal', { hasText: 'Leave this entry?' });
    await modal.waitFor({ state: 'visible' });
    assert.equal(await title(page), 'Worldbuilding', 'the half does not change until the edit is settled');
    await modal.locator('button:has-text("Leave without saving")').click();
    await page.waitForFunction(() => window.__test.getApp().codexPanelLabel === 'Compendium');
    assert.equal(await title(page), 'Compendium');
    assert.deepEqual(await categoryLabels(page), ['characters', 'synopsis']);
    assert.equal(await entryCount(page), 1, 'the character half shows the character entry');

    console.log('Compendium and worldbuilding are separate Main Menu panels.');
});
