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

// The colours the markup used to spell out, then the spacing it used to spell
// out, then its type, then its arrangement, are sections of their own at the end
// of the stylesheet, after everything else on purpose: what each replaces is an
// inline declaration, and an inline declaration beats every rule of ordinary
// weight, so a class taking one's place is last and carries !important.
const paletteStart = styles.indexOf('The colours the markup used to spell out');
const spacingStart = styles.indexOf('The app\'s own spacing scale, in px.');
const typeStart = styles.indexOf('The app\'s own type scale.');
const arrangementStart = styles.indexOf('The arrangement values the markup repeated.');
const till = at => (at > 0 ? at : undefined);
const palette = styles.slice(paletteStart, till(spacingStart))
    .replace(/\/\*[\s\S]*?\*\//g, '');
const paletteClasses = [...new Set([...palette.matchAll(/\.([a-z][a-z0-9-]*)\s*\{/g)].map(match => match[1]))];
const spacing = spacingStart > 0 ? styles.slice(spacingStart, till(typeStart)) : '';
const type = typeStart > 0 ? styles.slice(typeStart, till(arrangementStart)) : '';
const arrangement = arrangementStart > 0 ? styles.slice(arrangementStart) : '';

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

// Every rule of the stylesheet that comes after the bridge, as a selector and the
// declarations it holds. The stylesheet nests only media queries, so each `}` closes
// a rule and what follows its last `{` is that rule's own declarations.
function rulesAfterBridge() {
    const rules = [];
    for (const segment of styles.slice(bridgeEnd).split('}')) {
        const clean = segment.replace(/\/\*[\s\S]*?\*\//g, '');
        const open = clean.lastIndexOf('{');
        if (open < 0) continue;
        const head = clean.slice(0, open);
        const first = head.indexOf('{');
        const selector = (first < 0 ? head : head.slice(first + 1)).trim().replace(/\s+/g, ' ');
        if (selector.startsWith('@')) continue;
        rules.push({ selector, body: clean.slice(open + 1) });
    }
    return rules;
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
    const sizeAsProperty = ruleText => /(^|\s)(padding|font-size):/.test(ruleText.body);
    const offenders = rulesAfterBridge()
        .filter(ruleText => /\.btn(?![-\w])/.test(ruleText.selector) && sizeAsProperty(ruleText))
        .map(ruleText => ruleText.selector);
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

    const sizedByClass = rulesAfterBridge()
        .filter(ruleText => sizeAsProperty(ruleText)
            && [...buttonClasses].some(name => new RegExp(`\\.${name}(?![\\w-])`).test(ruleText.selector)))
        .map(ruleText => ruleText.selector);
    assert.deepEqual(sizedByClass, [],
        'these rules size one of the app\'s buttons as a property instead of through its variables');
});

test('the field is one component, and its sizes are variables', () => {
    // The box a field has always had here is Bootstrap's .form-control, with the
    // app's values in its own variables: Bootstrap fixes the component's padding and
    // type inside its rule, so those are named here and a panel that wants others
    // sets the variable rather than repeating the box.
    const field = rule('.form-control');
    assert.ok(field.includes('display: inline-block'),
        'a field is usually in a flex row, so Bootstrap\'s block box has to go');
    assert.ok(field.includes('width: auto'),
        'how wide a field is, is the panel\'s business, not Bootstrap\'s 100%');
    assert.ok(field.includes('padding: var(--field-padding-y, 6px) var(--field-padding-x, 8px)'),
        'the app\'s padding should be the component\'s variables');
    assert.ok(field.includes('font-size: var(--field-font-size, 13px)'));
    assert.ok(field.includes('line-height: var(--field-line-height, normal)'));
    assert.ok(field.includes('background-color: var(--field-bg, var(--bg-primary))'),
        'a field\'s ground should be the app\'s, and one that needs another names it');
    assert.ok(field.includes('color: var(--field-color, var(--text-primary))'));
    assert.ok(field.includes('border-color: var(--field-border-color, var(--bs-border-color))'));
    assert.ok(field.includes('border-radius: var(--field-radius, var(--bs-border-radius))'));
    assert.ok(field.includes('appearance: auto'),
        'Bootstrap takes the caret off a select; the app\'s fields have always shown it');

    // The app marks a focused field on its border. Bootstrap paints a blue ring
    // instead, which would show on every field in the app at once.
    const focus = rule('.form-control:focus');
    assert.ok(focus.includes('border-color: var(--accent)'), 'focus should show on the border');
    assert.ok(focus.includes('box-shadow: none'), 'and not as Bootstrap\'s quarter-opacity ring');

    const placeholder = rule('.form-control::placeholder');
    assert.ok(placeholder.includes('color: var(--text-tertiary)'),
        'the app\'s own dim text should keep a placeholder where it was');
    assert.ok(placeholder.includes('opacity: 1'),
        'Bootstrap fades a placeholder as well, which would dim it twice');

    for (const [name, size] of [['.form-control-sm', rule('.form-control-sm')],
        ['.form-control-lg', rule('.form-control-lg')]]) {
        assert.ok(size.includes('--field-padding-y') && size.includes('--field-font-size'),
            `${name} should be the component's own variables, not a second box`);
    }

    // Bootstrap gives its small and large sizes, and every textarea, a min-height
    // worked out from their padding. A field here is as tall as the panel says, so
    // the height is stated as the component's variable and the app's panels read it.
    assert.ok(rule('.form-control,\n.form-control-sm,').includes('min-height: var(--field-min-height, auto)'),
        'the app\'s own field heights should arrive as the component\'s variable');
});

// A field's own markup: a text-like input, or a select or a textarea, and the class
// names it carries (the Alpine :class binding is an expression, not a class name).
function fieldsInMarkup() {
    const fields = [];
    for (const match of html.matchAll(/<(input|select|textarea)\b[^>]*>/g)) {
        const tag = match[1];
        const classes = ((match[0].match(/\sclass="([^"]*)"/) || [])[1] || '').split(/\s+/).filter(Boolean);
        const type = tag === 'input' ? (match[0].match(/\stype="([^"]*)"/) || [])[1] || 'text' : tag;
        fields.push({ tag, classes, type });
    }
    return fields;
}

test('every text field in the markup is that component', () => {
    // Bootstrap's .form-control, .form-select and .form-check are separate
    // components, and this is the text field. A control that is not one — a tick-box,
    // a slider, a file picker, a radio — is not part of this and keeps what it has.
    const notTheField = new Set(['checkbox', 'radio', 'file', 'range', 'hidden', 'submit', 'button']);
    const bare = fieldsInMarkup()
        .filter(field => !notTheField.has(field.type))
        .filter(field => !field.classes.includes('form-control'))
        .map(field => `<${field.tag}${field.classes.length ? ` class="${field.classes.join(' ')}"` : ''}>`);

    // The editor's own box is the one field the app keeps for itself: it is the
    // writing surface, and it has its own serif box rather than a field's.
    assert.deepEqual(bare, ['<textarea class="editor-textarea">'],
        'these text fields are not the field component, so they are the browser\'s own box');
});

test('no rule outside the bridge boxes a field a second time', () => {
    // Every field the app draws used to name its own padding, border, ground, text
    // colour, type size and height. Those are the component's now: a rule that names
    // any of them on a field class is a second answer to the same question, and it
    // only shows up as one field that did not follow when the component changed.
    const fieldClasses = new Set();
    for (const field of fieldsInMarkup()) {
        for (const name of field.classes) {
            if (/^[a-z][a-z0-9-]*$/.test(name) && !/^form-(control|select)/.test(name)) fieldClasses.add(name);
        }
    }
    assert.ok(fieldClasses.size > 10, 'the markup should still name the app\'s own field classes');

    const ownBox = [...fieldClasses].filter(name => name === 'editor-textarea');
    assert.deepEqual(ownBox, ['editor-textarea'], 'the editor\'s box is the one field kept');

    const box = /(^|\s)(padding[a-z-]*|border[a-z-]*|background[a-z-]*|color|font-size|min-height|height):\s*([^;]+)/;
    const offenders = [];
    for (const ruleText of rulesAfterBridge()) {
        const { selector } = ruleText;

        // Two rules are deliberately outside: a dialog's tick-box, slider and file
        // picker are not the text field and keep the raised box the dialog draws for
        // them, and the phone stylesheet raises every control to 16px so that iOS
        // Safari does not zoom the page when one takes focus. Both say so in place.
        if (selector.includes(':not(')) continue;
        const declared = ruleText.body.split(';').map(text => text.trim())
            .filter(text => text && !text.includes('!important')).join('; ');

        const names = [...fieldClasses].some(name => new RegExp(`\\.${name}(?![\\w-])`).test(selector));
        const element = /(^|[ ,>])(input|select|textarea)(?![-\w])/.test(selector.replace(/:[a-z-]+\([^)]*\)/g, ''));
        const kept = ownBox.some(name => new RegExp(`\\.${name}(?![\\w-])`).test(selector));
        if ((names || element) && !kept && box.test(declared)) offenders.push(selector);
    }
    assert.deepEqual(offenders, [],
        'these rules box a field as a property instead of through the component\'s variables');
});

test('a button is named by a class, and its size is not in its markup', () => {
    // The app's menus used to be styled as `.action-menu button`, which made every
    // button inside a menu a menu item whether it was one or not, and the phone
    // stylesheet keeps reaching for `input, select, textarea` for a reason of its
    // own. A rule that names the button element is invisible work: it answers for
    // every button in the app, and it cannot be found by looking at a button.
    const bare = rulesAfterBridge()
        .filter(ruleText => /(^|[ ,>])button(?![-\w])/.test(ruleText.selector.replace(/:[a-z-]+\([^)]*\)/g, '')))
        .map(ruleText => ruleText.selector);
    assert.deepEqual(bare, [], 'these rules style the button element rather than a class');

    // And the markup holds up its end: every button in main.html names a class.
    // The tag is read by hand rather than with `<button[^>]*>`, because a button
    // whose `@click` holds a `>` — `availableLocalModels.length >0`, say — would
    // end that tag early and everything after the `>` would go unread. It is how
    // one button kept a size of its own through three stages of removing them.
    const classless = [];
    for (const match of html.matchAll(/<button\b/g)) {
        if (!/\sclass="/.test(enclosingTag(match.index))) classless.push(html.slice(0, match.index).split('\n').length);
    }
    assert.deepEqual(classless, [], 'these buttons carry no class, so only the element can style them');

    // Nor does a button decide its own size. A size in an attribute cannot be found
    // by reading the stylesheet, cannot be answered by a panel's rule without
    // fighting the attribute, and leaves the button it belongs to looking like the
    // one button in the app that did not follow when the button changed. Eighteen of
    // them were set this way; each is named by a class now, in the block above the
    // slide-in panels in src/styles.css, and each keeps the size it had. A
    // nineteenth — the second AI Mode button — was still in its markup, in a tag
    // this walk could not read.
    const sizing = [];
    for (const match of html.matchAll(/<button\b/g)) {
        const style = (enclosingTag(match.index).match(/\sstyle="([^"]*)"/) || [])[1] || '';
        if (/(^|[\s;])(padding|font-size|min-width|min-height|white-space):/.test(style)) {
            sizing.push(html.slice(0, match.index).split('\n').length);
        }
    }
    assert.deepEqual(sizing, [], 'these buttons state their own size in the markup');

    // Those buttons' sizes live in one block of the stylesheet, each named for the
    // button it holds. A class in that block that no button carries means a button
    // lost the size it was given, or the rule is dead.
    const blockStart = styles.indexOf('The buttons that named their own size');
    const blockEnd = styles.indexOf('/* Slide-in right panels for Prompts and Codex */');
    assert.ok(blockStart > -1 && blockEnd > blockStart, 'the named sizes should be one block of the stylesheet');
    const named = [...new Set([...styles.slice(blockStart, blockEnd).matchAll(/^\.([a-z][a-z0-9-]*)/gm)]
        .map(match => match[1]))];
    assert.ok(named.length > 10, 'the block should name the app\'s own button classes');
    const unused = named.filter(name => !new RegExp(`class="[^"]*\\b${name}\\b`).test(html));
    assert.deepEqual(unused, [], 'these named sizes belong to no button in the markup');
});

// The start tag a position sits in, read by hand because an attribute value can
// hold a `>` (`x-if="projects.length > 0"`), which a tag regex would end the tag on.
function enclosingTag(index) {
    const start = html.lastIndexOf('<', index);
    let end = start + 1, quote = null;
    for (; end < html.length; end++) {
        const c = html[end];
        if (quote) { if (c === quote) quote = null; }
        else if (c === '"' || c === "'") quote = c;
        else if (c === '>') break;
    }
    return html.slice(start, end + 1);
}

test('the arrangement is a utility class, and the utility is Bootstrap\'s', () => {
    // What the app used to say in its own markup, and the class that says it now.
    // A utility is only worth moving to if it means exactly what it replaced, so
    // nothing here changes a value: `align-items:start` is not here, because
    // Bootstrap's nearest word is flex-start, and neither is `gap:8px`, because
    // Bootstrap's scale is in rem and the app's is in px.
    const moved = {
        'display:flex': 'd-flex',
        'display:block': 'd-block',
        'display:inline-block': 'd-inline-block',
        'display:grid': 'd-grid',
        'align-items:center': 'align-items-center',
        'align-items:flex-start': 'align-items-start',
        'justify-content:space-between': 'justify-content-between',
        'justify-content:center': 'justify-content-center',
        'justify-content:flex-end': 'justify-content-end',
        'justify-content:flex-start': 'justify-content-start',
        'flex-direction:column': 'flex-column',
        'flex-direction:row': 'flex-row',
        'flex-wrap:wrap': 'flex-wrap',
        'text-align:center': 'text-center',
        'text-align:left': 'text-start',
        'text-transform:uppercase': 'text-uppercase',
        'text-transform:capitalize': 'text-capitalize',
        'position:relative': 'position-relative',
        'position:absolute': 'position-absolute',
        'position:fixed': 'position-fixed',
        'overflow:auto': 'overflow-auto',
        'overflow:hidden': 'overflow-hidden',
        'overflow-y:auto': 'overflow-y-auto',
        'width:100%': 'w-100',
        'height:100%': 'h-100',
        'white-space:nowrap': 'text-nowrap',
        'border-radius:4px': 'rounded-1',
        'border-radius:6px': 'rounded-2',
        'border-radius:8px': 'rounded-3',
        'cursor:pointer': 'cursor-pointer'
    };

    // A utility spelled wrong does nothing at all, and says nothing: the element
    // quietly loses the layout it had. Each one has to be in the vendored build,
    // or in the bridge for the one Bootstrap has no word for. Comments are removed
    // first, so a rule that has been commented out reads as gone.
    const vendorText = vendor.toString('utf8');
    const bridgeText = bridge.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = name => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const hasRule = (text, name) => new RegExp(`\\.${escaped(name)}(?![\\w-])`).test(text);
    const missing = Object.entries(moved)
        .filter(([, utility]) => !hasRule(vendorText, utility) && !hasRule(bridgeText, utility))
        .map(([declaration, utility]) => `${declaration} -> .${utility}`);
    assert.deepEqual(missing, [], 'these utilities are in neither the vendored build nor the bridge');

    // And the declaration is gone from the markup that carried it. Two elements
    // keep theirs: an element Alpine shows and hides, whose hiddenness is written
    // to `display` and would be beaten by a utility's !important, and the loading
    // screen, which JavaScript hides the same way. An element whose style attribute
    // Alpine binds is left alone entirely, since the binding writes the whole
    // attribute at run time.
    const left = [];
    for (const match of html.matchAll(/\sstyle="([^"]*)"/g)) {
        const tag = enclosingTag(match.index);
        if (/\s:style=/.test(tag)) continue;
        const shownOrHidden = /\sx-(show|cloak|transition)/.test(tag) || /\sid="loadingScreen"/.test(tag);
        for (const declaration of match[1].split(';').map(d => d.trim().replace(/\s+/g, ' ').toLowerCase())) {
            if (!moved[declaration]) continue;
            if (shownOrHidden && declaration.startsWith('display')) continue;
            left.push(`${declaration} at line ${html.slice(0, match.index).split('\n').length}`);
        }
    }
    assert.deepEqual(left, [], 'these declarations are still written in a style attribute');

    // The display utilities carry !important, and Alpine hides by writing
    // `display: none` to the style attribute, which !important beats — so a `d-*`
    // on an element Alpine shows and hides would leave it on screen for good. This
    // is the same trap the app's own .modal fell into.
    const trapped = [];
    for (const match of html.matchAll(/\sd-(?:flex|block|inline-block|grid|none)(?![-\w])/g)) {
        const tag = enclosingTag(match.index);
        if (/\sx-(show|cloak|transition)/.test(tag) || /\sid="loadingScreen"/.test(tag)) {
            trapped.push(`${match[0].trim()} at line ${html.slice(0, match.index).split('\n').length}`);
        }
    }
    assert.deepEqual(trapped, [], 'these display utilities sit on an element that is shown and hidden');

    // Every class in the markup that is in one of these families is a rule
    // somewhere: Bootstrap's, the bridge's, one of the names the palette section
    // gives to a colour the markup used to spell out, one of the names the spacing
    // scale gives to a length it used to, one of the names the type scale gives to
    // a size or a weight it used to, or one of the names the arrangement scale
    // gives to a measure or a place it used to. A class that looks like a utility
    // and is in none of them is a class that does nothing.
    const families = /^(d-|align-items-|justify-content-|flex-|text-|position-|overflow|w-|h-|mw-|mh-|rounded-|cursor-|bg-|border|gap-|m[tbrl]?-|p[tbrl]?-|fs-|fw-|lh-|ff-|ls-|ws-|td-|max-w-|max-h-|min-w-|min-h-|grid-cols-|transition-|resize-|text-overflow-|opacity-|left-|right-|top-|bottom-)/;
    const unknown = [];
    for (const match of html.matchAll(/\sclass="([^"]*)"/g)) {
        for (const name of match[1].split(/\s+/)) {
            if (!name || !families.test(name)) continue;
            if (hasRule(vendorText, name) || hasRule(bridgeText, name) || hasRule(palette, name) || hasRule(spacing, name) || hasRule(type, name) || hasRule(arrangement, name)) continue;
            unknown.push(`${name} at line ${html.slice(0, match.index).split('\n').length}`);
        }
    }
    assert.deepEqual(unknown, [], 'these classes look like a utility but are in neither stylesheet');
});

