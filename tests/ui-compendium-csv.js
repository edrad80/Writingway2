// Character sheet CSV import/export through the compendium panel: the download,
// the per-column field editor, and the merge an import performs.
const assert = require('node:assert/strict');
const { readFileSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { run, openProject } = require('./browser-fixture');

const PANEL = '#compendium-panel';
const EXPORT = `${PANEL} button:has-text("Export CSV")`;
const NOTICE = `${PANEL} .comp-csv-notice span`;
const FILE_INPUT = `${PANEL} input[accept=".csv,text/csv"]`;

// The sheet's own columns, plus one the sheet does not have: the importer keeps
// unknown columns as fields, so an export stays lossless.
const SHEET_HEADER = 'Name,Role,Pronouns,Groups,Other Names,Personality,Motivations,Internal Conflict,' +
    'Strengths,Weaknesses,Character Arc,Physical Description,Dialogue Style,Methods,Power & Resources,' +
    'Relationship to Protagonist,Skills or Resources,Role in Story,Description,Function in Story,' +
    'Notable Detail,Blood Type';

// A category row is a sibling of the list it opens, so scope the entry lookups to
// it: two entries of different categories can share a name.
const entryTitle = (page, category, title) => page
    .locator(`${PANEL} .comp-category`, { hasText: category })
    .locator('xpath=following-sibling::div')
    .locator('.comp-entry', { hasText: title })
    .locator('.comp-entry-title');

const fieldInput = (page, name) =>
    page.locator(`${PANEL} .character-field-row`, { hasText: name }).locator('textarea');

const noticeText = async page => (await page.locator(NOTICE).textContent()).trim();

// The compendium field inputs are Alpine-bound, so poll the database rather than
// waiting on a page-side promise (a returned promise is truthy and resolves at once).
async function waitForEntry(page, id, check) {
    const deadline = Date.now() + 10000;
    let current = await page.evaluate(entryId => db.compendium.get(entryId), id);
    while (Date.now() < deadline) {
        if (current && check(current)) return current;
        await page.waitForTimeout(100);
        current = await page.evaluate(entryId => db.compendium.get(entryId), id);
    }
    throw new Error(`Entry never settled: ${JSON.stringify(current)}`);
}

run(async page => {
    const { project } = await openProject(page);
    await page.locator('.project-name-button').click();
    await page.waitForSelector(`${PANEL}.open`);

    // Exporting with nothing to export says so instead of downloading an empty file.
    await page.locator(EXPORT).click();
    await page.waitForSelector(NOTICE);
    assert.equal(await noticeText(page), 'No character entries to export yet');

    // A character written straight to the database, as an earlier import would have.
    const [clara] = await page.evaluate(async projectId => window.__test.seedCompendium(projectId, [{
        category: 'characters',
        title: 'Clara Vance',
        tags: ['Protagonist', 'Vance family'],
        summary: 'Clears the family debt',
        body: 'Free text notes.',
        fields: { Personality: 'Guarded, precise', 'Notable Detail': 'Keeps a brass key' }
    }]), project.id);

    // Export downloads a character sheet named after the project.
    const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.locator(EXPORT).click()
    ]);
    assert.equal(download.suggestedFilename(), 'Test manuscript characters.csv');
    const csv = readFileSync(await download.path(), 'utf8');
    const header = csv.split('\r\n')[0];
    assert.deepEqual(header.split(',').slice(0, 4), ['Name', 'Category', 'Tags', 'Summary']);
    assert.match(header, /,Personality,/);
    assert.ok(header.endsWith(',Notes'), `the body should be the last column, saw ${header.slice(-20)}`);
    assert.match(csv, /^Clara Vance,characters,Protagonist; Vance family,Clears the family debt,/m);
    assert.match(csv, /"Guarded, precise"/, 'a field containing a comma is quoted');
    assert.match(csv, /Keeps a brass key,Free text notes\.\r\n$/);
    assert.equal(await noticeText(page), 'Exported 1 character');

    // The entry's sheet columns are editable, one text field per column.
    await page.locator(`${PANEL} .comp-category`, { hasText: 'characters' }).click();
    await entryTitle(page, 'characters', 'Clara Vance').click();
    await page.waitForSelector(`${PANEL} .character-fields`);
    assert.equal(await page.locator(`${PANEL} .character-field-row`).count(), 20);
    assert.equal(await fieldInput(page, 'Personality').inputValue(), 'Guarded, precise');
    assert.equal(await fieldInput(page, 'Weaknesses').inputValue(), '');
    assert.equal((await page.locator(`${PANEL} .character-field-count`).textContent()).trim(), '2 / 20 filled');

    // Typing in a column marks the entry dirty, and saving stores it in the record.
    await fieldInput(page, 'Weaknesses').fill('Impatient, keeps score');
    await page.waitForFunction(() => window.__test.getApp().compendiumDirty);
    await page.locator(`${PANEL} button:has-text("Save")`).click();
    const saved = await waitForEntry(page, clara.id, e => (e.fields || {}).Weaknesses === 'Impatient, keeps score');
    assert.equal(saved.fields.Personality, 'Guarded, precise', 'other columns survive the save');
    assert.equal(saved.body, 'Free text notes.');
    assert.deepEqual(saved.tags, ['Protagonist', 'Vance family']);

    // Importing replaces a matching character, adds the rest, and leaves an
    // entry of another category alone even when its name matches.
    const otherId = await page.evaluate(async projectId => (await window.__test.seedCompendium(projectId,
        [{ category: 'lore', title: 'Nadia Cross', body: 'A rumour, not a person.' }]))[0].id, project.id);
    const file = join(tmpdir(), 'ww-character-sheet.csv');
    writeFileSync(file, [
        SHEET_HEADER,
        'Clara Vance,Protagonist,she/her,"The Vances","Clara, Clem",Patient and blunt,Clear the family debt,' +
        'Loyalty vs. the truth,Resolve,Impatient,From collector to owner,Tall with ink-stained hands,Clipped and dry,' +
        '"Collects what she is owed",The clearing house,Employer turned partner,Ledgers and old debts,' +
        'The one who clears it,She runs Meridian Clearing,"Opens the story",Hums while counting,A-',
        'Nadia Cross,Antagonist,she/her,Marsh Group,,Warm until crossed,Own the harbour,Brother vs. ambition,' +
        'Reads people,Refuses to lose,From courier to boss,Sharp suits and sharper words,Soft and final,' +
        'Rumours and leverage,The Marsh Group,Old friend turned rival,Networks and favours,' +
        'The pressure that closes in,She buys the harbour,"Complicates the middle",Always counts the exits,AB-'
    ].join('\r\n'), 'utf8');
    await page.locator(FILE_INPUT).setInputFiles(file);
    await page.waitForFunction(sel => document.querySelector(sel).textContent.includes('Imported'), NOTICE);
    assert.equal(await noticeText(page), 'Imported 2 characters (1 new, 1 updated)');

    const after = await page.evaluate(async ({ projectId, other }) => {
        const entries = await db.compendium.where('projectId').equals(projectId).toArray();
        const byTitle = (title, category) => entries.find(e => e.title === title && e.category === category);
        return {
            count: entries.length,
            clara: byTitle('Clara Vance', 'characters').fields,
            claraBody: byTitle('Clara Vance', 'characters').body,
            claraTags: byTitle('Clara Vance', 'characters').tags,
            lore: { category: (await db.compendium.get(other)).category,
                body: (await db.compendium.get(other)).body },
            newNadia: byTitle('Nadia Cross', 'characters').category,
            newNadiaFields: byTitle('Nadia Cross', 'characters').fields,
            countedField: byTitle('Clara Vance', 'characters').fields['Notes'],
        };
    }, { projectId: project.id, other: otherId });
    assert.equal(after.count, 3, 'the imported character is added, the matching one is updated in place');
    assert.equal(after.clara['Blood Type'], 'A-', 'an extra sheet column is kept as a field');
    assert.equal(after.clara['Notable Detail'], 'Hums while counting', 'a known column keeps its new value');
    assert.equal(after.clara['Personality'], 'Patient and blunt', 'an imported column replaces the old value');
    assert.equal(after.clara['Weaknesses'], 'Impatient', 'a column with a new value is replaced');
    assert.equal(after.claraBody, '', 'an import with no Notes column clears the old body');
    assert.deepEqual(after.claraTags, []);
    assert.deepEqual(after.lore, { category: 'lore', body: 'A rumour, not a person.' },
        'a lore entry that shares a name with an imported character is left alone');
    assert.equal(after.newNadia, 'characters');
    assert.equal(after.newNadiaFields['Function in Story'], 'Complicates the middle');
    assert.equal(after.countedField, undefined, 'the Notes column is the body, not a field');

    // The panel lists the imported character, and the editor shows its columns.
    await entryTitle(page, 'characters', 'Nadia Cross').click();
    await page.waitForFunction(() => window.__test.getApp().currentCompEntry.title === 'Nadia Cross');
    assert.equal(await fieldInput(page, 'Motivations').inputValue(), 'Own the harbour');
    assert.equal((await page.locator(`${PANEL} .character-field-count`).textContent()).trim(), '20 / 21 filled');

    // Searching finds an entry by its sheet columns, not just its title.
    const search = page.locator(`${PANEL} input[placeholder="🔍 Search entries..."]`);
    await search.fill('counts the exits');
    const characterList = page.locator(`${PANEL} .comp-category`, { hasText: 'characters' })
        .locator('xpath=following-sibling::div');
    await page.waitForFunction(() => document.querySelectorAll('#compendium-panel .comp-entry').length === 1);
    assert.equal(await characterList.locator('.comp-entry-title').textContent(), 'Nadia Cross');
    await search.fill('');
    await page.waitForFunction(() => document.querySelectorAll('#compendium-panel .comp-entry').length === 2);

    // Cancelling the confirmation changes nothing.
    await page.evaluate(() => { window.__confirm = window.confirm; window.confirm = () => false; });
    await page.locator(FILE_INPUT).setInputFiles(file);
    await page.waitForFunction(sel => document.querySelector(sel).textContent.includes('cancelled'), NOTICE);
    assert.equal(await noticeText(page), 'Import cancelled');
    assert.equal(await page.evaluate(projectId =>
        db.compendium.where('projectId').equals(projectId).count(), project.id), 3);
    await page.evaluate(() => { window.confirm = window.__confirm; });

    // An entry of another category has no character sheet columns to edit.
    await page.locator(`${PANEL} .comp-category`, { hasText: 'lore' }).click();
    await entryTitle(page, 'lore', 'Nadia Cross').click();
    await page.waitForFunction(() => window.__test.getApp().currentCompEntry.category === 'lore');
    assert.equal(await page.locator(`${PANEL} .character-fields`).count(), 0);
    assert.equal(await page.locator(`${PANEL} .comp-editor-body`).inputValue(), 'A rumour, not a person.');

    console.log('Character CSV export, field editing and import passed.');
});
