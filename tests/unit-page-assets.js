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
