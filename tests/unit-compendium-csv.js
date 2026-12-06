// Compendium CSV: parsing, serialising, and the entry mapping in both
// directions, for the character sheet and the worldbuilding sheet, including the
// quoting rules and the columns the planning sheets really use.
const assert = require('node:assert/strict');
const { test } = require('node:test');

// The modules are browser IIFEs that hang themselves off `window`, so give them one.
function load() {
    global.window = {};
    require('../src/modules/csv-format.js');
    require('../src/modules/compendium-csv.js');
    const CompendiumCsv = global.window.CompendiumCsv;
    delete global.window;
    return CompendiumCsv;
}

const csv = load();
const CATEGORIES = ['characters', 'places', 'items', 'lore', 'synopsis'];

// The header of the Meridian_Clearing_Characters sheet, which is the shape the
// importer has to accept.
const CHARACTER_HEADER = ['Name', 'Role', 'Pronouns', 'Groups', 'Other Names', 'Personality',
    'Motivations', 'Internal Conflict', 'Strengths', 'Weaknesses', 'Character Arc',
    'Physical Description', 'Dialogue Style', 'Methods', 'Power & Resources',
    'Relationship to Protagonist', 'Skills or Resources', 'Role in Story', 'Description',
    'Function in Story', 'Notable Detail'];

// The header of the Meridian_Clearing_Worldbuilding sheet: places, items and lore
// share one table, and Role says which is which.
const WORLD_HEADER = ['Name', 'Role', 'Other Names', 'Goals', 'History', 'Headquarters',
    'Physical Description', 'Who owns this item', 'When it happened', 'What happened',
    'Implications', 'Sensory Description', 'Location', 'Description', 'History of Technology',
    'Effect on Society'];

const sheetText = (header, rows) => [header.join(','), ...rows.map(row =>
    header.map(name => String(row[name] || '')).join(','))].join('\r\n') + '\r\n';

const worldSheet = (...rows) => sheetText(WORLD_HEADER, rows);

test('a parsed header becomes the row keys, with blanks for short rows', () => {
    const { headers, rows } = csv.parseCsv('Name,Role\nClara Vance,Protagonist\nAris Thorne');
    assert.deepEqual(headers, ['Name', 'Role']);
    assert.deepEqual(rows, [
        { Name: 'Clara Vance', Role: 'Protagonist' },
        { Name: 'Aris Thorne', Role: '' }
    ]);
});

test('quoted fields keep commas, quotes and newlines', () => {
    const text = 'Name,Description\r\n"Vance, Clara","She said ""no""\r\nthen left."\r\n';
    const { rows } = csv.parseCsv(text);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].Name, 'Vance, Clara');
    assert.equal(rows[0].Description, 'She said "no"\r\nthen left.');
});

test('a byte order mark and blank trailing lines do not become rows', () => {
    const { headers, rows } = csv.parseCsv('\uFEFFName,Role\nLeo Vance,Ally\n\n');
    assert.deepEqual(headers, ['Name', 'Role']);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].Name, 'Leo Vance');
});

test('an empty file parses to no columns and no rows', () => {
    assert.deepEqual(csv.parseCsv(''), { headers: [], rows: [] });
    assert.deepEqual(csv.parseCsv('Name,Role\n\n'), { headers: ['Name', 'Role'], rows: [] });
});

test('exports quote only the fields that need it and end every line with CRLF', () => {
    const text = csv.toCsv([{ Name: 'Clara', Notes: 'line one\nline two', Role: 'He said "go", then waited' }],
        ['Name', 'Role', 'Notes']);
    assert.equal(text,
        'Name,Role,Notes\r\n' +
        'Clara,"He said ""go"", then waited","line one\nline two"\r\n');
});

test('tags split on semicolons and pipes, trimmed and capped at ten', () => {
    assert.deepEqual(csv.splitTags('Vance family; Protagonist|Clara'), ['Vance family', 'Protagonist', 'Clara']);
    assert.deepEqual(csv.splitTags(''), []);
    assert.deepEqual(csv.splitTags(' ; | '), []);
    assert.equal(csv.splitTags('a;b;c;d;e;f;g;h;i;j;k;l').length, 10);
});

test('a category is matched against the app list whatever its case or number', () => {
    assert.equal(csv.normalizeCategory('characters', CATEGORIES), 'characters');
    assert.equal(csv.normalizeCategory('Character', CATEGORIES), 'characters');
    assert.equal(csv.normalizeCategory('PLACE', CATEGORIES), 'places');
    assert.equal(csv.normalizeCategory(' items ', CATEGORIES), 'items');
    assert.equal(csv.normalizeCategory('', CATEGORIES), 'characters');
    assert.equal(csv.normalizeCategory('spaceship', CATEGORIES), 'characters');
});

