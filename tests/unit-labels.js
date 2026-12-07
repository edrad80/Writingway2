// Guard: every button in main.html must show a word, not just an icon.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');

const html = readFileSync(resolve(__dirname, '..', 'main.html'), 'utf8');
// Character-insertion buttons exist to insert the character they display.
const ALLOWED = [/class="special-char-btn"/];

function isAllowed(opener) {
    return ALLOWED.some(pattern => pattern.test(opener));
}

// Text a button can show: its inline text, plus every string literal and bound
// expression used by an x-text binding on the button or one of its children.
function labelText(block) {
    const bindings = [...block.matchAll(/x-text="([^"]*)"/g)].map(match => match[1]);
    const literals = bindings
        .flatMap(binding => [...binding.matchAll(/'([^']*)'/g)].map(inner => inner[1]));
    const inline = block
        .replace(/<svg[\s\S]*?<\/svg>/g, ' ')
        .replace(/<[^>]+>/g, ' ');
    return [...literals, ...bindings, inline].join(' ').replace(/\s+/g, ' ').trim();
}

const buttons = [];
const pattern = /<button\b/g;
let match;
while ((match = pattern.exec(html))) {
    const end = html.indexOf('</button>', match.index);
    if (end === -1) break;
    const block = html.slice(match.index, end + 9);
    buttons.push({
        line: html.slice(0, match.index).split('\n').length,
        opener: block.slice(0, block.indexOf('>') + 1),
        text: labelText(block)
    });
    pattern.lastIndex = end;
}

assert.ok(buttons.length > 150, `only ${buttons.length} buttons found, the scan is broken`);
const unlabelled = buttons.filter(button =>
    !/[a-z]/i.test(button.text) && !isAllowed(button.opener));
assert.deepEqual(unlabelled.map(button => `${button.line}: ${JSON.stringify(button.text)}`), [],
    'these buttons show no word label');

// The save button writes to the database and the JSON backup lives in the menu.
// Labels are words, not icons, so the backup button reads as plain text.
assert.match(html, /@click\.stop="saveProjectToDatabase\(\)"/);
assert.match(html, />Download Backup\s+\(\.json\)<\/button>/);
console.log(`${buttons.length} buttons scanned, all icon-only buttons have word labels.`);
