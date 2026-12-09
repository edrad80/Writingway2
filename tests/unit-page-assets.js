// Guards how main.html loads its scripts. These are the page-weight decisions
// from the architecture review: JSZip stays off the critical path, and the
// browser-test helpers and desktop updater are not part of the hosted page.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'main.html'), 'utf8');
// Only tags that sit on their own line count, so the ones written from inside
// the inline guard script are not mistaken for page scripts.
const deferred = [...html.matchAll(/^[ \t]*<script defer src="([^"]+)"/gm)].map(m => m[1]);

test('the page does not load JSZip, the test helpers or the updater up front', () => {
    for (const src of ['src/vendor/jszip.min.js', 'src/test-helpers.js', 'src/update-checker.js']) {
        assert.ok(!deferred.includes(src), `${src} should not be a page script`);
    }
});

test('the test helpers and the updater are still loaded, on a loopback host only', () => {
    assert.ok(html.includes('src/test-helpers.js') && html.includes('src/update-checker.js'),
        'both should still be loaded, conditionally');

    const guard = html.match(/if \(!(\/\^[\s\S]*?\/)\.test\(location\.hostname\)\) return;/);
    assert.ok(guard, 'the page should gate them on the hostname');

    // The guard the page uses accepts the launcher's host and rejects the hosted one.
    const accepts = new RegExp(guard[1].slice(1, -1));
    assert.equal(accepts.test('localhost'), true);
    assert.equal(accepts.test('127.0.0.1'), true);
    assert.equal(accepts.test('writingway-new.vercel.app'), false);
});

test('JSZip is still reachable on demand for ZIP and EPUB export', () => {
    const manager = fs.readFileSync(path.join(root, 'src', 'modules', 'project-manager.js'), 'utf8');
    assert.ok(manager.includes("script.src = 'src/vendor/jszip.min.js'"),
        'project-manager should fetch JSZip when it is first needed');
    assert.ok(fs.existsSync(path.join(root, 'src', 'vendor', 'jszip.min.js')));
});

// The body of an inline `<template id="tpl-…">`, whitespace and all. A plain
// non-greedy match would stop at the first inner `</template>`, and an Alpine
// expression can hold a `>` — `x-if="a > b"` — so the tag scanner is quote aware.
function inlineTemplate(source, id) {
    const open = new RegExp(`<template\\s+id="${id}"[^>]*>`, 'i').exec(source);
    assert.ok(open, `main.html should hold the inline template ${id}`);
    const start = open.index + open[0].length;
    let depth = 1;
    for (let i = start; i < source.length;) {
        const lt = source.indexOf('<', i);
        if (lt < 0) break;
        if (source.startsWith('</', lt)) {
            const close = /^<\/\s*template\s*>/i.exec(source.slice(lt));
            if (close) {
                depth--;
                if (depth === 0) return source.slice(start, lt);
                i = lt + close[0].length;
                continue;
            }
            i = lt + 1;
            continue;
        }
        if (!/^<template[\s/>]/i.test(source.slice(lt))) { i = lt + 1; continue; }
        let j = lt + 1, quote = null;
        while (j < source.length) {
            const character = source[j];
            if (quote) { if (character === quote) quote = null; }
            else if (character === '"' || character === "'") quote = character;
            else if (character === '>') break;
            j++;
        }
        depth++;
        i = j + 1;
    }
    throw new Error(`the inline template ${id} is never closed`);
}

test('the workshop chat template file is the page\'s inline copy of it', () => {
    // The page prefers the inline copy, and the file is what the loader fetches
    // when there is none — when the page is opened through a host that strips it,
    // say. They are the same markup, so a stage that changes one has to change the
    // other: the file was three stages behind its inline copy, which is where the
    // Bootstrap route, the utilities and the palette all went.
    const file = fs.readFileSync(path.join(root, 'src', 'templates', 'workshop-chat.html'), 'utf8');
    const inline = inlineTemplate(html, 'tpl-workshop-chat').trim();
    assert.ok(file.trim() === inline,
        'src/templates/workshop-chat.html should be the inline copy of tpl-workshop-chat');
});