test('a sheet filed under the old notes category lands in synopsis', () => {
    assert.equal(csv.normalizeCategory('Notes', CATEGORIES), 'synopsis');
    assert.equal(csv.normalizeCategory('note', CATEGORIES), 'synopsis');
    const { entries } = csv.csvToEntries(
        'Name,Category,Notes\nOld note,notes,Written before the rename\n',
        { categories: CATEGORIES, defaultCategory: 'characters' });
    assert.equal(entries[0].category, 'synopsis', 'the renamed category holds the row');
    assert.equal(entries[0].body, 'Written before the rename', 'and its body comes along');
});

test('the two sheets are the columns of the planning sheets', () => {
    assert.deepEqual(csv.CHARACTER_COLUMNS, CHARACTER_HEADER.slice(1));
    assert.deepEqual(csv.WORLD_COLUMNS, WORLD_HEADER.slice(1));
});

test('a character entry becomes a row with its fields as columns', () => {
    const row = csv.entryToRow({
        title: 'Clara Vance', category: 'characters', tags: ['Protagonist', 'Vance family'],
        summary: 'The one who clears it', body: 'Free text notes.',
        fields: { Personality: 'Guarded', 'Power & Resources': 'Runs the clearing house' }
    });
    assert.equal(row.Name, 'Clara Vance');
    assert.equal(row.Tags, 'Protagonist; Vance family');
    assert.equal(row.Summary, 'The one who clears it');
    assert.equal(row.Notes, 'Free text notes.');
    assert.equal(row.Personality, 'Guarded');
    assert.equal(row['Power & Resources'], 'Runs the clearing house');
});

test('a character export lists the sheet columns, then extras, then Notes', () => {
    const text = csv.entriesToCsv([{
        title: 'Clara Vance', category: 'characters', fields: { Personality: 'Guarded', 'Blood Type': 'A-' }
    }]);
    const { headers } = csv.parseCsv(text);
    assert.deepEqual(headers.slice(0, 4), ['Name', 'Category', 'Tags', 'Summary']);
    assert.deepEqual(headers.slice(4, 24), csv.CHARACTER_COLUMNS);
    assert.deepEqual(headers.slice(24), ['Blood Type', 'Notes']);
});

test('a character export re-imports to the same entries, columns and all', () => {
    const entries = [{
        title: 'Clara Vance', category: 'characters', tags: ['Protagonist'],
        summary: 'Clears the debt', body: 'Body text,\nwith a newline and a "quote".',
        fields: { Personality: 'Guarded, precise', Pronouns: 'she/her', 'Blood Type': 'A-' }
    }];
    const { sheet, entries: back } = csv.csvToEntries(csv.entriesToCsv(entries), { categories: CATEGORIES });
    assert.equal(sheet, 'characters');
    assert.equal(back.length, 1);
    assert.equal(back[0].title, 'Clara Vance');
    assert.equal(back[0].category, 'characters');
    assert.deepEqual(back[0].tags, ['Protagonist']);
    assert.equal(back[0].summary, 'Clears the debt');
    assert.equal(back[0].body, 'Body text,\nwith a newline and a "quote".');
    assert.deepEqual(back[0].fields, entries[0].fields);
});

test('the app\'s own character sheet imports as characters with every column kept', () => {
    const text = sheetText(CHARACTER_HEADER, [{
        Name: 'Clara Vance', Role: 'Protagonist', Pronouns: 'she/her', Groups: 'The Vances',
        'Other Names': 'Clara', Personality: 'Guarded but loyal', Motivations: 'Clear the family debt',
        'Internal Conflict': 'Loyalty vs. the truth', Strengths: 'Resolve', Weaknesses: 'Impatience',
        'Character Arc': 'From debt collector to owner', 'Physical Description': 'Tall',
        'Dialogue Style': 'Clipped and dry', Methods: 'Collects what she is owed',
        'Power & Resources': 'The clearing house', 'Relationship to Protagonist': 'Employer turned partner',
        'Skills or Resources': 'Ledgers', 'Role in Story': 'The one who clears it',
        Description: 'She runs Meridian Clearing', 'Function in Story': 'Opens the story',
        'Notable Detail': 'Keeps a brass key'
    }]);
    const { sheet, entries } = csv.csvToEntries(text, { categories: CATEGORIES });
    assert.equal(sheet, 'characters', 'a sheet whose columns are the character sheet is characters');
    assert.equal(entries[0].title, 'Clara Vance');
    assert.equal(entries[0].category, 'characters', 'a sheet with no Category column imports as characters');
    assert.equal(entries[0].summary, '', 'a sheet with no Summary column leaves it empty');
    assert.equal(entries[0].body, '', 'a sheet with no Notes column leaves the body empty');
    assert.equal(Object.keys(entries[0].fields).length, 20);
    assert.equal(entries[0].fields.Role, 'Protagonist', 'a character Role is a field, not a category');
    assert.equal(entries[0].fields['Function in Story'], 'Opens the story');
    assert.equal(entries[0].fields['Notable Detail'], 'Keeps a brass key');
});

