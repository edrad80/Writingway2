// Compendium CSV: the interchange format for compendium entries. One row per
// entry, one column per sheet field, so a spreadsheet and the app stay in step.
//   Name     -> title
//   Category -> category (normalised against the app's category list)
//   Tags     -> tags[]
//   Summary  -> summary
//   Notes    -> body (the entry's free-text body)
//   anything else -> entry.fields[<column name>], one text field per column
// Unknown columns are kept as fields, so a sheet with extra columns round trips
// and the extra fields are editable in the compendium editor.
//
// Two sheets are defined. The character sheet is one row per character. The
// worldbuilding sheet keeps places, items and lore in one table whose Role
// column says which is which (setting, item, technology, organization,
// key_event, lore). A file with no Category column is classified from its
// header, and its worldbuilding rows are filed by their Role.
(function () {
    // Character sheet columns, in the order the app writes them out.
    const CHARACTER_COLUMNS = [
        'Role', 'Pronouns', 'Groups', 'Other Names', 'Personality', 'Motivations',
        'Internal Conflict', 'Strengths', 'Weaknesses', 'Character Arc',
        'Physical Description', 'Dialogue Style', 'Methods', 'Power & Resources',
        'Relationship to Protagonist', 'Skills or Resources', 'Role in Story',
        'Description', 'Function in Story', 'Notable Detail'
    ];

    // Worldbuilding sheet columns, also in the app's order.
    const WORLD_COLUMNS = [
        'Role', 'Other Names', 'Goals', 'History', 'Headquarters', 'Physical Description',
        'Who owns this item', 'When it happened', 'What happened', 'Implications',
        'Sensory Description', 'Location', 'Description', 'History of Technology',
        'Effect on Society'
    ];

    // The columns a worldbuilding role fills in. A setting has a place, a
    // technology has an effect on society, and so on.
    const ROLE_COLUMNS = {
        setting: ['Other Names', 'Sensory Description', 'Location'],
        item: ['Other Names', 'Physical Description', 'Who owns this item'],
        organization: ['Other Names', 'Goals', 'History', 'Headquarters'],
        technology: ['Description', 'History of Technology', 'Effect on Society'],
        key_event: ['When it happened', 'What happened', 'Implications'],
        lore: ['Description']
    };

    // The role a new entry of an app category starts with.
    const CATEGORY_ROLE = { places: 'setting', items: 'item', lore: 'lore' };

    // The app category a worldbuilding Role belongs in.
    const ROLE_CATEGORY = {
        setting: 'places', site: 'places', location: 'places', place: 'places',
        item: 'items', technology: 'items', tech: 'items', artifact: 'items',
        artefact: 'items', object: 'items', prop: 'items',
        organization: 'lore', organisation: 'lore', org: 'lore', faction: 'lore',
        group: 'lore', key_event: 'lore', event: 'lore', timeline: 'lore',
        lore: 'lore', history: 'lore'
    };

    // The categories the worldbuilding sheet covers.
    const WORLD_CATEGORIES = ['places', 'items', 'lore'];

    // With no usable Role, the first filled column here decides the category.
    const ROLE_HINTS = [
        ['When it happened', 'lore'], ['What happened', 'lore'], ['Implications', 'lore'],
        ['Who owns this item', 'items'], ['History of Technology', 'items'],
        ['Effect on Society', 'items'], ['Sensory Description', 'places'], ['Location', 'places'],
        ['Goals', 'lore'], ['Headquarters', 'lore'], ['Physical Description', 'items']
    ];

    // Columns that carry an entry's own properties rather than a sheet field.
    const CORE_COLUMNS = ['Name', 'Category', 'Tags', 'Summary'];
    const TEXT_COLUMN = 'Notes';
    const DEFAULT_CATEGORY = 'characters';
    const SHEETS = { characters: CHARACTER_COLUMNS, world: WORLD_COLUMNS };
    const CORE_COLUMN_SET = new Set([...CORE_COLUMNS, TEXT_COLUMN]);

    // Header columns only one of the two sheets uses, for telling them apart.
    const CHARACTER_MARKERS = ['Pronouns', 'Personality', 'Motivations', 'Internal Conflict',
        'Strengths', 'Weaknesses', 'Character Arc', 'Dialogue Style', 'Methods', 'Power & Resources',
        'Relationship to Protagonist', 'Skills or Resources', 'Function in Story', 'Notable Detail'];
    const WORLD_MARKERS = ['Goals', 'Headquarters', 'Who owns this item', 'When it happened',
        'What happened', 'Implications', 'Sensory Description', 'Location', 'History of Technology',
        'Effect on Society'];

    function escapeField(value) {
        const text = value === undefined || value === null ? '' : String(value);
        return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
    }

    /**
     * Parse CSV text into headers and row objects (RFC 4180: quoted fields,
     * doubled quotes, embedded commas and newlines, CRLF line ends, BOM).
     * @param {string} text
     * @returns {{ headers: string[], rows: Object[] }}
     */
    function parseCsv(text) {
        const records = [];
        let row = [];
        let field = '';
        let quoted = false;
        const source = String(text === undefined || text === null ? '' : text).replace(/^\uFEFF/, '');

        for (let i = 0; i < source.length; i++) {
            const char = source[i];
            if (quoted) {
                if (char !== '"') {
                    field += char;
                } else if (source[i + 1] === '"') {
                    field += '"';
                    i++;
                } else {
                    quoted = false;
                }
                continue;
            }
            if (char === '"') quoted = true;
            else if (char === ',') { row.push(field); field = ''; }
            else if (char === '\n') { row.push(field); records.push(row); row = []; field = ''; }
            else if (char !== '\r') field += char;
        }
        if (field.length > 0 || row.length > 0) { row.push(field); records.push(row); }

        // A trailing newline leaves an empty record behind; drop blank lines.
        const filled = records.filter(record => record.some(value => String(value).trim() !== ''));
        const headers = (filled.shift() || []).map(header => header.trim());
        return {
            headers,
            rows: filled.map(record => {
                const rowObject = {};
                headers.forEach((header, index) => {
                    rowObject[header] = record[index] === undefined ? '' : record[index];
                });
                return rowObject;
            })
        };
    }

    /**
     * Serialise row objects as CSV text.
     * @param {Object[]} rows
     * @param {string[]} columns
     * @returns {string}
     */
    function toCsv(rows, columns) {
        const lines = [columns.map(escapeField).join(',')];
        for (const row of rows) {
            lines.push(columns.map(column => escapeField(row[column])).join(','));
        }
        return lines.join('\r\n') + '\r\n';
    }

    function splitTags(value) {
        return String(value || '')
            .split(/[;|]/)
            .map(tag => tag.trim())
            .filter(Boolean)
            .slice(0, 10);
    }

    // Sheet wording for a category is often the singular or a different case.
    function normalizeCategory(value, categories = [], fallback = DEFAULT_CATEGORY) {
        const wanted = String(value || '').trim().toLowerCase();
        const known = (categories || []).map(category => String(category));
        if (!wanted) return known.includes(fallback) ? fallback : (known[0] || fallback);
        const exact = known.find(category => category.toLowerCase() === wanted);
        if (exact) return exact;
        const singular = known.find(category => category.toLowerCase() === wanted.replace(/s$/, ''));
        if (singular) return singular;
        const plural = known.find(category => category.toLowerCase() === wanted + 's');
        return plural || known[0] || fallback;
    }

    const valuesOf = entry => (entry && entry.fields) || {};
    const filledNames = entry => Object.keys(valuesOf(entry))
        .filter(name => String(valuesOf(entry)[name] || '').trim());

    function roleKey(entry) {
        return String(valuesOf(entry).Role || '').trim().toLowerCase();
    }

    /**
     * The app category a worldbuilding Role belongs in.
     * @param {string} role
     * @returns {string|null}
     */
    function categoryForRole(role) {
        return ROLE_CATEGORY[String(role || '').trim().toLowerCase()] || null;
    }

    /**
     * The role a new entry of this category starts with, or '' when the category
     * has no sheet.
     * @param {string} category
     * @returns {string}
     */
    function defaultRoleFor(category) {
        return CATEGORY_ROLE[category] || '';
    }

    /**
     * The fields a new entry of this category starts with, so a place opens as a
     * setting rather than as the whole sheet.
     * @param {string} category
     * @returns {Object}
     */
    function defaultFieldsFor(category) {
        const role = defaultRoleFor(category);
        return role ? { Role: role } : {};
    }

    /**
     * Which sheet a category's columns come from, or null when it has none.
     * @param {string} category
     * @returns {'characters'|'world'|null}
     */
    function sheetForCategory(category) {
        if (category === DEFAULT_CATEGORY) return 'characters';
        return WORLD_CATEGORIES.includes(category) ? 'world' : null;
    }

    /**
     * Which sheet a list of entries belongs to: the worldbuilding sheet as soon
     * as one of its categories is present.
     * @param {Object[]} entries
     * @returns {'characters'|'world'}
     */
    function sheetForEntries(entries) {
        const list = entries || [];
        return list.some(entry => WORLD_CATEGORIES.includes((entry || {}).category)) ? 'world' : 'characters';
    }

    /**
     * The columns of a sheet.
     * @param {'characters'|'world'} sheet
     * @returns {string[]}
     */
    function columnsFor(sheet) {
        return SHEETS[sheet] || CHARACTER_COLUMNS;
    }

    /**
     * The columns an entry of this category fills in: the whole character sheet,
     * or for worldbuilding entries the columns its Role uses.
     * @param {Object} entry
     * @returns {string[]}
     */
    function fillColumns(entry) {
        const sheet = sheetForCategory((entry || {}).category);
        if (sheet === 'characters') return CHARACTER_COLUMNS;
        if (sheet !== 'world') return [];
        const columns = ROLE_COLUMNS[roleKey(entry)];
        return ['Role', ...(columns || WORLD_COLUMNS.filter(name => name !== 'Role'))];
    }

    /**
     * Field names to render in the editor for an entry: the columns its category
     * fills in, plus any other field it holds, so nothing stored is hidden.
     * @param {Object} entry
     * @returns {string[]}
     */
    function editableFieldNames(entry) {
        const base = fillColumns(entry);
        const held = filledNames(entry)
            .filter(name => !CORE_COLUMN_SET.has(name) && !base.includes(name))
            .sort((a, b) => a.localeCompare(b));
        return [...base, ...held];
    }

    /**
     * One sheet row for an entry. A worldbuilding row always carries a Role, so
     * the sheet says what the row is even before the app has one stored.
     * @param {Object} entry
     * @returns {Object}
     */
    function entryToRow(entry) {
        const row = {
            Name: entry.title || '',
            Category: entry.category || '',
            Tags: (entry.tags || []).join('; '),
            Summary: entry.summary || '',
            [TEXT_COLUMN]: entry.body || ''
        };
        for (const [name, value] of Object.entries(entry.fields || {})) {
            if (CORE_COLUMN_SET.has(name)) continue;
            row[name] = value || '';
        }
        if (!WORLD_CATEGORIES.includes(entry.category)) return row;
        if (!String(row.Role || '').trim()) row.Role = defaultRoleFor(entry.category);
        return row;
    }

    /**
     * CSV text for a list of entries. The header is the standard column set of
     * their sheet plus any extra columns found in the entries, so an export is
     * stable to re-import.
     * @param {Object[]} entries
     * @returns {string}
     */
    function entriesToCsv(entries) {
        const list = entries || [];
        const sheet = sheetForEntries(list);
        const known = new Set([...CORE_COLUMNS, TEXT_COLUMN, ...columnsFor(sheet)]);
        const extra = [];
        for (const entry of list) {
            for (const name of Object.keys((entry && entry.fields) || {})) {
                if (!known.has(name) && !extra.includes(name)) extra.push(name);
            }
        }
        extra.sort((a, b) => a.localeCompare(b));
        const columns = [...CORE_COLUMNS, ...columnsFor(sheet), ...extra, TEXT_COLUMN];
        return toCsv(list.map(entryToRow), columns);
    }

    // Which sheet a header belongs to, by counting the columns only that sheet uses.
    function classify(headers) {
        const present = new Set((headers || []).map(header => String(header)));
        const score = markers => markers.filter(marker => present.has(marker)).length;
        return score(WORLD_MARKERS) > score(CHARACTER_MARKERS) ? 'world' : 'characters';
    }

    // The category a worldbuilding row belongs in when its Role is missing or unknown.
    function categoryFromColumns(row) {
        for (const [column, category] of ROLE_HINTS) {
            if (String(row[column] || '').trim()) return category;
        }
        return 'lore';
    }

    /**
     * Entries described by CSV text. Rows without a Name are skipped.
     * @param {string} text
     * @param {{ categories?: string[], defaultCategory?: string }} [options]
     * @returns {{ sheet: string, entries: Object[], disagreements: number }}
     */
    function csvToEntries(text, options = {}) {
        const { headers, rows } = parseCsv(text);
        const categories = options.categories || [];
        const fallback = options.defaultCategory || DEFAULT_CATEGORY;
        const sheet = classify(headers);
        const known = category => (categories || []).includes(category);
        const entries = [];
        let disagreements = 0;

        for (const row of rows) {
            const title = String(row.Name || '').trim();
            if (!title) continue;
            // A worldbuilding row is filed by its Role, which is the column that
            // says what the row is. The Category column (written by the app's own
            // export) wins where both are present, so a move made in the app is
            // not undone by re-importing a sheet that still has the old Role.
            const fromRole = sheet === 'world' ? categoryForRole(row.Role) : null;
            const explicit = String(row.Category || '').trim();
            let category;
            if (explicit) {
                category = normalizeCategory(explicit, categories, fallback);
                if (fromRole && known(fromRole) && fromRole !== category) disagreements++;
            } else if (fromRole && known(fromRole)) {
                category = fromRole;
            } else if (sheet === 'world') {
                category = normalizeCategory(categoryFromColumns(row), categories, fallback);
            } else {
                category = normalizeCategory('', categories, fallback);
            }

            const fields = {};
            for (const header of headers) {
                if (!header || CORE_COLUMN_SET.has(header)) continue;
                const value = String(row[header] || '').trim();
                if (value) fields[header] = value;
            }
            entries.push({
                title,
                category,
                tags: splitTags(row.Tags),
                summary: String(row.Summary || '').trim(),
                body: String(row[TEXT_COLUMN] || '').trim(),
                fields
            });
        }
        return { sheet, entries, disagreements };
    }

    const CompendiumCsv = {
        CHARACTER_COLUMNS,
        WORLD_COLUMNS,
        ROLE_COLUMNS,
        WORLD_CATEGORIES,
        CORE_COLUMNS,
        TEXT_COLUMN,
        DEFAULT_CATEGORY,
        parseCsv,
        toCsv,
        splitTags,
        normalizeCategory,
        categoryForRole,
        defaultRoleFor,
        defaultFieldsFor,
        sheetForCategory,
        sheetForEntries,
        columnsFor,
        editableFieldNames,
        entryToRow,
        entriesToCsv,
        csvToEntries
    };

    window.CompendiumCsv = CompendiumCsv;

    window.__test = window.__test || {};
    window.__test.CompendiumCsv = CompendiumCsv;
})();
