// Scene planning: the scenes a chapter is written as, read back from the model's
// answer, and the prompt that asks for them. How many scenes a chapter needs is
// the model's to decide, so nothing here asks for a number.
const assert = require('node:assert/strict');
const { test } = require('node:test');

// The modules are browser IIFEs that hang themselves off `window`, and the planner
// reads the outline, the app's own instructions and the story bible through it, so
// give it a window with the real ones where the wording matters.
function load() {
    global.window = {};
    for (const file of ['csv-format', 'outline-csv', 'instructions', 'scene-planner']) {
        require(`../src/modules/${file}.js`);
    }
    return global.window;
}

const win = load();
const planner = win.ScenePlanner;

// The planner reads the story bible and the previous chapter's prose through `db`.
function stubDb(rows = {}) {
    const deleted = [];
    global.db = {
        scenes: {
            where: () => ({ equals: () => ({ toArray: async () => rows.scenes || [] }) }),
            delete: async id => { deleted.push(id); }
        },
        content: {
            get: async id => ({ sceneId: id, text: (rows.content || {})[id] || '' }),
            delete: async () => { }
        },
        chapters: {
            update: async () => { }
        }
    };
    return deleted;
}

stubDb();

test('the scenes of an answer are the scenes it names, in order', () => {
    const scenes = planner.readScenes(JSON.stringify({
        scenes: [
            { title: 'The bell rings', beat: 'She counts the accounts twice.' },
            { title: 'The letter', beat: 'The seal is already broken.' }
        ]
    }));
    assert.deepEqual(scenes, [
        { title: 'The bell rings', beat: 'She counts the accounts twice.' },
        { title: 'The letter', beat: 'The seal is already broken.' }
    ]);
});

test('a fenced answer reads the same, and a scene with no title takes one from its beat', () => {
    const scenes = planner.readScenes('```json\n' + JSON.stringify({
        scenes: [{ beat: 'She counts the accounts twice and says nothing' }]
    }) + '\n```');
    assert.equal(scenes.length, 1);
    assert.equal(scenes[0].title, 'She counts the accounts twice and');
});

test('a bare list of scenes reads too, and anything that is not a scene is left out', () => {
    const scenes = planner.readScenes('[{"title": "One", "beat": "a"}, {"note": "ignore me"}, null]');
    assert.deepEqual(scenes, [{ title: 'One', beat: 'a' }]);
});

test('a list of titles alone reads as scenes, and so does a scene written as text', () => {
    assert.deepEqual(planner.readScenes('["The bell rings", "The letter"]'), [
        { title: 'The bell rings', beat: '' },
        { title: 'The letter', beat: '' }
    ]);
    assert.deepEqual(planner.readScenes(JSON.stringify({
        scenes: [
            { title: 'The bell rings', text: 'She counts the accounts twice.' },
            { title: 'The letter', description: 'The seal is already broken.' }
        ]
    })), [
        { title: 'The bell rings', beat: 'She counts the accounts twice.' },
        { title: 'The letter', beat: 'The seal is already broken.' }
    ]);
});

test('an answer cut before its closing bracket still reads the scenes it finished', () => {
    // The shape a stream leaves behind when the model's room runs out mid-answer:
    // the last object never closes, and the ones before it are whole.
    const scenes = planner.readScenes('{"scenes": [{"title": "The bell rings", "beat": "She counts ' +
        'the accounts twice."}, {"title": "The letter", "beat": "The seal is already');
    assert.deepEqual(scenes, [{ title: 'The bell rings', beat: 'She counts the accounts twice.' }]);
});

test('scenes read out of prose the model wrote around them', () => {
    const scenes = planner.readScenes('Here are the scenes:\n' + JSON.stringify({
        scenes: [{ title: 'The bell rings', beat: 'She counts the accounts twice.' }]
    }) + '\nTell me if you want them shorter.');
    assert.deepEqual(scenes, [{ title: 'The bell rings', beat: 'She counts the accounts twice.' }]);
});

