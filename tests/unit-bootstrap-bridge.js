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
});

test('the button is one component whose sizes are variables', () => {
    // The app's own .btn declarations are gone: the button's padding, type and
    // weight are Bootstrap's variables, and a variant only names its colours.
    const btn = rule('.btn');
    assert.ok(btn.includes('--bs-btn-padding-y: 10px') && btn.includes('--bs-btn-padding-x: 20px'),
        'the app\'s button padding should be Bootstrap\'s padding variables');
    assert.ok(btn.includes('--bs-btn-font-size: 14px'));
    assert.ok(btn.includes('--bs-btn-font-weight: 600'));
    assert.ok(btn.includes('--bs-btn-border-width: 0'), 'the app\'s buttons have no border');
    assert.ok(btn.includes('--bs-btn-disabled-opacity: 0.5'),
        'a disabled button is dimmed by half, as tests/ui-draft-feedback.js asserts');
    assert.ok(btn.includes('--bs-btn-line-height: normal'), 'buttons keep the height they had');

    // A variant only names its colours, so its pressed, focused and disabled states
    // come from the app's palette instead of Bootstrap's blue.
    const primary = rule('.btn-primary');
    assert.ok(primary.includes('--bs-btn-bg: var(--accent)'));
    assert.ok(primary.includes('--bs-btn-disabled-bg: var(--accent)'),
        'a disabled primary button used to fall back to Bootstrap blue');

    // The sizes are Bootstrap's own size classes, so no button carries its size in
    // its own markup and no rule has to outrank another with !important.
    for (const size of ['.btn-sm', '.btn-lg']) {
        assert.ok(rule(size).includes('--bs-btn-padding-y'), `${size} should set the size variables`);
        assert.ok(!rule(size).includes('!important'), `${size} should not need !important`);
    }

    // Bootstrap switches a disabled control off for pointer events, which would take
    // the not-allowed cursor and the explaining tooltip with it.
    const disabled = rule('.btn:disabled');
    assert.ok(disabled.includes('pointer-events: auto'), 'a disabled button stays hoverable');
    assert.ok(disabled.includes('cursor: not-allowed'), 'so its cursor still says why');

    // A .btn's size comes from the variables and nowhere else: a rule that sets
    // padding or font-size on one is a second answer to the same question, and it is
    // invisible until someone edits the bridge and wonders why nothing moved.
    const offenders = [];
    const lines = styles.slice(bridgeEnd).split('\n');
    lines.forEach((line, index) => {
        if (!/\.btn(?=[\s,{:.])/.test(line)) return;
        const body = [];
        for (let i = index + 1; i < lines.length && !/^\s*\}/.test(lines[i]); i++) body.push(lines[i]);
        const text = body.join('\n');
        if (/(^|\s)(padding|font-size):/.test(text)) offenders.push(line.trim());
    });
    assert.deepEqual(offenders, [],
        'these rules set a .btn\'s size as a property instead of through its variables');

    // The same goes for a rule that names one of the app's button classes rather
    // than .btn. Six of these used to sit above .btn in this file, which meant every
    // one of them was dead: the button rendered at the base size and the size its own
    // rule asked for never reached it. Nothing noticed until the base rule stopped
    // setting padding as a property.
    const buttonClasses = new Set();
    for (const match of html.matchAll(/class="([^"]*)"/g)) {
        const names = match[1].split(/\s+/);
        if (!names.includes('btn')) continue;
        for (const name of names) {
            if (/^[a-z][a-z0-9-]*$/.test(name) && name !== 'btn') buttonClasses.add(name);
        }
    }
    assert.ok(buttonClasses.size > 10, 'the markup should still name the app\'s own button classes');

    const sizedByClass = [];
    lines.forEach((line, index) => {
        const selector = line.trim();
        if (!selector.endsWith('{')) return;
        if (![...buttonClasses].some(name => new RegExp(`\\.${name}(?![\\w-])`).test(selector))) return;
        const body = [];
        for (let i = index + 1; i < lines.length && !/^\s*\}/.test(lines[i]); i++) body.push(lines[i]);
        if (/(^|\s)(padding|font-size):/.test(body.join('\n'))) sizedByClass.push(selector);
    });
    assert.deepEqual(sizedByClass, [],
        'these rules size one of the app\'s buttons as a property instead of through its variables');
});
