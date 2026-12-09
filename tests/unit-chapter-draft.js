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

// The room a scene is given: the share of the chapter the outline's own length
// reminder divides between its scenes, and the dial beside the Draft button, which
// gives every scene more than that share when they keep stopping short of their end.
test('a scene\'s room is the outline\'s share of the chapter, or more at the dial', () => {
    assert.deepEqual(draft.ROOM_SCALES, [1, 1.5, 2, 3], 'the shares the dial offers');
    assert.equal(draft.sceneRoom(583, 1), 583, 'the share the outline asks for, to the word');
    assert.equal(draft.sceneRoom(583, 1.5), 875, 'and more of it, rounded to a word');
    assert.equal(draft.sceneRoom(583, 3), 1749);
    assert.equal(draft.roomScale('2'), 2, 'what the control reads back is one of the shares');
    assert.equal(draft.roomScale(4), 1, 'and anything the dial does not offer is the outline\'s share');
    assert.equal(draft.roomScale('lots'), 1);
    assert.equal(draft.roomScale(undefined), 1);
    assert.equal(draft.roomScale(null), 1, 'a dial of nothing is a share of one');

    // Two tokens a word is the room that comes with those words: six hundred of
    // them at the least, and eight thousand at the most, since a scene that long
    // is not one scene.
    assert.deepEqual(
        [draft.tokenBudget(100), draft.tokenBudget(583), draft.tokenBudget(5000)],
        [600, 1166, 8000]);
    assert.deepEqual(
        [1, 1.5, 2, 3].map(scale => draft.tokenBudget(draft.sceneRoom(583, scale))),
        [1166, 1750, 2332, 3498], 'and the room follows the dial');
});

// A scene that runs out of the room it was given is written again with twice as
// much rather than left half written, so the rooms it is written in are the dial's
// room and the doublings of it, in the order they are tried. The ladder stops where
// the app has nothing more to give, which is where the app's ceiling on a single
// answer is what binds, and the writer is told when a scene has had all of it.
test('a scene that runs out of room is written again with twice as much', () => {
    assert.deepEqual(draft.roomRounds(583, 1), [
        { words: 583, tokens: 1166 },
        { words: 1166, tokens: 2332 },
        { words: 2332, tokens: 4664 }
    ], 'the share the outline asks for, then twice the room, then twice that again');

    // Three tries is where the app stops spending the writer's tokens on one beat,
    // so a room that could still be doubled ends there rather than being written
    // all night.
    assert.deepEqual(draft.roomRounds(583, 3).map(room => room.tokens), [3498, 6996, 8000],
        'a room at the dial\'s largest share is doubled twice, and the last try is the ceiling');

    // A room already at the ceiling has nothing more to be given, so there is no
    // second try to make.
    assert.deepEqual(draft.roomRounds(3000, 1), [
        { words: 3000, tokens: 6000 },
        { words: 4000, tokens: 8000 }
    ], 'a room too big to double ends at the ceiling on a single answer');
    assert.deepEqual(draft.roomRounds(5000, 1), [{ words: 5000, tokens: 8000 }],
        'and a room already at the ceiling is written in as it stands');

    // The room is said in the words its tokens hold, as tokenBudget says them.
    for (const room of [...draft.roomRounds(583, 1), ...draft.roomRounds(3000, 1), ...draft.roomRounds(100, 1)]) {
        assert.equal(draft.tokenBudget(room.words), room.tokens, `${room.words} words is the room it says`);
    }
    assert.deepEqual(draft.roomRounds(100, 1).map(room => room.words), [100, 600, 1200],
        'a scene whose share is tiny grows by the room the app hands a scene at the least');
});

// A scene the model spent the whole of its room thinking in wrote nothing at all, and
// that is the room the app gave it rather than anything the writer did: the scene is
// written again in the next of them. Every other way an answer comes back empty — a
// model that refused the request, one that sent nothing back, and any failure with no
// reason on it at all, such as the provider being unreachable — is not a room to
// raise, and is asked once rather than three times. See noProseReason in
// src/generation.js.
test('only an answer that ran out of the room it was given is written again in a bigger one', () => {
    for (const reason of ['room', 'thinking']) {
        assert.equal(draft.ranOutOfRoom({ reason }), true, `"${reason}" is the room the answer was given`);
    }
    for (const reason of ['refusal', 'silent']) {
        assert.equal(draft.ranOutOfRoom({ reason }), false, `"${reason}" is not a room to raise`);
    }
    assert.equal(draft.ranOutOfRoom(new Error('Failed to fetch')), false,
        'and a failure that names no reason names no room the app can give');
    assert.equal(draft.ranOutOfRoom(null), false, 'nor does there being no failure at all');
});