test('junk in place of an answer plans nothing rather than a scene', () => {
    assert.deepEqual(planner.readScenes('I cannot help with that.'), []);
    assert.deepEqual(planner.readScenes(''), []);
    assert.deepEqual(planner.readScenes('{"scenes": "many"}'), []);
});

test('a runaway answer is cut at the cap', () => {
    const many = { scenes: Array.from({ length: planner.MAX_SCENES + 10 }, (unused, index) => ({
        title: `Scene ${index}`, beat: `Beat ${index}`
    })) };
    assert.equal(planner.readScenes(JSON.stringify(many)).length, planner.MAX_SCENES);
});

test('the prompt carries the story bible, the chapter before it and the chapter\'s plan', async () => {
    win.StoryBible = { promptText: async () => 'CAST:\n- Sable, a counter of accounts' };
    const app = { chapters: [] };
    const chapter = { id: 'c1', projectId: 'p1', title: 'The bell rings', scenes: [] };
    const fields = { 'Goal and obstacle': 'She wants the ledger to balance.' };

    const prompt = await planner.buildPrompt(app, chapter, fields);
    const system = prompt[0].content;
    const user = prompt[1].content;

    assert.equal(prompt[0].role, 'system');
    assert.match(system, /JSON alone/);
    assert.match(system, /what the chapter has to do sets the count/);
    assert.doesNotMatch(system, /between three and eight/,
        'the count is the model\'s to decide, with no range to aim at the middle of');
    assert.match(system, /beats listed one to a line, or a braindump in their words/,
        'the plan is the writer\'s own, in whatever shape they left it');
    assert.match(system, /one thing the plan names may take several scenes/);
    assert.match(system, /How many scenes the chapter takes is yours to decide/,
        'and what the plan lists is not the count either');
    assert.match(system, /\{"scenes": \[\{"title"/);
    assert.match(user, /CAST:\n- Sable, a counter of accounts/);
    assert.match(user, /THE CHAPTER'S PLAN:/);
    assert.match(user, /Goal and obstacle: She wants the ledger to balance\./);
    assert.match(user, /Break "The bell rings" into the scenes it is written as\./);
});

test('the shape is asked for again after the question, as the last thing read', async () => {
    win.StoryBible = { promptText: async () => '' };
    const chapter = { id: 'c1', projectId: 'p1', title: 'The bell rings', scenes: [] };

    const prompt = await planner.buildPrompt({ chapters: [] }, chapter, {});
    const shape = win.Instructions.SCENES_SHAPE;
    const user = prompt[prompt.length - 1].content;

    assert.ok(user.endsWith(shape), 'the answer\'s shape closes the message');
    assert.equal(user.split(shape).length - 1, 1, 'and is asked for once there');
    assert.match(prompt[0].content, /JSON alone/, 'the rules still say what the answer is');
});

test('the chapter before this one is carried as its summary and the tail of its prose', async () => {
    win.StoryBible = { promptText: async () => '' };
    const before = { id: 'c0', projectId: 'p1', title: 'Before', order: 0, summary: 'She took the ledger.' };
    const chapter = { id: 'c1', projectId: 'p1', title: 'The bell rings', order: 1, scenes: [] };
    const app = { chapters: [before, chapter] };
    stubDb({
        scenes: [{ id: 's0', projectId: 'p1', chapterId: 'c0', order: 0 }],
        content: { s0: 'The last line of the chapter before this one.' }
    });

    const prompt = await planner.buildPrompt(app, chapter, {});
    const user = prompt[1].content;

    assert.match(user, /THE CHAPTER BEFORE THIS ONE \("Before"\)/);
    assert.match(user, /She took the ledger\./);
    assert.match(user, /THE END OF IT:\nThe last line of the chapter before this one\./);
});

test('a regeneration hands back the writer\'s plan without the previous run\'s beats', async () => {
    win.StoryBible = { promptText: async () => '' };
    const app = { chapters: [] };
    const chapter = { id: 'c1', projectId: 'p1', title: 'The bell rings', scenes: [] };
    const fields = {
        'Goal and obstacle': 'She wants the ledger to balance.',
        Beats: 'She counts the accounts.\nThe seal is broken.'
    };

    const first = await planner.buildPrompt(app, chapter, fields, false);
    const again = await planner.buildPrompt(app, chapter, fields, true);

    assert.match(first[1].content, /She counts the accounts\.\nThe seal is broken\./,
        'the writer\'s own plan goes as they wrote it, with no label or joining of the app\'s');
    assert.doesNotMatch(again[1].content, /She counts the accounts/,
        'the beats of the previous plan would return the same scenes');
    assert.match(again[1].content, /Goal and obstacle: She wants the ledger to balance\./,
        'the rest of the chapter\'s plan still goes');
});

test('a run lands the scenes it was given and writes them back onto the chapter', async () => {
    win.StoryBible = { promptText: async () => '' };
    stubDb();
    const answer = JSON.stringify({ scenes: [
        { title: 'The bell rings', beat: 'She counts the accounts twice.' },
        { title: 'The seal is broken', beat: 'The letter was already opened.' }
    ] });
    let landed = null;
    let updated = null;
    win.Save = { flush: async () => true };
    win.Generation = {
        streamGeneration: async (prompt, onToken) => {
            onToken(answer);
            return answer;
        }
    };
    win.OutlineManager = {
        landScenes: async (app, chapter, plan, options) => {
            landed = { plan, options };
            return { added: plan.length, changed: 0, nextOrder: plan.length };
        },
        settle: async () => { },
        setNotice: () => { }
    };
    global.db.chapters.update = async (id, patch) => { updated = { id, patch }; };
    win.OutlineCsv.povSettings = () => ({ pov: '3rd person limited', tense: 'past' });

    const chapter = { id: 'c1', projectId: 'p1', title: 'First chapter', fields: {}, scenes: [] };
    const app = {
        instanceKey: {}, currentProject: { id: 'p1' }, aiStatus: 'ready',
        chapters: [chapter], chapterScenesBusy: false, scenePlanStatus: '', scenePlanTone: ''
    };

    const message = await planner.run(app, chapter);

    assert.equal(message, 'Planned 2 scenes for "First chapter"');
    assert.deepEqual(landed.plan, [
        { title: 'The bell rings', summary: 'She counts the accounts twice.', scene: null },
        { title: 'The seal is broken', summary: 'The letter was already opened.', scene: null }
    ], 'the beat of each scene is the scene\'s summary');
    assert.equal(landed.options.nextOrder, 0, 'a fresh plan starts the chapter\'s scenes at the top');
    assert.equal(updated.id, 'c1');
    assert.equal(updated.patch.fields.Beats, 'She counts the accounts twice.\nThe letter was already opened.');
    assert.equal(updated.patch.fields.Scenes, 'The bell rings\nThe seal is broken');
    assert.equal(app.chapterScenesBusy, false, 'the button comes back');
    assert.equal(app.scenePlanTone, 'success');
});

test('a chapter that already holds scenes is asked about, and its scenes are replaced', async () => {
    win.StoryBible = { promptText: async () => '' };
    const deleted = stubDb();
    const asked = [];
    win.Save = { flush: async () => true };
    win.Generation = {
        streamGeneration: async (prompt, onToken) => {
            onToken('{"scenes": [{"title": "One turn", "beat": "Only one thing changes."}]}');
        }
    };
    let landed = null;
    win.OutlineManager = {
        landScenes: async (app, chapter, plan, options) => {
            landed = { plan, options };
            return { added: plan.length, changed: 0, nextOrder: plan.length };
        },
        settle: async () => { },
        setNotice: () => { }
    };
    win.confirm = message => { asked.push(message); return true; };

    const held = { id: 'old1', order: 0, title: 'The old scene', wordCount: 1200 };
    const chapter = { id: 'c1', projectId: 'p1', title: 'First chapter', fields: {}, scenes: [held] };
    const app = {
        instanceKey: {}, currentProject: { id: 'p1' }, aiStatus: 'ready',
        chapters: [chapter], chapterScenesBusy: false, scenePlanStatus: '', scenePlanTone: ''
    };

    await planner.run(app, chapter);

    assert.equal(asked.length, 1);
    assert.match(asked[0], /Replace the 1 scene of "First chapter"/);
    assert.match(asked[0], /1,200 words written in them go too/);
    assert.deepEqual(deleted, ['old1'], 'the scenes it held go rather than doubling up');
    assert.equal(landed.options.known.size, 0, 'nothing of the old plan is matched');
});

test('a plan that is turned down writes nothing at all', async () => {
    win.StoryBible = { promptText: async () => '' };
    const deleted = stubDb();
    let streamed = false;
    win.Save = { flush: async () => true };
    win.Generation = { streamGeneration: async () => { streamed = true; } };
    win.confirm = () => false;

    const held = { id: 'old1', order: 0, title: 'The old scene', wordCount: 10 };
    const chapter = { id: 'c1', projectId: 'p1', title: 'First chapter', fields: {}, scenes: [held] };
    const app = {
        instanceKey: {}, currentProject: { id: 'p1' }, aiStatus: 'ready',
        chapters: [chapter], chapterScenesBusy: false, scenePlanStatus: '', scenePlanTone: ''
    };

    const message = await planner.run(app, chapter);

    assert.equal(message, '');
    assert.equal(streamed, false, 'nothing is asked for');
    assert.deepEqual(deleted, []);
    assert.equal(app.chapterScenesBusy, false);
});

test('an answer that names no scene says which way it failed', async () => {
    stubDb();
    const warn = console.warn;
    const failed = console.error;
    // The failure path keeps the answer and the reason in the console, which is
    // what a report of this ends up needing; the test says its own lines instead.
    console.warn = () => {};
    console.error = () => {};
    // The three answers that hold no scenes want three different things done
    // about them, so the writer is told which one they got.
    const cases = [
        ['{"scenes": []}', 'stop', /found nothing in this chapter to plan/],
        ['{"scenes": [{"title": "The bell rings", "beat": "She counts the accounts', 'length',
            /ran out of room before it named the scenes/],
        ['I cannot plan this chapter without more detail.', 'stop',
            /answered with notes rather than scenes/]
    ];
    try {
        for (const [answer, finishReason, expected] of cases) {
            win.Save = { flush: async () => true };
            win.Generation = {
                streamGeneration: async (prompt, onToken) => {
                    onToken(answer);
                    return { finishReason };
                }
            };
            win.OutlineManager = {
                landScenes: async () => ({ added: 0, changed: 0, nextOrder: 0 }),
                settle: async () => { },
                setNotice: () => { }
            };
            const chapter = { id: 'c1', projectId: 'p1', title: 'First chapter', fields: {}, scenes: [] };
            const app = {
                instanceKey: {}, currentProject: { id: 'p1' }, aiStatus: 'ready',
                chapters: [chapter], chapterScenesBusy: false, scenePlanStatus: '', scenePlanTone: ''
            };

            const message = await planner.run(app, chapter);

            assert.equal(message, '', 'a plan that reads no scenes lands none');
            assert.match(app.scenePlanStatus, expected, `for the answer ${JSON.stringify(answer)}`);
            assert.equal(app.scenePlanTone, 'error');
            assert.equal(app.chapterScenesBusy, false, 'the button comes back');
        }
    } finally {
        console.warn = warn;
        console.error = failed;
    }
});

test('with no key the button says so rather than failing quietly', async () => {
    stubDb();
    const chapter = { id: 'c1', projectId: 'p1', title: 'First chapter', fields: {}, scenes: [] };
    const app = {
        instanceKey: {}, currentProject: { id: 'p1' }, aiStatus: 'error',
        chapters: [chapter], chapterScenesBusy: false, scenePlanStatus: '', scenePlanTone: ''
    };

    const message = await planner.run(app, chapter);

    assert.equal(message, '');
    assert.equal(app.scenePlanStatus, 'Add an API key in AI Settings to plan the scenes');
    assert.equal(app.scenePlanTone, 'error');
});
