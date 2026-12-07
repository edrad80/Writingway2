// A `.env` file for local runs. The server and the API handlers read plain
// environment variables, so the two entry points that need a database load the
// file themselves: `npm run dev` and `npm run db:migrate`. The hosted deployment
// is given its variables by Vercel, and the browser tests spawn `dev-server.js`
// directly, so they keep using the embedded database whatever a local `.env`
// says -- a test run never writes to the real one.
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');

// Read a `.env` the way one is written by hand: one KEY=value a line, `#` for a
// comment, quotes around a value kept off it, and a leading `export` allowed.
function parseEnv(text) {
    const values = {};
    for (const line of String(text).split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const at = trimmed.indexOf('=');
        if (at === -1) continue;
        const key = trimmed.slice(0, at).trim().replace(/^export\s+/, '');
        if (!key) continue;
        let value = trimmed.slice(at + 1).trim();
        const quote = value[0];
        if (value.length > 1 && (quote === '"' || quote === "'") && value.endsWith(quote)) {
            value = value.slice(1, -1);
        }
        values[key] = value;
    }
    return values;
}

/**
 * Load `.env` files into the environment, in order, first value winning, and
 * never overwriting a variable that is already set, so an exported one beats the
 * file. A file that is not there is simply skipped.
 * @param {string[]} [files] - Files to read, `.env.local` then `.env` by default,
 *  relative to the repository root unless the path is absolute
 * @returns {string[]} - The files that were read
 */
function loadEnv(files = ['.env.local', '.env']) {
    const loaded = [];
    for (const file of files) {
        let text;
        try {
            text = fs.readFileSync(path.isAbsolute(file) ? file : path.join(ROOT, file), 'utf8');
        } catch (error) {
            continue;
        }
        for (const [key, value] of Object.entries(parseEnv(text))) {
            if (process.env[key] === undefined) process.env[key] = value;
        }
        loaded.push(file);
    }
    return loaded;
}

module.exports = { loadEnv, parseEnv };