test('the app\'s colours are utility classes too, and they resolve in both themes', () => {
    // The palette is in the bridge already, so a colour written as one of the
    // app's tokens has a Bootstrap class that means the same thing in both
    // themes — the class reads the variable the bridge fed the token into.
    const moved = {
        'color:var(--text-secondary)': 'text-muted',
        'color:var(--text-primary)': 'text-body',
        'color:var(--text-tertiary)': 'text-body-tertiary',
        'color:var(--accent)': 'text-primary',
        'background:var(--bg-secondary)': 'bg-body-secondary',
        'background:var(--bg-tertiary)': 'bg-body-tertiary',
        'background:var(--bg-primary)': 'bg-body',
        'border:1px solid var(--border)': 'border',
        'border-top:1px solid var(--border)': 'border-top',
        'border-bottom:1px solid var(--border)': 'border-bottom'
    };
    const vendorText = vendor.toString('utf8');
    const bridgeText = bridge.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = name => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const hasRule = (text, name) => new RegExp(`\\.${escaped(name)}(?![\\w-])`).test(text);
    const missing = Object.entries(moved)
        .filter(([, utility]) => !hasRule(vendorText, utility) && !hasRule(bridgeText, utility))
        .map(([declaration, utility]) => `${declaration} -> .${utility}`);
    assert.deepEqual(missing, [], 'these utilities are in neither the vendored build nor the bridge');

    // Four of these classes paint a token through an opacity rather than as a
    // colour — .bg-body is `rgba(var(--bs-body-bg-rgb), 1)` — and a triplet cannot
    // be a reference to a token, so the bridge writes each one out. Without them
    // the class paints Bootstrap's own palette: a white panel on a white page, in
    // both themes, saying nothing about it.
    const lightTheme = bridgeText.slice(bridgeText.indexOf('html.light-mode'));
    const darkTheme = bridgeText.slice(0, bridgeText.indexOf('html.light-mode'));
    for (const token of ['--bs-body-color-rgb', '--bs-body-bg-rgb', '--bs-secondary-bg-rgb', '--bs-tertiary-bg-rgb']) {
        assert.ok(darkTheme.includes(`${token}:`), `${token} should be set in the bridge`);
        assert.ok(lightTheme.includes(`${token}:`), `${token} should be set again for the light theme`);
    }

    // And the declaration is gone from the markup, except where something else
    // writes that property to the element's own style attribute: an Alpine binding
    // that sets `$el.style.background` is beaten by a class's !important, which is
    // how a hover would stop working. An element whose style attribute Alpine binds
    // is left alone for the same reason.
    const writers = {
        color: /style\.color/,
        background: /style\.background/,
        border: /style\.borderColor/,
        'border-top': /style\.borderColor/,
        'border-bottom': /style\.borderColor/
    };
    const left = [];
    for (const match of html.matchAll(/\sstyle="([^"]*)"/g)) {
        const tag = enclosingTag(match.index);
        if (/\s:style=/.test(tag)) continue;
        for (const declaration of match[1].split(';').map(d => d.trim().replace(/\s+/g, ' ').toLowerCase())) {
            if (!moved[declaration]) continue;
            const property = declaration.split(':')[0];
            if (writers[property] && writers[property].test(tag)) continue;
            left.push(`${declaration} at line ${html.slice(0, match.index).split('\n').length}`);
        }
    }
    assert.deepEqual(left, [], 'these colours are still written in a style attribute');

    // And the markup does not ask for a token that nothing defines. A `var()` of a
    // name that is not there is not a colour: the declaration is dropped when the
    // value is computed, so an element that meant to be bordered draws no border at
    // all. Two search dropdowns asked for `--border-primary` for a long time.
    const defined = new Set([...`${styles}${vendorText}`.matchAll(/(--[a-z0-9-]+)\s*:/g)].map(m => m[1]));
    const undefinedTokens = [...new Set([...html.matchAll(/var\((--[a-z0-9-]+)/g)].map(m => m[1]))]
        .filter(name => !defined.has(name));
    assert.deepEqual(undefinedTokens, [], 'the markup asks for tokens the stylesheets do not define');
});

