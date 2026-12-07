// Compendium CSV import/export through the compendium panel: the two downloads,
// the per-column field editor, and the merge an import performs.
const assert = require('node:assert/strict');
const { readFileSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { run, openProject } = require('./browser-fixture');

const PANEL = '#compendium-panel';
const EXPORT_CHARACTERS = `${PANEL} button:has-text("Export Characters")`;
const EXPORT_WORLD = `${PANEL} button:has-text("Export Worldbuilding")`;
const NOTICE = `${PANEL} .comp-csv-notice span`;
// Each import reads the sheet its own step writes: the characters step carries a
// character-sheet input, the worldbuilding half imports from its page header.
const CHARACTERS_INPUT = `${PANEL} .story-step:has-text("Characters") input[accept=".csv,text/csv"]`;
const WORLD_INPUT = `${PANEL} .compendium-page-header input[accept=".csv,text/csv"]`;

// The character sheet's own columns, plus one the sheet does not have: the
// importer keeps unknown columns as fields, so an export stays lossless.
const CHARACTER_HEADER = 'Name,Role,Pronouns,Groups,Other Names,Personality,Motivations,Internal Conflict,' +
    'Strengths,Weaknesses,Character Arc,Physical Description,Dialogue Style,Methods,Power & Resources,' +
    'Relationship to Protagonist,Skills or Resources,Role in Story,Description,Function in Story,' +
    'Notable Detail,Blood Type';

// The worldbuilding sheet: places, items and lore in one table, with Role
// saying which is which.
const WORLD_COLUMNS = ['Name', 'Role', 'Other Names', 'Goals', 'History', 'Headquarters',
    'Physical Description', 'Who owns this item', 'When it happened', 'What happened',
    'Implications', 'Sensory Description', 'Location', 'Description', 'History of Technology',
    'Effect on Society'];

const worldSheet = rows => [WORLD_COLUMNS.join(','), ...rows.map(row =>
    WORLD_COLUMNS.map(name => String(row[name] || '')).join(','))].join('\r\n') + '\r\n';

// A category row is a sibling of the list it opens, so scope the entry lookups to
// it: two entries of different categories can share a name.
const entryTitle = (page, category, title) => page
    .locator(`${PANEL} .comp-category`, { hasText: category })
    .locator('xpath=following-sibling::div')
    .locator('.comp-entry', { hasText: title })
    .locator('.comp-entry-title');

const fieldInput = (page, name) =>
    page.locator(`${PANEL} .sheet-field-row`, { hasText: name }).locator('textarea');

const noticeText = async page => (await page.locator(NOTICE).textContent()).trim();

// The notice is written a tick after the work finishes, so wait for its text.
async function waitForNotice(page, wanted) {
    await page.waitForFunction(({ sel, text }) => document.querySelector(sel).textContent.includes(text),
        { sel: NOTICE, text: wanted });
    return noticeText(page);
}

async function exportCsv(page, button) {
    const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.locator(button).click()
    ]);
    return { name: download.suggestedFilename(), text: readFileSync(await download.path(), 'utf8') };
}

// The two sheets live on the two pages that carry an entry list (the cast, the
// worldbuilding), and each page offers the export of its own sheet.
async function openPanel(page, mode) {
    await page.evaluate(async wanted => {
        const app = window.__test.getApp();
        app.showCodexPanel = false;
        await app.openCompendium(wanted);
    }, mode);
    await page.waitForFunction(wanted => window.__test.getApp().codexPanelMode === wanted, mode);
}

