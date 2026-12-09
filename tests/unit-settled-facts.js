// The facts a chapter has settled: what a reading of a passage is asked for, the
// facts read back out of the answer, what the chapter keeps, and the block the
// prompts of the scenes after it carry.
const assert = require('node:assert/strict');
const { test } = require('node:test');

// The module is a browser IIFE that hangs itself off `window` and reads `db`, so
// it gets both. The app's own wording lives in src/modules/instructions.js, which
// the reading is asked for from.
function load(options = {}) {
    global.window = {
        Generation: { streamGeneration: options.stream || (async () => ({})) }
    };
    global.db = options.db || {
        chapters: { update: options.update || (async () => ({})) }
    };
    for (const file of ['instructions', 'settled-facts']) {
        const path = require.resolve(`../src/modules/${file}.js`);
        delete require.cache[path];
        require(path);
    }
    return global.window.SettledFacts;
}

const appOf = (over = {}) => ({
    instanceKey: {},
    currentProject: { id: 'p1' },
    currentScene: { id: 's1', chapterId: 'c1', title: 'First scene', content: '' },
    chapters: [over.chapter || { id: 'c1', title: 'First chapter' }],
    summaryTargetChapterId: null,
    ...over
});

// A reading that answers with the facts it is given and says what it was sent.
const reader = answer => {
    const calls = [];
    return {
        calls,
        stream: async (prompt, emit, app, options) => {
            calls.push({ prompt, options });
            for (const piece of String(answer).match(/[\s\S]{1,8}/g) || []) emit(piece);
            return { text: answer, truncated: false, stoppedBecause: '' };
        }
    };
};

test('an answer is read back as facts, one per line', () => {
    const facts = load();
    assert.deepEqual(facts.fromAnswer([
        'Here are the facts this passage settles:',
        '- 23:44 the bell rang in the yard',
        '2) twelve accounts were flagged',
        '• the walk to the harbour takes twenty minutes',
        '',
        '  * 23:44 the bell rang in the yard',
        'None of the above',
        ''
    ].join('\n')), [
        '23:44 the bell rang in the yard',
        'twelve accounts were flagged',
        'the walk to the harbour takes twenty minutes'
    ], 'markers, numbering and repeats go, and the line announcing the list is not a fact');
});

test('a passage that settled nothing is read as nothing', () => {
    const facts = load();
    for (const said of ['', 'None.', 'nothing', 'N/A', 'No facts', 'None of the above.', 'nothing of the kind']) {
        assert.deepEqual(facts.fromAnswer(said), [], `${said || 'an empty answer'} gives no facts`);
    }
});

test('a reading is capped, and a fact is capped with it', () => {
    const facts = load();
    const many = facts.fromAnswer(Array.from({ length: 60 }, (_, index) => `fact ${index + 1}`).join('\n'));
    assert.equal(many.length, facts.FACTS_LIMIT, 'the list rides with every later scene, so it has a size');
    const long = facts.fromAnswer(`23:44 ${'x'.repeat(400)}`);
    assert.equal(long[0].length, 200, 'and one fact is as long as a line of prose, not a paragraph');
});

test('what a chapter knows keeps the first wording of a fact', () => {
    const facts = load();
    assert.deepEqual(facts.merge('23:44 the bell rang\n', ['23:44 the bell rang.', ' TWELVE accounts counted']),
        ['23:44 the bell rang', 'TWELVE accounts counted'],
        'a fact already on the list is not kept twice: what it was first settled as is what stands');
    assert.deepEqual(facts.merge('23:44 the bell rang', ['The bell rang at 23:44.']),
        ['23:44 the bell rang', 'The bell rang at 23:44.'],
        'and a fact worded another way is kept beside it rather than guessed at, since the two may be two');
    assert.deepEqual(facts.merge('', ['a', 'b']), ['a', 'b'],
        'a chapter that knew nothing takes what it is given, in order');
});