test('the colours the markup spelled out are a class each, and the class has the attribute\'s weight', () => {
    assert.ok(paletteStart > 0, 'the palette section should be in src/styles.css');
    assert.ok(paletteStart > styles.lastIndexOf('@media'),
        'the palette should come after every media query: nothing of the same weight may follow it');

    // One rule per surface, and each of them used by the markup. A class nothing
    // carries is a colour that went missing, or a rule left behind.
    const carried = new Set([...html.matchAll(/\sclass="([^"]*)"/g)].flatMap(match => match[1].split(/\s+/)).filter(Boolean));
    const rules = [...palette.matchAll(/\.([a-z][a-z0-9-]*)\s*\{([^}]*)\}/g)];
    assert.ok(rules.length > 40, 'the palette should name the surfaces the markup drew');
    const seen = new Set();
    for (const [, name] of rules) {
        assert.ok(!seen.has(name), `.${name} is declared twice`);
        seen.add(name);
        assert.ok(carried.has(name), `.${name} belongs to no element in the markup`);
    }

    // The declaration it replaces was an inline one, which beats every rule of
    // ordinary weight whatever its selector. An app rule that used to lose to the
    // attribute — `.modal p` muting a paragraph, say — would win without this.
    const weightless = [];
    for (const [, name, body] of rules) {
        const declarations = body.split(';').map(text => text.trim()).filter(Boolean);
        assert.ok(declarations.length, `.${name} has no declarations`);
        for (const declaration of declarations) {
            if (!declaration.endsWith('!important')) weightless.push(`.${name}: ${declaration}`);
        }
    }
    assert.deepEqual(weightless, [], 'these declarations do not carry the weight of what they replaced');

    // And a name of the app's own must not be one Bootstrap also defines: its
    // utilities are !important at the same weight, so which one wins would come
    // down to nothing a reader could see.
    const escaped = name => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const clashes = paletteClasses.filter(name => new RegExp(`\\.${escaped(name)}(?![\\w-])`).test(vendor.toString('utf8')));
    assert.deepEqual(clashes, [], 'Bootstrap defines a class of the same name, at the same weight');

    // The last surface the palette took over is the one token-valued declaration
    // that repeated: the rule the AI Settings panel draws above each of its two
    // sections. A class nothing carries is caught above; these are the other two
    // ways it can go quiet — a wrapper still drawing its own border, and a rule
    // that stopped saying what the declaration said.
    assert.equal((html.match(/class="[^"]*\bsettings-section\b[^"]*"/g) || []).length, 2,
        'the two AI Settings section wrappers should be the ones naming .settings-section');
    assert.ok(!/style="[^"]*border-top:2px solid var\(--border\)/.test(html),
        'neither wrapper should still draw that border in its own attribute');
    assert.ok(/\.settings-section \{\s*border-top: 2px solid var\(--border\) !important;\s*\}/.test(styles),
        '.settings-section should set the border the two wrappers drew');
});

