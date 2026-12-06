// The rewrite modal's named styles, the room a rewrite is given, and the
// word-level diff of what the model changed.
const assert = require('node:assert/strict');
const { test } = require('node:test');

// The module is a browser IIFE that hangs itself off `window`, so give it one, and
// leave it in place: the app's own wording is read from src/modules/instructions.js
// while the editor works, not copied when it loads.
function load() {
    global.window = {};
    for (const file of ['instructions', 'editor']) {
        const path = require.resolve(`../src/modules/${file}.js`);
        delete require.cache[path];
        require(path);
    }
    return global.window.Editor;
}

const editor = load();

test('the three named styles are the ones the modal offers', () => {
    assert.deepEqual(editor.REWRITE_PRESETS.map(preset => preset.id), ['tighter', 'descriptive', 'show']);
    assert.deepEqual(editor.REWRITE_PRESETS.map(preset => preset.label),
        ['Tighter', 'More descriptive', "Show, don't tell"]);
    for (const preset of editor.REWRITE_PRESETS) {
        assert.ok(preset.instruction.length > 20, `${preset.id} says what to do`);
    }
});

test('each style says what to do, and how long the answer should run', () => {
    const length = {
        tighter: /shorter than the original/i,
        descriptive: /close to the original length/i,
        show: /about the same length/i
    };
    for (const preset of editor.REWRITE_PRESETS) {
        assert.match(preset.instruction, length[preset.id],
            `${preset.id} says how long the rewrite should be, since a rewrite that keeps its length when it was asked to tighten is one the writer has to do again`);
        assert.ok(!/vivid|polished|engaging/i.test(preset.instruction),
            `${preset.id} names the thing to do rather than the quality to reach for`);
    }
    assert.match(editor.REWRITE_DEFAULT_INSTRUCTION, /Keep the voice of the original/,
        'the default asks for the voice to be kept');
    assert.ok(!/vivid and polished/i.test(editor.REWRITE_DEFAULT_INSTRUCTION),
        'and no longer reaches for a quality it cannot define');
});

test('the instruction comes from the style, a custom one, or a saved prompt', () => {
    const preset = id => ({ rewritePresetId: id });
    assert.equal(editor.resolveRewriteInstruction(preset('tighter')),
        editor.REWRITE_PRESETS[0].instruction);
    assert.equal(editor.resolveRewriteInstruction(preset('show')),
        editor.REWRITE_PRESETS[2].instruction);
    assert.equal(editor.resolveRewriteInstruction({}),
        editor.REWRITE_DEFAULT_INSTRUCTION, 'an unknown style still has an instruction');
    assert.equal(editor.resolveRewriteInstruction(preset('custom')),
        editor.REWRITE_DEFAULT_INSTRUCTION, 'an empty custom instruction falls back to the default');
    assert.equal(editor.resolveRewriteInstruction({
        rewritePresetId: 'custom', rewriteCustomInstruction: ' Make it colder. '
    }), 'Make it colder.', 'a custom instruction is trimmed and used');
    assert.equal(editor.resolveRewriteInstruction({
        rewritePresetId: 'tighter',
        selectedRewritePromptId: 'p1',
        prompts: [{ id: 'p1', content: 'Write it as a telegram.' }]
    }), 'Write it as a telegram.', 'a saved prompt is used instead of the style');
    assert.equal(editor.resolveRewriteInstruction({
        rewritePresetId: 'tighter', selectedRewritePromptId: 'gone', prompts: []
    }), editor.REWRITE_PRESETS[0].instruction, 'a saved prompt that is gone leaves the style in charge');
});

test('the prompt says which style it is asking for, and carries the passage', () => {
    const app = { rewriteOriginalText: 'The rain came down.', rewritePresetId: 'descriptive', prompts: [] };
    const prompt = editor.buildRewritePrompt(app);
    assert.ok(prompt.startsWith(editor.REWRITE_PRESETS[1].instruction), 'the style leads the prompt');
    assert.ok(prompt.includes('\n\nORIGINAL TEXT:\nThe rain came down.\n\nREWRITTEN TEXT:'));
    assert.equal(app.rewritePromptPreview, prompt, 'and the modal can show exactly what it sends');
});

test('the story bible leads the prompt, so a rewrite keeps the story\'s own facts', () => {
    const bible = 'THE STORY BIBLE (what this story has already settled: keep these names and ' +
        'facts, and do not contradict them):\nCAST:\n- Sable Marr — a harbour pilot who cannot swim.';
    const app = {
        rewriteOriginalText: 'Sable crossed the yard.',
        rewritePresetId: 'tighter',
        prompts: [],
        rewriteBibleText: bible
    };
    const prompt = editor.buildRewritePrompt(app);
    assert.ok(prompt.startsWith(bible), 'the bible leads the prompt');
    assert.ok(prompt.includes(`${bible}\n\n${editor.REWRITE_PRESETS[0].instruction}`),
        'the style follows it, so the passage is rewritten in the story\'s terms');
    assert.ok(prompt.endsWith('\n\nORIGINAL TEXT:\nSable crossed the yard.\n\nREWRITTEN TEXT:'),
        'and the passage to rewrite still comes last');
    assert.equal(app.rewritePromptPreview, prompt);
    // A project with no cast, no world and no plan has no bible to lead with.
    assert.ok(editor.buildRewritePrompt({ rewriteOriginalText: 'x', rewriteBibleText: '' })
        .startsWith(editor.REWRITE_DEFAULT_INSTRUCTION));
});

test('a passage gets room for its own length', () => {
    assert.equal(editor.rewriteTokenRoom(''), 300, 'an empty passage keeps the smallest answer');
    assert.equal(editor.rewriteTokenRoom('one two three'), 300, 'and so does a short one');
    const words = new Array(500).fill('word');
    assert.equal(editor.rewriteTokenRoom(words.join(' ')), 2000, 'four tokens a word, for five hundred words');
    assert.equal(editor.rewriteTokenRoom(new Array(4000).fill('word').join(' ')), 8000,
        'a very long passage stops at the ceiling');
});

test('the diff reads back as both passages', () => {
    const original = 'The rain came down. Nobody spoke for a while.';
    const rewritten = 'Rain hammered the roof. Nobody spoke for a while.';
    const runs = editor.diffWords(original, rewritten);
    assert.ok(runs.length, 'there is a diff');
    const rebuilt = type => runs.filter(run => run.type !== type).map(run => run.text).join('');
    assert.equal(rebuilt('add'), original, 'dropping the added words leaves the original');
    assert.equal(rebuilt('del'), rewritten, 'dropping the removed words leaves the rewrite');
    assert.deepEqual([...new Set(runs.map(run => run.type))].sort(), ['add', 'del', 'same']);
    assert.ok(runs.some(run => run.type === 'same' && run.text.includes('Nobody spoke for a while.')),
        'the untouched sentence is one run of unchanged words');
});

test('a diff of the same text is all unchanged, and an empty one is empty', () => {
    assert.deepEqual(editor.diffWords('Same words here.', 'Same words here.'),
        [{ type: 'same', text: 'Same words here.' }]);
    assert.deepEqual(editor.diffWords('', ''), []);
    assert.deepEqual(editor.diffWords('Only words.', ''),
        [{ type: 'del', text: 'Only words.' }], 'deleting everything is one removed run');
});

test('a passage too long to diff is left alone', () => {
    const long = new Array(801).fill('word').join(' ');
    assert.equal(editor.diffWords(long, 'short'), null);
    assert.equal(editor.diffWords('short', long), null);
    assert.ok(editor.diffWords(new Array(800).fill('word').join(' '), 'short'), 'eight hundred words still diff');
});