test('a worldbuilding sheet files each row by its Role', () => {
    const text = worldSheet(
        { Name: 'Meridian Tower: The 14th Floor', Role: 'setting', 'Sensory Description': 'Grey desks and cold coffee',
            Location: 'The 14th floor of Meridian Tower' },
        { Name: 'Clara\'s Key', Role: 'item', 'Physical Description': 'A black hardware token',
            'Who owns this item': 'Clara Vance' },
        { Name: 'The Panic Button', Role: 'technology', Description: 'A self destruct for the company records',
            'History of Technology': 'Built in 2019', 'Effect on Society': 'Destroys the company that built it' },
        { Name: 'Meridian Clearing', Role: 'organization', Goals: 'To float the company',
            Headquarters: 'Meridian Tower' },
        { Name: 'The Blast', Role: 'key_event', 'When it happened': 'Thursday 12 November',
            'What happened': 'A bomb destroys the convoy', Implications: 'The market resolves' },
        { Name: 'The Deadline', Role: 'lore', Description: 'Forty eight hours' }
    );
    const { sheet, entries } = csv.csvToEntries(text, { categories: CATEGORIES });
    assert.equal(sheet, 'world');
    assert.deepEqual(entries.map(entry => [entry.title, entry.category]), [
        ['Meridian Tower: The 14th Floor', 'places'],
        ['Clara\'s Key', 'items'],
        ['The Panic Button', 'items'],
        ['Meridian Clearing', 'lore'],
        ['The Blast', 'lore'],
        ['The Deadline', 'lore']
    ]);
    assert.equal(entries[0].fields.Role, 'setting', 'the sheet Role is kept as a field');
    assert.equal(entries[0].fields.Location, 'The 14th floor of Meridian Tower');
    assert.equal(entries[2].fields['Effect on Society'], 'Destroys the company that built it');
    assert.equal(entries[0].fields['Who owns this item'], undefined, 'a blank cell is not stored');
});

test('a worldbuilding row with no usable Role is filed by the columns it fills', () => {
    const { entries } = csv.csvToEntries(worldSheet(
        { Name: 'The Rotherhithe Safe House', Location: 'South east London' },
        { Name: 'A brass key', 'Who owns this item': 'Clara Vance' },
        { Name: 'The freeze', 'What happened': 'Clara places a hold' },
        { Name: 'A setting with no columns filled at all' }
    ), { categories: CATEGORIES });
    assert.deepEqual(entries.map(entry => entry.category), ['places', 'items', 'lore', 'lore'],
        'lore is where a worldbuilding row lands when nothing says otherwise');
});

test('the app\'s Category column wins over Role, and the disagreement is reported', () => {
    const agreed = csv.csvToEntries(sheetText(['Name', 'Category', 'Role', 'Location'],
        [{ Name: 'The vault', Category: 'places', Role: 'setting', Location: 'Basement' }]),
    { categories: CATEGORIES });
    assert.equal(agreed.entries[0].category, 'places');
    assert.equal(agreed.disagreements, 0);

    // The entry was moved to items in the app, so re-importing must not undo it.
    const moved = csv.csvToEntries(sheetText(['Name', 'Category', 'Role', 'Location'],
        [{ Name: 'The vault', Category: 'items', Role: 'setting', Location: 'Basement' }]),
    { categories: CATEGORIES });
    assert.equal(moved.entries[0].category, 'items');
    assert.equal(moved.disagreements, 1);
});

test('a worldbuilding export carries the category, the role and every world column', () => {
    const text = csv.entriesToCsv([
        { title: 'The vault', category: 'places', fields: { Role: 'setting', Location: 'Basement' } },
        { title: 'Clara\'s Key', category: 'items', fields: {} },
        { title: 'The Blast', category: 'lore', fields: { Role: 'key_event' } }
    ]);
    const { headers, rows } = csv.parseCsv(text);
    assert.deepEqual(headers.slice(0, 4), ['Name', 'Category', 'Tags', 'Summary']);
    assert.deepEqual(headers.slice(4, 4 + csv.WORLD_COLUMNS.length), csv.WORLD_COLUMNS);
    assert.equal(headers[headers.length - 1], 'Notes');
    assert.equal(rows.length, 3, 'one file can hold places, items and lore together');
    assert.deepEqual([rows[0].Category, rows[0].Role, rows[0].Location], ['places', 'setting', 'Basement']);
    assert.equal(rows[1].Role, 'item', 'a world entry with no Role exports the role of its category');
    assert.equal(rows[2].Role, 'key_event');
});

