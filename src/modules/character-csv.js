// Character sheet CSV. This is the interchange format for character entries: one
// row per character, one column per sheet field. Columns map onto an entry as
//   Name     -> title
//   Category -> category (normalised against the app's category list)
//   Tags     -> tags[]
//   Summary  -> summary
//   Notes    -> body (the entry's free-text body)
//   anything else -> entry.fields[<column name>], one text field per column
// Unknown columns are kept as fields, so a sheet with extra columns round trips
// and the extra fields are editable in the compendium editor.
(function () {
    // The character sheet columns, in the order the app writes them out.
    const CHARACTER_COLUMNS = [
        'Role', 'Pronouns', 'Groups', 'Other Names', 'Personality', 'Motivations',
        'Internal Conflict', 'Strengths', 'Weaknesses', 'Character Arc',
        'Physical Description', 'Dialogue Style', 'Methods', 'Power & Resources',
        'Relationship to Protagonist', 'Skills or Resources', 'Role in Story',
        'Description', 'Function in Story', 'Notable Detail'
    ];

    // Columns that carry an entry's own properties rather than a sheet field.
    const CORE_COLUMNS = ['Name', 'Category', 'Tags', 'Summary'];
    const TEXT_COLUMN = 'Notes';
    const DEFAULT_CATEGORY = 'characters';

    const STANDARD_COLUMNS = [...CORE_COLUMNS, ...CHARACTER_COLUMNS, TEXT_COLUMN];
    const CORE_COLUMN_SET = new Set([...CORE_COLUMNS, TEXT_COLUMN]);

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

    // Field names an entry carries that are not part of the standard column set.
    function extraFieldNames(entry) {
        return Object.keys((entry && entry.fields) || {})
            .filter(name => !STANDARD_COLUMNS.includes(name))
            .sort((a, b) => a.localeCompare(b));
    }

    /**
     * The columns an entry can write: the standard set, plus any extra field
     * names the entry carries, so custom columns survive.
     * @param {Object} entry
     * @returns {string[]}
     */
    function fieldColumnsFor(entry) {
        return [...CHARACTER_COLUMNS, ...extraFieldNames(entry)];
    }

    /**
     * Field names to render in the editor for an entry: the character sheet
     * columns for characters, plus whatever extra columns the entry has.
     * @param {Object} entry
     * @returns {string[]}
     */
    function editableFieldNames(entry) {
        const standard = (entry && entry.category) === DEFAULT_CATEGORY ? CHARACTER_COLUMNS : [];
        return [...standard, ...extraFieldNames(entry)];
    }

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
        return row;
    }

    /**
     * CSV text for a list of entries. The header is the standard column set plus
     * any extra columns found in the entries, so an export is stable to re-import.
     * @param {Object[]} entries
     * @returns {string}
     */
    function entriesToCsv(entries) {
        const list = entries || [];
        const extra = [];
        for (const entry of list) {
            for (const name of Object.keys((entry && entry.fields) || {})) {
                if (!STANDARD_COLUMNS.includes(name) && !extra.includes(name)) extra.push(name);
            }
        }
        extra.sort((a, b) => a.localeCompare(b));
        const columns = [...CORE_COLUMNS, ...CHARACTER_COLUMNS, ...extra, TEXT_COLUMN];
        return toCsv(list.map(entryToRow), columns);
    }

    /**
     * Entries described by CSV text. Rows without a Name are skipped.
     * @param {string} text
     * @param {{ categories?: string[], defaultCategory?: string }} [options]
     * @returns {Array<{title: string, category: string, tags: string[], summary: string, body: string, fields: Object}>}
     */
    function csvToEntries(text, options = {}) {
        const { headers, rows } = parseCsv(text);
        const categories = options.categories || [];
        const entries = [];
        for (const row of rows) {
            const title = String(row.Name || '').trim();
            if (!title) continue;
            const fields = {};
            for (const header of headers) {
                if (!header || CORE_COLUMN_SET.has(header)) continue;
                const value = String(row[header] || '').trim();
                if (value) fields[header] = value;
            }
            entries.push({
                title,
                category: normalizeCategory(row.Category, categories, options.defaultCategory || DEFAULT_CATEGORY),
                tags: splitTags(row.Tags),
                summary: String(row.Summary || '').trim(),
                body: String(row[TEXT_COLUMN] || '').trim(),
                fields
            });
        }
        return entries;
    }

    const CharacterCsv = {
        CHARACTER_COLUMNS,
        CORE_COLUMNS,
        TEXT_COLUMN,
        STANDARD_COLUMNS,
        DEFAULT_CATEGORY,
        parseCsv,
        toCsv,
        splitTags,
        normalizeCategory,
        fieldColumnsFor,
        editableFieldNames,
        entryToRow,
        entriesToCsv,
        csvToEntries
    };

    window.CharacterCsv = CharacterCsv;

    window.__test = window.__test || {};
    window.__test.CharacterCsv = CharacterCsv;
})();