test('the facts go out under a heading that says what they are for', () => {
    const facts = load();
    assert.equal(facts.block(''), '', 'a chapter that has settled nothing adds nothing to a prompt');
    assert.equal(facts.block('  \n \n'), '', 'and neither does a blank list');
    const block = facts.block('23:44 the bell rang\ntwelve accounts counted');
    assert.match(block, /^WHAT THIS CHAPTER HAS ALREADY SETTLED \(/,
        'the heading names what the list is');
    assert.match(block, /keep to these times, days, counts and distances/,
        'and asks for it to be kept to rather than read as colour');
    assert.ok(block.endsWith('- 23:44 the bell rang\n- twelve accounts counted'),
        'with one fact per line under it');
});

test('the facts of a chapter are found whichever way it was named', () => {
    const facts = load();
    const chapter = { id: 'c1', facts: '23:44 the bell rang' };
    const app = appOf({ chapter });
    assert.equal(facts.factsOf(app, chapter), facts.block('23:44 the bell rang'), 'the chapter named');
    assert.equal(facts.factsOf(app), facts.block('23:44 the bell rang'), 'the scene\'s own chapter');
    assert.equal(facts.factsOf({ ...app, currentScene: null, summaryTargetChapterId: 'c1' }),
        facts.block('23:44 the bell rang'), 'or the chapter the panel has open');
    assert.equal(facts.factsOf({ ...app, currentScene: null, chapters: [] }), '',
        'and a caller with no chapter gets no block');
    assert.equal(facts.total(chapter), 1, 'and the panel can count them');
});

test('a reading is asked for the passage, and told what is already settled', () => {
    const facts = load();
    const [system, user] = facts.buildPrompt('The bell rang at 23:44.', '23:31 the hand wrote the first line');
    assert.equal(system.role, 'system');
    assert.match(system.content, /careful story editor/);
    assert.match(user.content, /clock times, days and dates, counts/,
        'the things a story settles without meaning to are named');
    assert.match(user.content, /one fact per line/, 'and the shape of the answer is asked for');
    assert.match(user.content, /The bell rang at 23:44\.$/, 'the passage is the end of what is sent');
    assert.match(user.content, /- 23:31 the hand wrote the first line/,
        'what the chapter already settled is given, so it is not read twice');
    assert.ok(!facts.buildPrompt('A passage with nothing settled yet.').join('\n').includes('already settled'),
        'and a chapter that has settled nothing says nothing about it');
});

test('a long chapter is read from its end, where the scene about to be written is', () => {
    const facts = load();
    const [, user] = facts.buildPrompt(`${'x'.repeat(30000)}the last line of the chapter`);
    assert.ok(user.content.includes('the last line of the chapter'), 'the tail of a long passage is read');
    assert.ok(user.content.length < 21000, 'and the reading is not given the whole chapter');
});

test('keeping the writer\'s own list is what the chapter holds', async () => {
    const saved = [];
    const chapter = { id: 'c1', title: 'First chapter', facts: '23:44 the bell rang' };
    const app = appOf({ chapter });
    const facts = load({ update: async (id, patch) => { saved.push({ id, patch }); return patch; } });

    assert.equal(await facts.save(app, chapter, '23:41 the bell rang\n\ntwelve accounts counted\n'),
        '23:41 the bell rang\ntwelve accounts counted',
        'what is kept is the list as the writer left it');
    assert.equal(chapter.facts, '23:41 the bell rang\ntwelve accounts counted', 'the chapter the app holds');
    assert.equal(app.chapters[0].facts, '23:41 the bell rang\ntwelve accounts counted',
        'and the row the panel reads');
    assert.equal(saved.length, 1, 'and it is written to the chapter record the way a save is');
    assert.equal(saved[0].id, 'c1');
    assert.equal(saved[0].patch.facts, '23:41 the bell rang\ntwelve accounts counted');
});

test('what a scene settled is read out of its prose and kept', async () => {
    const spelled = reader('23:44 the bell rang\ntwelve accounts counted');
    const chapter = { id: 'c1', title: 'First chapter', facts: '23:31 the hand wrote the first line' };
    const app = appOf({ chapter });
    const facts = load({ stream: spelled.stream, update: async () => ({}) });

    const kept = await facts.read(app, chapter, 'The bell rang at 23:44.');
    assert.equal(spelled.calls.length, 1, 'one reading per scene');
    assert.equal(spelled.calls[0].options.task, 'summary',
        'asked for through the Summaries feature, since it is the same kind of pass over prose');
    assert.ok(spelled.calls[0].prompt[1].content.includes('The bell rang at 23:44.'),
        'of the prose the scene settled');
    assert.deepEqual(kept.split('\n'), [
        '23:31 the hand wrote the first line', '23:44 the bell rang', 'twelve accounts counted'
    ], 'and what it found is added to what the chapter already knew');
    assert.equal(chapter.facts, kept, 'the chapter carries the list');
});

test('a reading that fails or says nothing costs the chapter nothing', async () => {
    const chapter = { id: 'c1', facts: '23:44 the bell rang' };
    const app = appOf({ chapter });
    const quiet = load({ stream: reader('').stream, update: async () => ({}) });
    assert.equal(await quiet.read(app, chapter, 'A passage that settles nothing.'),
        '23:44 the bell rang', 'an answer with no facts leaves the list as it was');

    const broken = load({
        stream: async () => { throw new Error('the provider said no'); },
        update: async () => ({})
    });
    assert.equal(await broken.read(app, chapter, 'A passage.'),
        '23:44 the bell rang', 'and a reading that fails leaves it as it was too');
    assert.equal(await broken.read(app, chapter, ''), '23:44 the bell rang',
        'a scene with no prose is not read at all');
});
