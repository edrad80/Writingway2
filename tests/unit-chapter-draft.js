// Chapter draft: what a chapter's scenes add up to before the writing starts,
// the length reminder that sizes each scene, and the beat a scene plays.
const assert = require('node:assert/strict');
const { test } = require('node:test');

// The modules are browser IIFEs that hang themselves off `window`, so give them one.
function load() {
    global.window = {};
    require('../src/modules/csv-format.js');
    require('../src/modules/outline-csv.js');
    require('../src/modules/chapter-draft.js');
    const draft = global.window.ChapterDraft;
    delete global.window;
    return draft;
}

const draft = load();

const scene = (id, wordCount, summary = '') => ({ id, title: `Scene ${id}`, summary, wordCount });
const chapter = scenes => ({ id: 'c1', projectId: 'p1', title: 'First chapter', scenes });

test('a chapter of empty scenes is drafted whole, a scene at a time', () => {
    const plan = draft.plan(chapter([scene('a', 0), scene('b', 0), scene('c', 0)]), {});
    assert.equal(plan.total, 3);
    assert.equal(plan.write.length, 3);
    assert.equal(plan.skip.length, 0);
    assert.equal(plan.targetWords, 0, 'no length reminder means no chapter target');
    assert.equal(plan.perSceneWords, draft.SCENE_WORDS);
    assert.equal(plan.estimate, draft.SCENE_WORDS * 3,
        'the estimate is a scene\'s worth for every scene that will be written');
});

test('a scene that already holds prose is left alone', () => {
    const plan = draft.plan(chapter([scene('a', 0), scene('b', 412), scene('c', 0)]), {});
    assert.deepEqual(plan.write.map(item => item.id), ['a', 'c'], 'the empty scenes keep their order');
    assert.deepEqual(plan.skip.map(item => item.id), ['b']);
    assert.equal(plan.total, 3);
    assert.equal(plan.estimate, draft.SCENE_WORDS * 2);
});

test('the length reminder is shared out between the chapter\'s scenes', () => {
    const fields = { 'Length and POV': '~3,500 words, close third, past tense' };
    const plan = draft.plan(chapter([scene('a', 0), scene('b', 0), scene('c', 0), scene('d', 0),
        scene('e', 0), scene('f', 0), scene('g', 0)]), fields);
    assert.equal(plan.targetWords, 3500);
    assert.equal(plan.perSceneWords, 500, '3,500 words across 7 scenes');
    assert.equal(plan.estimate, 3500);
});

test('a reminder with thousands commas and a short chapter read alike', () => {
    const fields = { 'Length and POV': 'Length and POV reminder: ~1,200 words, first person, present tense' };
    const plan = draft.plan(chapter([scene('a', 0), scene('b', 900)]), fields);
    assert.equal(plan.targetWords, 1200);
    assert.equal(plan.perSceneWords, 600, '1,200 words across 2 scenes');
    assert.equal(plan.estimate, 600, 'only the scene without prose is written');
});

test('a reminder that names no length leaves the scenes at a scene\'s worth', () => {
    const plan = draft.plan(chapter([scene('a', 0)]), { 'Length and POV': 'close third, past tense' });
    assert.equal(plan.targetWords, 0);
    assert.equal(plan.perSceneWords, draft.SCENE_WORDS);
});

test('a chapter with no scenes has nothing to draft', () => {
    const plan = draft.plan(chapter([]), { 'Length and POV': '~3,500 words' });
    assert.deepEqual(plan, {
        scenes: [], write: [], skip: [], total: 0,
        targetWords: 0, perSceneWords: 0, estimate: 0
    });
    assert.deepEqual(draft.plan(null, {}), plan, 'and neither has no chapter at all');
});

// A scene the draft stopped short of the end holds prose but is not finished, so
// it is written again rather than counted as done. The writer's own save takes the
// mark off it, and from then on it is left alone like any other written scene.
test('a scene that stopped short is written again rather than counted as done', () => {
    const cut = { ...scene('b', 412), stoppedShort: true };
    const plan = draft.plan(chapter([scene('a', 0), cut, scene('c', 0)]), {});
    assert.deepEqual(plan.write.map(item => item.id), ['a', 'b', 'c'],
        'the scene that stopped short goes back into the run, in its place');
    assert.deepEqual(plan.skip.map(item => item.id), ['b'],
        'and is still a scene that holds prose of its own');
    assert.equal(plan.estimate, draft.SCENE_WORDS * 3,
        'the run is sized for writing it again');
    assert.deepEqual(draft.plan(chapter([{ ...cut, stoppedShort: false }]), {}).write, [],
        'a scene the writer has been in since is left alone');
});

test('a scene plays its own beat, or goes by its title when it has none', () => {
    assert.equal(draft.beatOf({ title: 'The bell rings twice', summary: 'She counts the accounts' }),
        'She counts the accounts');
    assert.equal(draft.beatOf({ title: 'The bell rings twice', summary: '   ' }), 'The bell rings twice');
    assert.equal(draft.beatOf({ title: 'The bell rings twice' }), 'The bell rings twice');
    assert.equal(draft.beatOf(null), '');
});
