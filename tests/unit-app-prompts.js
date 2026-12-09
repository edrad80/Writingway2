// The app's own prompts, listed so the writer can read them and take a copy of
// one: what each step says when no prompt of theirs stands in for it. The wording
// itself lives in src/modules/instructions.js, so every entry is checked against
// it rather than against a copy kept here.
const assert = require('node:assert/strict');
const { test } = require('node:test');

// The modules are browser IIFEs that hang themselves off `window`, and the list
// reads the instructions through it.
function load() {
    global.window = {};
    require('../src/modules/instructions.js');
    require('../src/modules/app-prompts.js');
    return global.window;
}

const win = load();
const instr = win.Instructions;
const appPrompts = win.AppPrompts;
const entries = appPrompts.list();
const byId = id => entries.find(entry => entry.id === id);

// The steps whose wording a saved prompt of the writer's can replace, and the
// category from the Prompts panel that replaces it.
const REPLACEABLE = {
    prose: 'prose',
    summary: 'summary',
    'chapter-summary': 'summary',
    workshop: 'workshop',
    rewrite: 'rewrite',
    'rewrite-styles': 'rewrite'
};

test('every step the app runs is listed, and each entry says what it is for', () => {
    assert.deepEqual(entries.map(entry => entry.id), [
        'prose', 'draft-length', 'summary', 'chapter-summary', 'scenes', 'settled-facts', 'workshop',
        'chat-name', 'feedback', 'story-bible', 'rewrite', 'rewrite-styles', 'pov'
    ]);
    for (const entry of entries) {
        assert.ok(entry.name && /\w/.test(entry.name), `${entry.id} is named`);
        assert.ok(entry.use.length > 40, `${entry.id} says what it is for`);
        assert.ok(entry.system || entry.text, `${entry.id} carries wording`);
    }
});

test('a step a saved prompt can replace carries its category, and a step the app keeps carries none', () => {
    for (const [id, category] of Object.entries(REPLACEABLE)) {
        assert.equal(byId(id).category, category, `${id} is replaceable`);
    }
    for (const entry of entries) {
        if (Object.prototype.hasOwnProperty.call(REPLACEABLE, entry.id)) continue;
        assert.equal(entry.category, '', `${entry.id} is the app's to keep`);
        assert.match(entry.use, /keeps this step|no one copy of it/, `${entry.id} says why`);
    }
});

test('the wording listed is the wording the app sends', () => {
    assert.equal(byId('prose').text, instr.SCENE_PROMPT);
    assert.ok(byId('prose').system.includes(instr.SCENE_SYSTEM));
    assert.equal(byId('summary').system, instr.SUMMARY);
    assert.equal(byId('summary').text, instr.SUMMARY_ASK);
    assert.equal(byId('chapter-summary').system, instr.CHAPTER_SUMMARY);
    assert.equal(byId('chapter-summary').text, instr.CHAPTER_SUMMARY_ASK);
    assert.equal(byId('scenes').system, instr.SCENES_SYSTEM);
    assert.ok(byId('scenes').text.includes(instr.SCENES_SHAPE));
    assert.equal(byId('settled-facts').system, instr.FACTS_SYSTEM);
    assert.equal(byId('settled-facts').text, instr.FACTS_ASK);
    assert.equal(byId('workshop').system, instr.WORKSHOP_SYSTEM);
    assert.equal(byId('workshop').text, instr.WORKSHOP_CONTEXT_NOTE);
    assert.equal(byId('chat-name').system, instr.CHAT_NAME_SYSTEM);
    assert.equal(byId('feedback').system, instr.FEEDBACK_SYSTEM);
    assert.equal(byId('story-bible').system, instr.STORY_BIBLE_SYSTEM);
    assert.equal(byId('story-bible').text, instr.STORY_BIBLE_KEEP);
    assert.equal(byId('rewrite').text, instr.REWRITE_DEFAULT);
    // The one line of the app's own that rides in a prompt of the writer's, listed
    // as the app composes it: see SCENE_LENGTH_ASK in src/modules/instructions.js.
    assert.ok(byId('draft-length').text.includes(instr.SCENE_LENGTH_ASK(500, 3500)),
        'the length a chapter draft asks a scene for is listed as the app writes it');
    assert.ok(byId('draft-length').text.includes(instr.SCENE_LENGTH_ASK(500, 0)),
        'including the line for a chapter whose outline names no length');
    for (const preset of instr.REWRITE_PRESETS) {
        assert.ok(byId('rewrite-styles').text.includes(`${preset.label} — ${preset.instruction}`),
            `${preset.label} is listed with the instruction it sends`);
    }
});