// Every page of the four is in the DOM at once, hidden behind x-show, so the
// entry counts look at the page that is on screen.
const shownEntries = (page, count) => page.waitForFunction(wanted =>
    [...document.querySelectorAll('#compendium-panel .comp-entry')]
        .filter(element => element.getBoundingClientRect().height > 0).length === wanted, count);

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

    // Exporting a sheet with nothing in it says so instead of writing an empty file.
    await openPanel(page, 'cast');
    await page.locator(EXPORT_CHARACTERS).click();
    assert.equal(await waitForNotice(page, 'No character entries to export yet'), 'No character entries to export yet');
    await openPanel(page, 'worldbuilding');
    await page.locator(EXPORT_WORLD).click();
    assert.equal(await waitForNotice(page, 'No worldbuilding entries to export yet'), 'No worldbuilding entries to export yet');
    await openPanel(page, 'cast');

    // A character written straight to the database, as an earlier import would have.
    const [clara] = await page.evaluate(async projectId => window.__test.seedCompendium(projectId, [{
        category: 'characters',
        title: 'Clara Vance',
        tags: ['Protagonist', 'Vance family'],
        summary: 'Clears the family debt',
        body: 'Free text notes.',
        fields: { Personality: 'Guarded, precise', 'Notable Detail': 'Keeps a brass key' }
    }]), project.id);

    // The character export downloads a sheet named after the project.
    const characters = await exportCsv(page, EXPORT_CHARACTERS);
    assert.equal(characters.name, 'Test manuscript characters.csv');
    const characterHeader = characters.text.split('\r\n')[0];
    assert.deepEqual(characterHeader.split(',').slice(0, 4), ['Name', 'Category', 'Tags', 'Summary']);
    assert.match(characterHeader, /,Personality,/);
    assert.ok(characterHeader.endsWith(',Notes'), `the body should be the last column, saw ${characterHeader.slice(-20)}`);
    assert.match(characters.text, /^Clara Vance,characters,Protagonist; Vance family,Clears the family debt,/m);
    assert.match(characters.text, /"Guarded, precise"/, 'a field containing a comma is quoted');
    assert.match(characters.text, /Keeps a brass key,Free text notes\.\r\n$/);
    assert.equal(await waitForNotice(page, 'Exported 1 character'), 'Exported 1 character');

    // The entry's sheet columns are editable, one text field per column.
    await page.locator(`${PANEL} .comp-category`, { hasText: 'characters' }).click();
    await entryTitle(page, 'characters', 'Clara Vance').click();
    await page.waitForSelector(`${PANEL} .sheet-fields`);
    assert.equal(await page.locator(`${PANEL} .sheet-field-row`).count(), 20);
    assert.equal(await fieldInput(page, 'Personality').inputValue(), 'Guarded, precise');
    assert.equal(await fieldInput(page, 'Weaknesses').inputValue(), '');
    assert.equal((await page.locator(`${PANEL} .sheet-field-count`).textContent()).trim(), '2 / 20 filled');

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
    const charactersFile = join(tmpdir(), 'ww-character-sheet.csv');
    writeFileSync(charactersFile, [
        CHARACTER_HEADER,
        'Clara Vance,Protagonist,she/her,"The Vances","Clara, Clem",Patient and blunt,Clear the family debt,' +
        'Loyalty vs. the truth,Resolve,Impatient,From collector to owner,Tall with ink-stained hands,Clipped and dry,' +
        '"Collects what she is owed",The clearing house,Employer turned partner,Ledgers and old debts,' +
        'The one who clears it,She runs Meridian Clearing,"Opens the story",Hums while counting,A-',
        'Nadia Cross,Antagonist,she/her,Marsh Group,,Warm until crossed,Own the harbour,Brother vs. ambition,' +
        'Reads people,Refuses to lose,From courier to boss,Sharp suits and sharper words,Soft and final,' +
        'Rumours and leverage,The Marsh Group,Old friend turned rival,Networks and favours,' +
        'The pressure that closes in,She buys the harbour,"Complicates the middle",Always counts the exits,AB-'
    ].join('\r\n'), 'utf8');
    // The sheet is taken in the way the writer takes it in: the Characters step
    // owns the button, and the button owns the hidden input.
    const [chooser] = await Promise.all([
        page.waitForEvent('filechooser'),
        page.locator(`${PANEL} .story-step:has-text("Characters") .story-import-button`).click()
    ]);
    await chooser.setFiles(charactersFile);
    assert.equal(await waitForNotice(page, 'Imported 2 entries'), 'Imported 2 entries (1 new, 1 updated)');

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
            countedField: byTitle('Clara Vance', 'characters').fields['Notes']
        };
    }, { projectId: project.id, other: otherId });
    assert.equal(after.count, 3, 'the imported character is added, the matching one is updated in place');
    assert.equal(after.clara['Blood Type'], 'A-', 'an extra sheet column is kept as a field');
    assert.equal(after.clara['Personality'], 'Patient and blunt', 'an imported column replaces the old value');
    assert.equal(after.clara['Notable Detail'], 'Hums while counting', 'a known column keeps its new value');
    assert.equal(after.clara['Weaknesses'], 'Impatient', 'a column with a new value is replaced');
    assert.equal(after.claraBody, '', 'an import with no Notes column clears the old body');
    assert.deepEqual(after.claraTags, []);
    assert.deepEqual(after.lore, { category: 'lore', body: 'A rumour, not a person.' },
        'a lore entry that shares a name with an imported character is left alone');
    assert.equal(after.newNadia, 'characters');
    assert.equal(after.newNadiaFields['Function in Story'], 'Complicates the middle');
    assert.equal(after.countedField, undefined, 'the Notes column is the body, not a field');

    // A step knows which sheet it takes: a worldbuilding sheet handed to the
    // Characters step comes back with a word on where it belongs, and nothing is
    // filed under the wrong categories.
    const wrongSheet = join(tmpdir(), 'ww-wrong-sheet.csv');
    writeFileSync(wrongSheet, worldSheet([{ Name: 'The Folkestone Tunnel', Role: 'setting' }]), 'utf8');
    const beforeRefusal = await page.evaluate(projectId =>
        db.compendium.where('projectId').equals(projectId).count(), project.id);
    await page.locator(CHARACTERS_INPUT).setInputFiles(wrongSheet);
    assert.equal(await waitForNotice(page, 'That file holds worldbuilding, not characters'),
        'That file holds worldbuilding, not characters. Choose it under Worldbuilding');
    assert.equal(await page.evaluate(projectId =>
        db.compendium.where('projectId').equals(projectId).count(), project.id), beforeRefusal,
        'the refused sheet is not filed anyway');

    // The panel lists the imported character, and the editor shows its columns.
    await entryTitle(page, 'characters', 'Nadia Cross').click();
    await page.waitForFunction(() => window.__test.getApp().currentCompEntry?.title === 'Nadia Cross');
    assert.equal(await fieldInput(page, 'Motivations').inputValue(), 'Own the harbour');
    assert.equal((await page.locator(`${PANEL} .sheet-field-count`).textContent()).trim(), '20 / 21 filled');

    // Searching finds an entry by its sheet columns, not just its title.
    const search = page.locator(`${PANEL} input[placeholder="Search entries..."]`);
    await search.fill('counts the exits');
    const characterList = page.locator(`${PANEL} .comp-category`, { hasText: 'characters' })
        .locator('xpath=following-sibling::div');
    await shownEntries(page, 1);
    assert.equal(await characterList.locator('.comp-entry-title').textContent(), 'Nadia Cross');
    await search.fill('');
    await shownEntries(page, 2);

    // ---- The worldbuilding sheet: places, items and lore, in the other half ----
    await openPanel(page, 'worldbuilding');

    // A place, an item and a lore entry, one of them with a column the sheet
    // does not have.
    await page.evaluate(async projectId => window.__test.seedCompendium(projectId, [
        { category: 'places', title: 'The vault', tags: ['Basement'],
            fields: { Role: 'setting', Location: 'Beneath Meridian Tower', Climate: 'Cold' } },
        { category: 'items', title: 'The Brass Key', fields: { Role: 'item', 'Who owns this item': 'Clara Vance' } }
    ]), project.id);

    const worldExport = await exportCsv(page, EXPORT_WORLD);
    assert.equal(worldExport.name, 'Test manuscript worldbuilding.csv');
    const worldHeader = worldExport.text.split('\r\n')[0];
    assert.deepEqual(worldHeader.split(',').slice(0, 4), ['Name', 'Category', 'Tags', 'Summary']);
    assert.deepEqual(worldHeader.split(',').slice(4, 19), WORLD_COLUMNS.slice(1));
    assert.deepEqual(worldHeader.split(',').slice(19), ['Climate', 'Notes'],
        'a column the sheet does not have is kept before the body');
    const column = (row, name) => row.split(',')[worldHeader.split(',').indexOf(name)];
    const rows = worldExport.text.split('\r\n').slice(1);
    const rowFor = title => rows.find(row => row.startsWith(title + ','));
    assert.equal(column(rowFor('The vault'), 'Category'), 'places', 'the row carries its own category');
    assert.equal(column(rowFor('The vault'), 'Role'), 'setting');
    assert.equal(column(rowFor('The vault'), 'Tags'), 'Basement');
    assert.equal(column(rowFor('The vault'), 'Location'), 'Beneath Meridian Tower');
    assert.equal(column(rowFor('The vault'), 'Climate'), 'Cold');
    assert.equal(column(rowFor('The Brass Key'), 'Role'), 'item',
        'a world entry with no stored Role exports the role of its category');
    assert.ok(rowFor('Nadia Cross'), 'a lore entry is part of the worldbuilding sheet');
    assert.equal(await waitForNotice(page, 'Exported 3 worldbuilding entries'), 'Exported 3 worldbuilding entries');

    // Importing the worldbuilding sheet files each row by its Role.
    const worldFile = join(tmpdir(), 'ww-worldbuilding-sheet.csv');
    writeFileSync(worldFile, worldSheet([
        { Name: 'The vault', Category: 'places', Role: 'setting', Location: 'Beneath Meridian Tower',
            'Sensory Description': 'Damp concrete and strip lights' },
        { Name: 'The Folkestone Tunnel', Role: 'setting' },
        { Name: 'Clara\'s Key', Role: 'item', 'Physical Description': 'A black hardware token',
            'Who owns this item': 'Clara Vance' },
        { Name: 'The Panic Button', Role: 'technology', Description: 'A self destruct for the records',
            'Effect on Society': 'Destroys the company that built it' },
        { Name: 'The Blast', Role: 'key_event', 'When it happened': 'Thursday 12 November',
            'What happened': 'A bomb destroys the convoy' },
        { Name: 'The Deadline', Role: 'lore', Description: 'Forty eight hours' }
    ]), 'utf8');
    await page.locator(WORLD_INPUT).setInputFiles(worldFile);
    assert.equal(await waitForNotice(page, 'Imported 6 entries'),
        'Imported 6 entries (5 new, 1 updated)');

    const worldEntries = await page.evaluate(async projectId => {
        const entries = await db.compendium.where('projectId').equals(projectId).toArray();
        const byTitle = title => entries.find(e => e.title === title);
        return {
            filed: ['The Folkestone Tunnel', 'Clara\'s Key', 'The Panic Button', 'The Blast', 'The Deadline']
                .map(title => [title, byTitle(title).category]),
            vault: byTitle('The vault').fields,
            tech: byTitle('The Panic Button').fields,
            role: byTitle('The Blast').fields.Role
        };
    }, project.id);
    assert.deepEqual(worldEntries.filed, [
        ['The Folkestone Tunnel', 'places'],
        ['Clara\'s Key', 'items'],
        ['The Panic Button', 'items'],
        ['The Blast', 'lore'],
        ['The Deadline', 'lore']
    ], 'a setting is a place, an item and a technology are items, an event and lore are lore');
    assert.equal(worldEntries.vault['Sensory Description'], 'Damp concrete and strip lights');
    assert.equal(worldEntries.vault.Location, 'Beneath Meridian Tower');
    assert.equal(worldEntries.tech['Effect on Society'], 'Destroys the company that built it');
    assert.equal(worldEntries.role, 'key_event', 'the sheet Role is kept as a field');

    // A place opens with the columns a setting uses, and a new Role re-reads them.
    await page.locator(`${PANEL} .comp-category`, { hasText: 'places' }).click();
    await entryTitle(page, 'places', 'The Folkestone Tunnel').click();
    await page.waitForFunction(() => window.__test.getApp().currentCompEntry?.title === 'The Folkestone Tunnel');
    assert.deepEqual(await page.locator(`${PANEL} .sheet-field-name`).allTextContents(),
        ['Role', 'Other Names', 'Sensory Description', 'Location']);
    assert.equal((await page.locator(`${PANEL} .sheet-field-count`).textContent()).trim(), '1 / 4 filled');

    await fieldInput(page, 'Role').fill('organization');
    await page.locator(`${PANEL} h3`).click();
    await page.waitForFunction(() => window.__test.getApp().compendiumFieldNames.length === 5);
    assert.deepEqual(await page.locator(`${PANEL} .sheet-field-name`).allTextContents(),
        ['Role', 'Other Names', 'Goals', 'History', 'Headquarters']);
    assert.equal((await page.locator(`${PANEL} .sheet-field-count`).textContent()).trim(), '1 / 5 filled');

    // Cancelling the confirmation changes nothing.
    const before = await page.evaluate(projectId =>
        db.compendium.where('projectId').equals(projectId).count(), project.id);
    await page.evaluate(() => { window.__confirm = window.confirm; window.confirm = () => false; });
    await page.locator(WORLD_INPUT).setInputFiles(worldFile);
    assert.equal(await waitForNotice(page, 'Import cancelled'), 'Import cancelled');
    assert.equal(await page.evaluate(projectId =>
        db.compendium.where('projectId').equals(projectId).count(), project.id), before);
    await page.evaluate(() => { window.confirm = window.__confirm; });

    // An entry of a category with no sheet has no sheet columns to edit. The
    // synopsis entries are the one category the notes page lists, so the entry is
    // seeded first: the page shows the notes alone until the project holds one.
    await page.evaluate(async projectId => window.__test.seedCompendium(projectId,
        [{ category: 'synopsis', title: 'A note of the old kind', body: 'Kept.' }]), project.id);
    await openPanel(page, 'story');
    await page.locator(`${PANEL} .comp-category:visible`, { hasText: 'synopsis' })
        .locator('button:has-text("New Entry")').click();
    await page.waitForFunction(() => window.__test.getApp().currentCompEntry?.category === 'synopsis');
    assert.equal(await page.locator(`${PANEL} .sheet-fields`).count(), 0);
    assert.equal(await page.locator(`${PANEL} .sheet-field-row`).count(), 0);

    console.log('Compendium CSV export, field editing and import passed for both sheets.');
});
