// Shared RFC 4180 CSV reading and writing, used by the compendium sheets and by
// the chapter outline sheet, so the quoting rules live in one place.
//   quoted fields, doubled quotes, embedded commas and newlines, CRLF line ends, BOM
(function () {
    function escapeField(value) {
        const text = value === undefined || value === null ? '' : String(value);
        return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
    }

    /**
     * Parse CSV text into headers and row objects.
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

    const CsvFormat = { escapeField, parseCsv, toCsv };

    window.CsvFormat = CsvFormat;

    // Expose test helpers
    window.__test = window.__test || {};
    window.__test.CsvFormat = CsvFormat;
})();