test('a worldbuilding export re-imports to the same entries', () => {
    const entries = [
        { title: 'The vault', category: 'places', tags: ['Basement'], summary: 'A steel door',
            body: 'Where the second key turns.',
            fields: { Role: 'setting', Location: 'Basement', 'Sensory Description': 'Damp concrete' } },
        { title: 'Clara\'s Key', category: 'items', fields: { Role: 'item', 'Who owns this item': 'Clara Vance' } },
        { title: 'The Blast', category: 'lore',
            fields: { Role: 'key_event', 'When it happened': 'Thursday 12 November' } }
    ];
    const { sheet, entries: back } = csv.csvToEntries(csv.entriesToCsv(entries), { categories: CATEGORIES });
    assert.equal(sheet, 'world');
    assert.deepEqual(back.map(entry => [entry.category, entry.title]),
        [['places', 'The vault'], ['items', 'Clara\'s Key'], ['lore', 'The Blast']]);
    assert.deepEqual(back[0].fields, entries[0].fields);
    assert.deepEqual(back[0].tags, ['Basement']);
    assert.equal(back[0].summary, 'A steel door');
    assert.equal(back[0].body, 'Where the second key turns.');
});

test('the editor shows the columns a worldbuilding role fills in', () => {
    assert.deepEqual(csv.editableFieldNames({ category: 'places', fields: { Role: 'setting' } }),
        ['Role', 'Other Names', 'Sensory Description', 'Location']);
    assert.deepEqual(csv.editableFieldNames({ category: 'items', fields: { Role: 'technology' } }),
        ['Role', 'Description', 'History of Technology', 'Effect on Society']);
    assert.deepEqual(csv.editableFieldNames({ category: 'lore', fields: { Role: 'organization' } }),
        ['Role', 'Other Names', 'Goals', 'History', 'Headquarters']);
    assert.equal(csv.editableFieldNames({ category: 'items', fields: {} }).length, csv.WORLD_COLUMNS.length,
        'a world entry with no Role shows the whole sheet');
    assert.deepEqual(csv.editableFieldNames({ category: 'synopsis', fields: {} }), [],
        'a category with no sheet has no columns');
});

test('a field the entry holds is offered in the editor even when its role does not use it', () => {
    assert.deepEqual(
        csv.editableFieldNames({ category: 'lore', fields: { Role: 'lore', Location: 'Folkestone', Climate: 'Cold' } }),
        ['Role', 'Description', 'Climate', 'Location'],
        'a stored world column outside the role, and an extra column, both follow the role columns'
    );
    assert.deepEqual(
        csv.editableFieldNames({ category: 'characters', fields: { 'Blood Type': 'A-', Notes: 'not a column' } }),
        [...csv.CHARACTER_COLUMNS, 'Blood Type'],
        'a core column name in fields is not offered twice'
    );
});

test('a new entry starts with the role its category uses', () => {
    assert.deepEqual(csv.defaultFieldsFor('places'), { Role: 'setting' });
    assert.deepEqual(csv.defaultFieldsFor('items'), { Role: 'item' });
    assert.deepEqual(csv.defaultFieldsFor('lore'), { Role: 'lore' });
    assert.deepEqual(csv.defaultFieldsFor('characters'), {}, 'the character sheet has no Role to set');
    assert.deepEqual(csv.defaultFieldsFor('notes'), {}, 'the old name still has no sheet');
});

test('roles, categories and sheets line up', () => {
    assert.equal(csv.categoryForRole('technology'), 'items');
    assert.equal(csv.categoryForRole('setting'), 'places');
    assert.equal(csv.categoryForRole('key_event'), 'lore');
    assert.equal(csv.categoryForRole('Protagonist'), null);
    assert.equal(csv.sheetForCategory('characters'), 'characters');
    assert.equal(csv.sheetForCategory('places'), 'world');
    assert.equal(csv.sheetForCategory('synopsis'), null);
    assert.equal(csv.sheetForCategory('notes'), null, 'a sheet written before the rename still has no sheet');
    assert.equal(csv.sheetForEntries([{ category: 'characters' }]), 'characters');
    assert.equal(csv.sheetForEntries([{ category: 'lore' }]), 'world');
    assert.equal(csv.sheetForEntries([]), 'characters');
});

test('rows with no name are skipped, and empty cells are not fields', () => {
    const { entries } = csv.csvToEntries('Name,Personality\n,Guarded\nClara Vance,\n', { categories: CATEGORIES });
    assert.equal(entries.length, 1);
    assert.equal(entries[0].title, 'Clara Vance');
    assert.deepEqual(entries[0].fields, {});
});