test('no colour is written in an attribute any more, and the light-mode rules name the classes', () => {
    // What is left in a style attribute may only be a token: a literal there
    // cannot be found by reading the stylesheet and cannot be answered by a rule.
    const paint = /^(color|background|background-color|background-image|border|border-color|border-top|border-bottom|border-left|border-right|border-top-color|border-bottom-color|border-left-color|border-right-color|box-shadow|fill|stroke|text-shadow|outline|outline-color)$/;
    const left = [];
    for (const match of html.matchAll(/\sstyle="([^"]*)"/g)) {
        if (/\s:style=/.test(enclosingTag(match.index))) continue;
        for (const declaration of match[1].split(';').map(text => text.trim()).filter(Boolean)) {
            const [property, ...rest] = declaration.split(':');
            if (!paint.test(property.trim().toLowerCase())) continue;
            if (!rest.join(':').includes('var(--')) {
                left.push(`${declaration} at line ${html.slice(0, match.index).split('\n').length}`);
            }
        }
    }
    assert.deepEqual(left, [], 'these colours are still written in a style attribute');

    // Which token-valued ones are left, and why each has to be. The colours the
    // markup spelled out became classes one stage after this; a class of the app's
    // own carries !important, so it would beat the inline declaration it took the
    // place of — and the Accessibility row of AI Settings writes its own ground
    // from its @mouseenter and @mouseleave, which is the declaration an !important
    // class would quietly stop. The other two are the System and User badges, each
    // a single element with a surface of its own, so a class for one of them would
    // be a name carrying no scale. Naming them here means a fifth cannot appear
    // without this failing. The one rule that did repeat — the 2px border colour
    // the AI Settings panel draws above each of its sections — is `.settings-section`.
    const kept = [];
    for (const match of html.matchAll(/\sstyle="([^"]*)"/g)) {
        if (/\s:style=/.test(enclosingTag(match.index))) continue;
        for (const declaration of match[1].split(';').map(text => text.trim()).filter(Boolean)) {
            const [property, ...rest] = declaration.split(':');
            if (!paint.test(property.trim().toLowerCase())) continue;
            if (rest.join(':').includes('var(--')) kept.push(declaration.replace(/\s+/g, ' '));
        }
    }
    assert.deepEqual(kept.sort(), [
        'background:var(--accent)',
        'background:var(--bg-tertiary)',
        'background:var(--text-secondary)',
        'color:var(--bg-primary)'
    ], 'the token-valued paint left in an attribute should be these four, each for the reason above');
    const live = [...html.matchAll(/\sstyle="([^"]*)"/g)]
        .filter(match => match[1].includes('var(--bg-tertiary)'))
        .map(match => enclosingTag(match.index));
    assert.equal(live.length, 1, 'one element should keep a ground of its own');
    assert.ok(/@mouseenter="\$el\.style\.background=/.test(live[0]),
        'and it should be the row that writes its own ground on hover');

    // The light-mode rules used to find those colours by the text of the attribute
    // they were written in — `[style*="color:rgba(255,255,255"]`. That only works
    // while the colour is in the attribute, so each names the classes now. The type
    // scale took the last one of these, for the Georgia passage, which named a font
    // family rather than a colour, so there is none left at all.
    const byText = [...styles.matchAll(/\[style\*="([^"]*)"\]/g)].map(match => match[1]);
    assert.deepEqual(byText, [], 'these rules still find their element by the text of a style attribute');
});

