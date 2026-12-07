// The .env loader: the file format it reads, the order of the files, and the rule
// that a variable already exported in the shell beats the file.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { loadEnv, parseEnv } = require('../scripts/load-env');

// Write the files somewhere temporary, so a test never touches the repository.
function scratch(files) {
    const dir = mkdtempSync(join(tmpdir(), 'ww-env-'));
    const written = {};
    for (const [name, text] of Object.entries(files)) {
        written[name] = join(dir, name);
        writeFileSync(written[name], text, 'utf8');
    }
    return { dir, written };
}

// Put the environment back as it was, whatever a test set.
function restore(keys) {
    for (const [key, value] of keys) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
    }
}

function held(...keys) {
    return keys.map(key => [key, process.env[key]]);
}

test('a .env line is a key and a value, with comments, quotes and export read off', () => {
    assert.deepEqual(parseEnv([
        '# the hosted configuration',
        '',
        '   ',
        'DATABASE_URL=postgresql://user:pass@host/db?sslmode=require',
        'APP_PASSWORD="a quoted password"',
        "SESSION_SECRET='single quoted'",
        'export HOSTED=1',
        'EMPTY=',
        'NOT_A_SETTING',
        'PASSWORD=#5 is part of the value, as written'
    ].join('\n')), {
        DATABASE_URL: 'postgresql://user:pass@host/db?sslmode=require',
        APP_PASSWORD: 'a quoted password',
        SESSION_SECRET: 'single quoted',
        HOSTED: '1',
        EMPTY: '',
        PASSWORD: '#5 is part of the value, as written'
    }, 'the value is what was written, quotes off, and a # inside it kept');
});

test('the files are read in order, and the shell keeps what it already has', () => {
    const keys = held('DATABASE_URL', 'APP_PASSWORD', 'SESSION_SECRET');
    const { dir, written } = scratch({
        '.env': 'DATABASE_URL=from.env\nAPP_PASSWORD=from.env\nSESSION_SECRET=from.env\n',
        '.env.local': 'DATABASE_URL=from.env.local\n'
    });
    process.env.APP_PASSWORD = 'from the shell';
    try {
        // The order the app reads them in: .env.local first, so it wins.
        assert.deepEqual(loadEnv([written['.env.local'], written['.env']]),
            [written['.env.local'], written['.env']], 'both files were read');
        assert.equal(process.env.DATABASE_URL, 'from.env.local', 'the first file wins');
        assert.equal(process.env.APP_PASSWORD, 'from the shell', 'and the shell wins over both');
        assert.equal(process.env.SESSION_SECRET, 'from.env', 'a key only the second file has is still read');
    } finally {
        restore(keys);
        rmSync(dir, { recursive: true, force: true });
    }
});

test('a file that is not there is skipped, and nothing else is touched', () => {
    const keys = held('DATABASE_URL', 'APP_PASSWORD');
    const dir = mkdtempSync(join(tmpdir(), 'ww-env-'));
    try {
        delete process.env.DATABASE_URL;
        delete process.env.APP_PASSWORD;
        assert.deepEqual(loadEnv([join(dir, '.env'), join(dir, '.env.local')]), [],
            'no file to read, and no complaint about it');
        assert.equal(process.env.DATABASE_URL, undefined, 'nothing was set');
        assert.equal(process.env.APP_PASSWORD, undefined);
    } finally {
        restore(keys);
        rmSync(dir, { recursive: true, force: true });
    }
});

test('an empty value is read as empty, so a key left blank reads as unset', () => {
    const keys = held('SESSION_SECRET');
    const { dir, written } = scratch({ '.env': 'SESSION_SECRET=\n' });
    delete process.env.SESSION_SECRET;
    try {
        loadEnv([written['.env']]);
        assert.equal(process.env.SESSION_SECRET, '', 'the key is there, with nothing in it');
        assert.equal(Boolean(process.env.SESSION_SECRET), false, 'which every reader treats as unset');
    } finally {
        restore(keys);
        rmSync(dir, { recursive: true, force: true });
    }
});