test('the prose entry follows the scene, and a point of view reads as the rule it means', () => {
    assert.match(byId('prose').system, /Point of view: \{povName\}, \{tense\}, \{pov\}\./);
    for (const [name, rule] of Object.entries(instr.POV_MECHANISMS)) {
        assert.ok(byId('pov').text.includes(rule('the protagonist')), `${name} is listed`);
    }
    assert.match(byId('pov').use, /composes it with the scene's own character/);
});

test('no instruction the app has is left out of the list', () => {
    const listed = entries.map(entry => appPrompts.textOf(entry)).join('\n\n');
    const keys = [
        'SCENE_SYSTEM', 'SCENE_PROMPT', 'SUMMARY', 'CHAPTER_SUMMARY', 'SUMMARY_ASK',
        'CHAPTER_SUMMARY_ASK', 'FACTS_SYSTEM', 'FACTS_ASK', 'SCENES_SYSTEM', 'SCENES_SHAPE',
        'WORKSHOP_SYSTEM', 'WORKSHOP_CONTEXT_NOTE', 'CHAT_NAME_SYSTEM', 'FEEDBACK_SYSTEM',
        'STORY_BIBLE_SYSTEM', 'STORY_BIBLE_KEEP', 'REWRITE_DEFAULT'
    ];
    for (const key of keys) assert.ok(listed.includes(instr[key]), `${key} is listed`);
    for (const rule of instr.SCENES_RULES) assert.ok(listed.includes(rule), 'a scene rule is listed');
    for (const preset of instr.REWRITE_PRESETS) {
        assert.ok(listed.includes(preset.instruction), `${preset.label} is listed`);
    }
    for (const rule of Object.values(instr.POV_MECHANISMS)) {
        assert.ok(listed.includes(rule('the protagonist')), 'a point of view rule is listed');
    }
});

test('one entry as text names each part it carries', () => {
    const prose = appPrompts.textOf(byId('prose'));
    assert.ok(prose.startsWith(`System message:\n${byId('prose').system}`));
    assert.ok(prose.includes(`\n\nProse prompt:\n${instr.SCENE_PROMPT}`));
    const onlyText = appPrompts.textOf(byId('rewrite-styles'));
    assert.ok(onlyText.startsWith('Styles:\n'));
    assert.equal(appPrompts.textOf(byId('chat-name')), `System message:\n${instr.CHAT_NAME_SYSTEM}`);
    assert.equal(appPrompts.textOf(null), '');
    assert.equal(appPrompts.textOf({}), '');
});

test('a copy is put among the writer\'s own prompts, and a step the app keeps is not', async () => {
    const added = [];
    global.db = { prompts: { add: async prompt => { added.push(prompt); } } };
    const opened = [];
    const reloaded = [];
    win.Prompts = {
        loadPrompts: async app => { reloaded.push(app); },
        openPrompt: (app, id) => { opened.push([app, id]); }
    };
    const app = {
        currentProject: { id: 'p1' },
        loadPrompts: async function () { reloaded.push(this); }
    };

    assert.equal(await appPrompts.into(app, byId('scenes')), false, 'the app keeps the scene planner');
    assert.equal(added.length, 0, 'and nothing is added for it');

    assert.equal(await appPrompts.into(app, byId('prose')), true);
    assert.equal(added.length, 1);
    assert.equal(added[0].projectId, 'p1');
    assert.equal(added[0].category, 'prose');
    assert.equal(added[0].title, byId('prose').name);
    assert.equal(added[0].content, instr.SCENE_PROMPT);
    assert.ok(added[0].systemContent.includes(instr.SCENE_SYSTEM));
    assert.ok(added[0].id.length > 10, 'the copy has an id of its own');
    assert.ok(added[0].created instanceof Date);
    assert.equal(reloaded.length, 1, 'the writer\'s own list is reloaded');
    assert.deepEqual(opened, [[app, added[0].id]], 'the copy opens ready to edit');

    // The same entry again makes a second prompt, the way the New Prompt button does.
    assert.equal(await appPrompts.into(app, byId('prose')), true);
    assert.equal(added.length, 2);
    assert.notEqual(added[0].id, added[1].id);

    assert.equal(await appPrompts.into(null, byId('prose')), false, 'no project, no copy');
    assert.equal(await appPrompts.into({}, byId('prose')), false);
    assert.equal(await appPrompts.into(app, { id: 'unknown' }), false);
});