test('the markup\'s spacing is the app\'s own scale, in px, written down once', () => {
    assert.ok(spacingStart > 0, 'the spacing scale should be in src/styles.css');
    assert.ok(spacingStart > styles.lastIndexOf('@media'),
        'the scale should come after every media query: nothing of the same weight may follow it');

    // One rule per property and value, each of them carried by the markup, and
    // each saying what its name says: `.mb-12px` is `margin-bottom: 12px`, read
    // from the token named for that value. A scale that only exists as a list of
    // classes is a scale nobody can move.
    const carried = new Set([...html.matchAll(/\sclass="([^"]*)"/g)].flatMap(match => match[1].split(/\s+/)).filter(Boolean));
    const rules = [...spacing.matchAll(/\.([a-z][a-z0-9-]*) \{ ([a-z-]+): var\((--space-[0-9]+px)\) !important; \}/g)];
    assert.ok(rules.length > 60, 'the scale should name every side the markup sets');
    const sides = { t: 'top', r: 'right', b: 'bottom', l: 'left' };
    const seen = new Set();
    for (const [, name, property, token] of rules) {
        assert.ok(!seen.has(name), `.${name} is declared twice`);
        seen.add(name);
        assert.ok(carried.has(name), `.${name} belongs to no element in the markup`);
        const parsed = /^(m|p)([tbrl])?-([0-9]+)px$/.exec(name) || /^(gap)-([0-9]+)px$/.exec(name);
        assert.ok(parsed, `.${name} does not name a property and a px value`);
        const expected = parsed[1] === 'gap'
            ? 'gap'
            : `${parsed[1] === 'm' ? 'margin' : 'padding'}${parsed[2] ? `-${sides[parsed[2]]}` : ''}`;
        assert.equal(property, expected, `.${name} should set ${expected}`);
        assert.equal(token, `--space-${name.slice(name.indexOf('-') + 1)}`,
            `.${name} should read the token named for its own value`);
    }

    // Every rule of the section has that shape: a class, one declaration, a token
    // for its value and the weight of the declaration it took the place of. A rule
    // that lost any of that would simply not be read above, so this is what sees it.
    const declared = [...spacing.matchAll(/^\.([a-z][a-z0-9-]*) \{/gm)].map(match => match[1]);
    assert.equal(declared.length, rules.length,
        'every rule in the scale should read a token and carry the weight of what it replaced');

    // The tokens are the scale, and they are what a later pass edits: each is
    // named for the value it holds, and every class reads one of them.
    const tokens = new Map([...spacing.matchAll(/(--space-[0-9]+px): ([0-9]+px);/g)].map(match => [match[1], match[2]]));
    assert.ok(tokens.size > 15, 'the scale should hold every value the markup sets');
    for (const [token, value] of tokens) assert.equal(token, `--space-${value}`, `${token} should be named for its value`);
    const missing = [...new Set(rules.map(([, , , token]) => token))].filter(token => !tokens.has(token));
    assert.deepEqual(missing, [], 'these classes read a token the scale does not define');

    // And no margin, padding or gap is left written in a style attribute, except
    // four that are a clamp — a decision about a viewport is not one length — and
    // the two a phone rule answers with !important. Those two win that fight
    // today, and a class of the app's own is at the same weight as the rule and
    // later in the stylesheet, so it would take the phone layout instead. Naming
    // them here means a third one cannot appear without this failing.
    const SPACING = /^(margin|padding|gap|row-gap|column-gap)(-(top|right|bottom|left))?\s*:/;
    const left = [], answered = [];
    for (const match of html.matchAll(/\sstyle="([^"]*)"/g)) {
        const tag = enclosingTag(match.index);
        if (/\s:style=/.test(tag)) continue;
        for (const declaration of match[1].split(';').map(text => text.trim()).filter(Boolean)) {
            if (!SPACING.test(declaration)) continue;
            const clean = declaration.replace(/\s+/g, ' ');
            if (/clamp\(/.test(clean)) { left.push(clean); continue; }
            (/\bprojects-actions\b/.test(tag) ? answered : left).push(clean);
        }
    }
    assert.deepEqual(answered.sort(), ['gap:16px', 'margin-top:40px'],
        'the phone layout answers these two, so they should still be in the markup');
    assert.deepEqual(left.sort(), [
        'margin-bottom:clamp(20px,5vw,40px)',
        'padding:clamp(18px,6vw,40px)',
        'padding:clamp(20px,5vw,40px) 20px',
        'padding:clamp(6px,2vw,8px) clamp(12px,4vw,30px)'
    ], 'these declarations are still written in a style attribute');

    // And a name of the app's own must not be one Bootstrap also defines: its own
    // spacing utilities are !important at the same weight, so which of the two
    // won would come down to nothing a reader could see.
    const escaped = name => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const clashes = [...seen].filter(name => new RegExp(`\\.${escaped(name)}(?![\\w-])`).test(vendor.toString('utf8')));
    assert.deepEqual(clashes, [], 'Bootstrap defines a class of the same name, at the same weight');
});

test('the type the markup spelled out is the app\'s own scale, written down once', () => {
    assert.ok(typeStart > 0, 'the type scale should be in src/styles.css');
    assert.ok(typeStart > styles.lastIndexOf('@media'),
        'the scale should come after every media query: nothing of the same weight may follow it');

    // One rule per property and value, each of them carried by the markup, and each
    // saying what its name says: `.fs-12px` is `font-size: 12px`, `.fw-600` is
    // `font-weight: 600`, `.lh-1-5` is `line-height: 1.5`, `.ls-0-12em` is
    // `letter-spacing: 0.12em`. A value's dot is a dash, since a dot cannot be in a
    // class name. Every class reads the token named for the class itself.
    const carried = new Set([...html.matchAll(/\sclass="([^"]*)"/g)].flatMap(match => match[1].split(/\s+/)).filter(Boolean));
    const BY_PREFIX = {
        fs: 'font-size', fw: 'font-weight', lh: 'line-height', ls: 'letter-spacing',
        // `text-italic` rather than `fst-italic`, which is Bootstrap's own name for
        // the same declaration — and `.fw-bold` likewise, so a weight is a number
        // here, which is what the keyword `bold` is defined as anyway.
        text: 'font-style', td: 'text-decoration', ws: 'white-space', ff: 'font-family'
    };
    // The three whose name has to state a px or unitless value, and the four whose
    // value is a word a name cannot be spelled out of.
    const MEASURED = new Set(['fs', 'fw', 'lh', 'ls']);
    const SHAPE = /\.([a-z][a-z0-9-]*) \{ ([a-z-]+): var\((--[a-z0-9-]+)\) !important; \}/g;
    const rules = [...type.matchAll(SHAPE)];
    assert.ok(rules.length > 20, 'the scale should name every type declaration the markup sets');
    const tokens = new Map([...type.matchAll(/^\s+(--[a-z0-9-]+): ([^;]+);$/gm)].map(match => [match[1], match[2]]));
    const seen = new Set();
    for (const [, name, property, token] of rules) {
        assert.ok(!seen.has(name), `.${name} is declared twice`);
        seen.add(name);
        assert.ok(carried.has(name), `.${name} belongs to no element in the markup`);
        const prefix = name.split('-')[0];
        assert.equal(property, BY_PREFIX[prefix], `.${name} should set ${BY_PREFIX[prefix]}`);
        assert.equal(token, `--${name}`, `.${name} should read the token named for the class itself`);
        const value = tokens.get(token);
        assert.ok(value !== undefined, `.${name} reads ${token}, which the scale does not define`);
        if (MEASURED.has(prefix)) {
            assert.equal(name, `${prefix}-${value.replace(/[^a-zA-Z0-9]+/g, '-')}`,
                `.${name} should name the value it holds, ${value}`);
        }
    }

    // Every rule of the section has that shape, and every token is read by one: a
    // class, its property, a token for its value and the weight of the declaration
    // it took the place of. A rule that lost any of that would not be read above.
    const declared = [...type.matchAll(/^\.([a-z][a-z0-9-]*) \{/gm)].map(match => match[1]);
    assert.equal(declared.length, rules.length,
        'every rule in the scale should read a token and carry the weight of what it replaced');
    assert.equal(tokens.size, rules.length, 'the scale should hold one token per class and no other');

    // And the type a decision is still free to make stays in a style attribute: the
    // two sizes that are a clamp, a decision about a viewport rather than one size,
    // and the one form control below.
    const left = [], fields = [];
    for (const match of html.matchAll(/\sstyle="([^"]*)"/g)) {
        const tag = enclosingTag(match.index);
        if (/\s:style=/.test(tag)) continue;
        for (const declaration of match[1].split(';').map(text => text.trim()).filter(Boolean)) {
            if (!/^(font-size|font-weight|line-height|font-family|font-style|letter-spacing|text-decoration|white-space)\s*:/.test(declaration)) continue;
            const clean = declaration.replace(/\s+/g, ' ');
            if (/^font-size\s*:/.test(clean)) fields.push({ tag, clean });
            left.push(clean);
        }
    }
    assert.deepEqual(left.sort(), [
        'font-size:12px',
        'font-size:clamp(22px,6vw,32px)',
        'font-size:clamp(26px,8vw,42px)'
    ], 'these type declarations are still written in a style attribute');

    // The 12px is the one that has to stay: the phone layout sets a form control's
    // size to 16px with !important, so iOS Safari does not zoom the page when it
    // takes focus. The inline size already lost that fight; a class of the app's
    // own is at the same weight as the rule and later in the stylesheet, so it
    // would win it instead and undo the fix. A second one cannot appear unnamed.
    const kept = fields.filter(field => /^<\s*(input|select|textarea)\b/.test(field.tag));
    assert.equal(kept.length, 1, 'one form control should still set its own size');
    assert.equal(kept[0].clean, 'font-size:12px', 'and it should be the size it had');
    assert.ok(/input,\s*select,\s*textarea\s*\{[^}]*font-size:\s*16px\s*!important/.test(styles),
        'the phone rule that answers it should still be there');

    // And a name of the app's own must not be one Bootstrap also defines: its own
    // type utilities are !important at the same weight, so which of the two won
    // would come down to nothing a reader could see.
    const escaped = name => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const clashes = [...seen].filter(name => new RegExp(`\\.${escaped(name)}(?![\\w-])`).test(vendor.toString('utf8')));
    assert.deepEqual(clashes, [], 'Bootstrap defines a class of the same name, at the same weight');
});

test('the arrangement the markup repeated is the app\'s own scale, written down once', () => {
    assert.ok(arrangementStart > 0, 'the arrangement scale should be in src/styles.css');
    assert.ok(arrangementStart > styles.lastIndexOf('@media'),
        'the scale should come after every media query: nothing of the same weight may follow it');

    // One rule per property and value, each of them carried by the markup, and each
    // saying what its name says: `.w-16px` is `width: 16px`, `.max-h-80vh` is
    // `max-height: 80vh`, `.rounded-3px` is `border-radius: 3px`, `.flex-1` is
    // `flex: 1`, `.grid-cols-1fr-1fr` is `grid-template-columns: 1fr 1fr`. A value's
    // dot and its spaces are dashes, since neither can be in a class name, and a
    // length the markup wrote as a bare `0` is written with its unit, as the spacing
    // scale writes it. Every class reads the token named for the class itself.
    const BY_PREFIX = [
        { property: 'max-width', prefix: 'max-w' },
        { property: 'max-height', prefix: 'max-h' },
        { property: 'min-width', prefix: 'min-w' },
        { property: 'min-height', prefix: 'min-h' },
        { property: 'grid-template-columns', prefix: 'grid-cols' },
        { property: 'border-radius', prefix: 'rounded' },
        { property: 'text-overflow', prefix: 'text-overflow' },
        { property: 'align-items', prefix: 'align-items' },
        { property: 'transition', prefix: 'transition' },
        { property: 'resize', prefix: 'resize' },
        { property: 'opacity', prefix: 'opacity' },
        { property: 'width', prefix: 'w' },
        { property: 'height', prefix: 'h' },
        { property: 'right', prefix: 'right' },
        { property: 'bottom', prefix: 'bottom' },
        { property: 'left', prefix: 'left' },
        { property: 'top', prefix: 'top' },
        { property: 'flex', prefix: 'flex' }
    ].sort((a, b) => b.prefix.length - a.prefix.length);

    const SHAPE = /\.([a-z][a-z0-9-]*) \{ ([a-z-]+): var\((--[a-z0-9-]+)\) !important; \}/g;
    const rules = [...arrangement.matchAll(SHAPE)];
    assert.ok(rules.length > 30, 'the scale should name every arrangement value the markup repeats');

    const carried = new Map();
    for (const match of html.matchAll(/\sclass="([^"]*)"/g)) {
        for (const name of match[1].split(/\s+/)) if (name) carried.set(name, (carried.get(name) || 0) + 1);
    }
    const tokens = new Map([...arrangement.matchAll(/^\s+(--[a-z0-9-]+): ([^;]+);$/gm)].map(match => [match[1], match[2]]));
    const seen = new Set();
    for (const [, name, property, token] of rules) {
        assert.ok(!seen.has(name), `.${name} is declared twice`);
        seen.add(name);
        assert.ok(carried.has(name), `.${name} belongs to no element in the markup`);
        const named = BY_PREFIX.find(candidate => name.startsWith(`${candidate.prefix}-`));
        assert.ok(named, `.${name} does not name one of the properties this scale holds`);
        assert.equal(property, named.property, `.${name} should set ${named.property}`);
        assert.equal(token, `--${name}`, `.${name} should read the token named for the class itself`);
        const value = tokens.get(token);
        assert.ok(value !== undefined, `.${name} reads ${token}, which the scale does not define`);
        assert.equal(name, `${named.prefix}-${value.replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '')}`,
            `.${name} should name the value it holds, ${value}`);
    }

    // Every rule of the section has that shape, and one token belongs to each: a
    // class, its property, a token for its value and the weight of the declaration
    // it took the place of. A rule that lost any of that would not be read above, so
    // this is what sees it.
    const declared = [...arrangement.matchAll(/^\.([a-z][a-z0-9-]*) \{/gm)].map(match => match[1]);
    assert.equal(declared.length, rules.length,
        'every rule in the scale should read a token and carry the weight of what it replaced');
    assert.equal(tokens.size, rules.length, 'the scale should hold one token per class and no other');

    // A value one element writes is a decision about that element, and only a value
    // two or more write the same way is worth a name.
    const lonely = [...seen].filter(name => carried.get(name) < 2);
    assert.deepEqual(lonely, [], 'these classes name a value only one element sets');

    // And every arrangement declaration a decision is still free to make stays in a
    // style attribute. What is left is the twelve `display` values the app writes at
    // runtime, the twelve values no class name of the app's own can be spelled out
    // of, and thirty-eight values exactly one element writes — a number one element
    // chose is a decision about that element rather than a step of a scale. Naming
    // all of them means a new one cannot appear without this failing.
    const PROPERTY = /^(flex|display|width|height|max-width|max-height|min-width|min-height|opacity|left|right|top|bottom|border-radius|grid-template-columns|transition|text-overflow|resize|align-items)\s*:/;
    // A percentage in a class name would need a unit the app has never written, and
    // `align-items: start` is a name Bootstrap owns for a different value.
    const UNNAMEABLE = /%|^start$/;
    const left = [], runtime = [], unnameable = [];
    for (const match of html.matchAll(/\sstyle="([^"]*)"/g)) {
        const tag = enclosingTag(match.index);
        if (/\s:style=/.test(tag)) continue;
        const written = /\sx-(show|cloak|if|transition)/.test(tag) || /\sid="loadingScreen"/.test(tag);
        for (const declaration of match[1].split(';').map(text => text.trim()).filter(Boolean)) {
            if (!PROPERTY.test(declaration)) continue;
            const clean = declaration.replace(/\s+/g, ' ').replace(/\s*:\s*/, ':');
            const [, property, value] = /^([a-z-]+):(.*)$/.exec(clean);
            left.push(clean);
            if (property === 'display') {
                assert.ok(written, `${clean} is on an element the app does not show and hide itself`);
                runtime.push(clean);
            } else if (UNNAMEABLE.test(value)) unnameable.push(clean);
        }
    }
    assert.deepEqual(left.sort(), [
        'align-items:start', 'align-items:start', 'align-items:start',
        'border-radius:18px', 'border-radius:2px', 'border-radius:5px',
        'bottom:0', 'bottom:100%', 'bottom:100%', 'bottom:100%',
        'display:block', 'display:block', 'display:flex', 'display:flex', 'display:flex',
        'display:flex', 'display:flex', 'display:flex', 'display:flex', 'display:flex',
        'display:flex', 'display:grid',
        'grid-template-columns:380px 1fr',
        'height:100%', 'height:200px', 'height:28px', 'height:4px', 'height:70px',
        'left:80px', 'left:8px',
        'max-height:350px', 'max-height:360px', 'max-height:500px', 'max-height:85vh',
        'max-height:90vh', 'max-height:calc(80vh - 100px)',
        'max-width:1100px', 'max-width:240px', 'max-width:700px', 'max-width:800px', 'max-width:900px',
        'min-height:0', 'min-height:100vh', 'min-height:24px', 'min-width:200px',
        'opacity:0', 'resize:none', 'right:20px',
        'top:100%', 'top:100%', 'top:20px', 'top:45px', 'top:8px',
        'transition:opacity 0.5s ease-out', 'transition:transform 0.2s ease', 'transition:width 0.3s ease-out',
        'width:0%', 'width:220px', 'width:52px', 'width:600px', 'width:90%', 'width:min(760px, 100%)'
    ], 'these arrangement declarations are still written in a style attribute');

    // The twelve `display` values are the ones the app writes itself: Alpine shows
    // and hides eleven of these elements, and the loading screen is hidden by
    // JavaScript. A class of the app's own carries !important and would beat that
    // write, so these elements would never go away.
    assert.equal(runtime.length, 12, 'the app writes these twelve itself, so they cannot be a class');

    // The values no name of the app's own says: a percentage, or `start`, which
    // Bootstrap spells `flex-start` for a different meaning than the app's.
    assert.deepEqual(unnameable.sort(), [
        'align-items:start', 'align-items:start', 'align-items:start',
        'bottom:100%', 'bottom:100%', 'bottom:100%',
        'height:100%', 'top:100%', 'top:100%',
        'width:0%', 'width:90%', 'width:min(760px, 100%)'
    ], 'no class name of the app\'s own says these values');

    // What is left over appears once in the whole markup, and a value two elements
    // write the same way should have a class rather than two attributes.
    assert.equal(left.length - runtime.length - unnameable.length, 38,
        'only a value one element writes should be left in an attribute');

    // The eight `display: none` the markup wrote are Bootstrap's own `.d-none`,
    // which says it in the same words and carries the weight the inline declaration
    // had. The rule is Bootstrap's to keep, so the app does not write it again.
    assert.equal([...html.matchAll(/display\s*:\s*none/g)].length, 0,
        'no element should still write display: none in its attribute');
    assert.equal(carried.get('d-none'), 8, 'the eight hidden file inputs should carry .d-none');
    assert.ok(/\.d-none(?![\w-])/.test(vendor.toString('utf8')), 'the vendored build should define .d-none');

    // And a name of the app's own must not be one Bootstrap also defines: its own
    // utilities for these properties are !important at the same weight, so which of
    // the two won would come down to nothing a reader could see.
    const escaped = name => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const clashes = [...seen].filter(name => new RegExp(`\\.${escaped(name)}(?![\\w-])`).test(vendor.toString('utf8')));
    assert.deepEqual(clashes, [], 'Bootstrap defines a class of the same name, at the same weight');
});
