// Guards the Bootstrap bridge. Bootstrap is loaded from a vendored file before the
// app's own stylesheet, and the app's own stylesheet then holds the bridge that
// maps Bootstrap onto the app's tokens and keeps the app's own meanings for the
// names the two share. Every assertion here is one of the load-bearing lines of
// that bridge: a quiet change to any of them restyles or hides a whole part of the
// app rather than one component.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const html = read('main.html');
const styles = read('src/styles.css');
const license = read('src/vendor/bootstrap.LICENSE.md');
const vendor = fs.readFileSync(path.join(root, 'src/vendor/bootstrap.min.css'));

// The bridge runs from its heading to the light-mode overrides that were already
// in the file, so a rule is only looked for where the bridge actually is.
const bridgeStart = styles.indexOf('Bootstrap bridge');
const bridgeEnd = styles.indexOf('/* Light mode specific overrides */');
const bridge = styles.slice(bridgeStart, bridgeEnd);

// Pulls one rule's declarations out of the bridge, by a prefix of its selector
// list (`selector {` ... `}`).
function rule(selector) {
    const start = bridge.indexOf(`\n${selector}`);
    assert.ok(start > -1, `${selector} should be in the bridge`);
    const open = bridge.indexOf('{', start);
    const close = bridge.indexOf('}', open);
    assert.ok(open > -1 && close > open, `${selector} should be a rule`);
    return bridge.slice(open, close);
}

test('Bootstrap is loaded before the app stylesheet, since the bridge must win', () => {
    const bootstrap = html.indexOf('href="src/vendor/bootstrap.min.css"');
    const app = html.indexOf('href="src/styles.css"');
    assert.ok(bootstrap > -1, 'the vendored stylesheet should be linked');
    assert.ok(app > -1, 'the app stylesheet should still be linked');
    assert.ok(bootstrap < app, 'Bootstrap has to come first, or it restyles the app from outside');
    assert.ok(html.includes('src/vendor/bootstrap.min.css'), 'it is vendored, not a CDN');
});

test('the vendored build is the one the licence file records', () => {
    const recorded = license.match(/sha256 `([0-9a-f]{64})`/)?.[1];
    assert.ok(recorded, 'the licence file should record the build hash');
    assert.equal(crypto.createHash('sha256').update(vendor).digest('hex'), recorded,
        'the vendored stylesheet has changed since its licence file was written');

    // The licence names a version and the build's own header repeats it.
    const version = license.match(/version\n([0-9.]+)/)?.[1];
    assert.ok(version, 'the licence file should name a version');
    assert.ok(vendor.toString('utf8', 0, 400).includes(`Bootstrap  v${version}`),
        `the build header should say it is v${version}`);
});

test('the app is the palette, so a Bootstrap component comes out in its colours', () => {
    for (const [property, token] of [
        ['--bs-body-bg', '--bg-primary'],
        ['--bs-body-color', '--text-primary'],
        ['--bs-border-color', '--border'],
        ['--bs-primary', '--accent'],
        ['--bs-link-color', '--accent'],
        ['--bs-link-hover-color', '--accent-hover']
    ]) {
        assert.ok(rule(':root').includes(`${property}: var(${token})`),
            `${property} should be the app's ${token}, not Bootstrap's own colour`);
    }

    // A soft accent for focus rings is a literal, so it is repeated for light mode.
    assert.ok(bridge.includes('--bs-primary-rgb'), 'the accent is needed as a triplet too');
    assert.ok(/html\.light-mode,\n\.light-mode \{/.test(bridge),
        'the light theme should carry its own accent triplet and focus ring');
});

test('the type scale is the one the app was laid out against', () => {
    // The app resets everything with `*`, and a type selector outranks `*`, so
    // Bootstrap's margins would land on top of that reset.
    const reset = rule('p,\nh1,');
    assert.ok(reset.includes('margin: 0') && reset.includes('padding: 0'),
        'the elements Bootstrap gives margins to should be reset the way the app resets them');

    assert.ok(rule('h1,\nh2,\nh3,\nh4,\nh5,\nh6 {').includes('font-size: revert'),
        'a heading should be the size the browser gave it, not a viewport-scaled one');
    assert.ok(rule('small,\nsub,').includes('font-size: revert'));

    // The app's dense rows are laid out against solid line boxes, not Bootstrap's 1.5.
    assert.ok(rule(':root').includes('--bs-body-line-height: normal'),
        'Bootstrap text should keep the app line height');
    assert.ok(rule('input,\nselect,').includes('font-size: revert'),
        'a control should keep the size it had rather than take its panel\'s');
    assert.ok(rule('label {').includes('display: revert'),
        'a label is an inline box here, since the app uses labels as row containers');
});

test('the app keeps its own meaning for the names Bootstrap uses too', () => {
    // Bootstrap's .modal is a fixed full-screen shell that sets display: none, and
    // x-show cannot undo that with an empty inline display, so every dialog in the
    // app would disappear.
    const modal = rule('.modal');
    assert.ok(modal.includes('display: block'), 'the app\'s .modal has to stay a visible box');
    assert.ok(modal.includes('position: static'), 'the shell\'s fixed positioning has to go');
    assert.ok(rule('.modal-backdrop').includes('position: static'),
        'the backdrop should not paint over the page');

    // The app's button variants keep their look through Bootstrap's own variables,
    // so its active, focus and disabled states are the app's colours, not blue.
    const primary = rule('.btn-primary');
    assert.ok(primary.includes('--bs-btn-bg: var(--accent)'));
    assert.ok(primary.includes('--bs-btn-disabled-bg: var(--accent)'),
        'a disabled primary button used to fall back to Bootstrap blue');
    assert.ok(rule('.btn').includes('--bs-btn-line-height: normal'),
        'buttons should keep the height they had');
});
