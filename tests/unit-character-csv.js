// Character sheet CSV: parsing, serialising, and the entry mapping in both
// directions, including the quoting rules and the columns the sheet really uses.
const assert = require('node:assert/strict');
const { test } = require('node:test');

// The module is a browser IIFE that hangs itself off `window`, so give it one.
function load() {
    global.window = {};
    require('../src/modules/character-csv.js');
    const CharacterCsv = global.window.CharacterCsv;
    delete global.window;
    return CharacterCsv;
}

const csv = load();
const CATEGORIES = ['characters', 'places', 'items', 'lore', 'notes'];

// The header of the Meridian_Clearing_Characters sheet, which is the shape the
// importer has to accept.
const SHEET_HEADER = 'Name,Role,Pronouns,Groups,Other Names,Personality,Motivations,Internal Conflict,' +
    'Strengths,Weaknesses,Character Arc,Physical Description,Dialogue Style,Methods,Power & Resources,' +
    'Relationship to Protagonist,Skills or Resources,Role in Story,Description,Function in Story,Notable Detail';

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

test('the exported header is the standard sheet columns, extras, then Notes', () => {
    const text = csv.entriesToCsv([{
        title: 'Clara Vance', category: 'characters', fields: { Personality: 'Guarded', 'Blood Type': 'A-' }
    }]);
    const { headers } = csv.parseCsv(text);
    assert.deepEqual(headers.slice(0, 4), ['Name', 'Category', 'Tags', 'Summary']);
    assert.deepEqual(headers.slice(4, 24), csv.CHARACTER_COLUMNS);
    assert.deepEqual(headers.slice(24), ['Blood Type', 'Notes']);
    assert.equal(csv.STANDARD_COLUMNS.length, 25);
});

test('an export re-imports to the same entries, columns and all', () => {
    const entries = [{
        title: 'Clara Vance', category: 'characters', tags: ['Protagonist'],
        summary: 'Clears the debt', body: 'Body text,\nwith a newline and a "quote".',
        fields: { Personality: 'Guarded, precise', Pronouns: 'she/her', 'Blood Type': 'A-' }
    }];
    const [back] = csv.csvToEntries(csv.entriesToCsv(entries), { categories: CATEGORIES });
    assert.equal(back.title, 'Clara Vance');
    assert.equal(back.category, 'characters');
    assert.deepEqual(back.tags, ['Protagonist']);
    assert.equal(back.summary, 'Clears the debt');
    assert.equal(back.body, 'Body text,\nwith a newline and a "quote".');
    assert.equal(back.fields['Personality'], 'Guarded, precise');
    assert.equal(back.fields['Pronouns'], 'she/her');
    assert.equal(back.fields['Blood Type'], 'A-');
});

test('the app\'s own sheet imports as characters with every column kept', () => {
    const text = [
        SHEET_HEADER,
        'Clara Vance,Protagonist,she/her,"The Vances","Clara, Clem",Guarded but loyal,Clear the family debt,' +
        'Loyalty vs. the truth,Resolve,Impatience,From debt collector to owner,Tall with ink-stained hands,' +
        'Clipped and dry,"Collects what she is owed",The clearing house,Employer turned partner,Ledgers and old debts,' +
        'The one who clears it,She runs Meridian Clearing,"Opens the story",Keeps a brass key'
    ].join('\r\n');
    const [entry] = csv.csvToEntries(text, { categories: CATEGORIES });
    assert.equal(entry.title, 'Clara Vance');
    assert.equal(entry.category, 'characters', 'a sheet with no Category column imports as characters');
    assert.equal(entry.summary, '', 'a sheet with no Summary column leaves it empty');
    assert.equal(entry.body, '', 'a sheet with no Notes column leaves the body empty');
    assert.equal(Object.keys(entry.fields).length, 20);
    assert.equal(entry.fields['Other Names'], 'Clara, Clem');
    assert.equal(entry.fields['Function in Story'], 'Opens the story');
    assert.equal(entry.fields['Notable Detail'], 'Keeps a brass key');
});

test('rows with no name are skipped, and no fields means no columns', () => {
    const entries = csv.csvToEntries('Name,Personality\n,Guarded\nClara Vance,\n', { categories: CATEGORIES });
    assert.equal(entries.length, 1);
    assert.equal(entries[0].title, 'Clara Vance');
    assert.deepEqual(entries[0].fields, {}, 'empty sheet cells are not stored as fields');
});

test('the field names offered in the editor are the sheet columns plus extras', () => {
    assert.deepEqual(csv.editableFieldNames({ category: 'characters', fields: {} }), csv.CHARACTER_COLUMNS);
    assert.deepEqual(
        csv.editableFieldNames({ category: 'characters', fields: { 'Blood Type': 'A-', Notes: 'x' } }),
        [...csv.CHARACTER_COLUMNS, 'Blood Type'],
        'a core column name in fields is not offered twice, and extras follow'
    );
    assert.deepEqual(csv.editableFieldNames({ category: 'places', fields: {} }), [],
        'other categories have no sheet columns yet');
    assert.deepEqual(csv.editableFieldNames({ category: 'places', fields: { Climate: 'Cold' } }), ['Climate']);
});
