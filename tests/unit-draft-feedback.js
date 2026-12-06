// Feedback on a draft: what the panel asks for, the notes it reads back out of the
// answer as it arrives, the prose it reads, and what the status line says.
const assert = require('node:assert/strict');
const { test } = require('node:test');

// The module is a browser IIFE that hangs itself off `window` and reads `db`, so it
// gets both. They stay in place: the module reads them while it works. The app's own
// wording lives in src/modules/instructions.js, which the prompt is built from.
function load(options = {}) {
    global.window = {
        Save: { flush: options.flush || (async () => {}) },
        Generation: { streamGeneration: options.stream || (async () => {}) }
    };
    if (options.storyBible) global.window.StoryBible = options.storyBible;
    global.db = options.db || {};
    for (const file of ['instructions', 'draft-feedback']) {
        const path = require.resolve(`../src/modules/${file}.js`);
        delete require.cache[path];
        require(path);
    }
    return global.window.DraftFeedback;
}

const sceneRow = (id, over = {}) => ({ id, chapterId: 'c1', order: 0, title: `Scene ${id}`, ...over });

const dbOf = (scenes, content = {}) => ({
    scenes: { where: () => ({ equals: () => ({ toArray: async () => scenes }) }) },
    content: { get: async id => content[id] || null }
});

const appOf = (over = {}) => ({
    instanceKey: {},
    currentProject: { id: 'p1' },
    currentScene: {
        id: 's1', title: 'First scene', chapterId: 'c1', content: 'The wind took the sail.',
        povCharacter: 'Sable', tense: 'past', summary: 'Sable sets out.'
    },
    chapters: [{ id: 'c1', title: 'First chapter' }],
    aiStatus: 'ready',
    feedbackScope: 'scene',
    feedbackAspects: ['pacing', 'continuity'],
    feedbackNote: '',
    feedbackNotes: [],
    feedbackBusy: false,
    feedbackStatus: '',
    feedbackTone: '',
    feedbackSource: '',
    feedbackTruncated: false,
    feedbackCharacters: 0,
    feedbackPreviewText: '',
    ...over
});

// One answer, in the shape the app asks for.
const ANSWER = [
    'ASPECT: Pacing',
    'QUOTE: he crossed the yard in three steps',
    'NOTE: The crossing takes a paragraph of thinking with it. Give the yard a moment.',
    '',
    'ASPECT: Continuity',
    'QUOTE: the brass key was in her pocket',
    'NOTE: The key was left on the table two scenes ago.',
    ''
].join('\n');

const fresh = () => load();

test('a prompt asks for the chosen things, in the shape the panel reads back', () => {
    const feedback = fresh();
    const prompt = feedback.buildPrompt({
        aspectIds: ['pacing', 'continuity'],
        context: ['SCENE: "First scene"'],
        draft: 'The wind took the sail.'
    });
    const [system, user] = prompt;
    assert.equal(system.role, 'system');
    assert.match(system.content, /fiction editor/);
    assert.match(system.content, /never a rewrite of the draft/);

    assert.equal(user.role, 'user');
    assert.match(user.content, /- Pacing: where the draft hurries past/);
    assert.match(user.content, /- Continuity: where a fact, a name/);
    assert.ok(!user.content.includes('Dialogue'), 'nothing is asked for that was not chosen');
    assert.match(user.content, /ASPECT: Pacing/, 'the first chosen thing is the example block');
    assert.match(user.content, new RegExp(`no more than ${feedback.NOTE_LIMIT} notes`));
    assert.match(user.content, /SCENE: "First scene"/);
    assert.ok(user.content.trimEnd().endsWith('The wind took the sail.'), 'the draft comes last');
});

test('the notes are read out of an answer, one block at a time', () => {
    const feedback = fresh();
    const notes = feedback.readNotes(ANSWER);
    assert.deepEqual(notes, [
        {
            aspect: 'pacing', label: 'Pacing', quote: 'he crossed the yard in three steps',
            note: 'The crossing takes a paragraph of thinking with it. Give the yard a moment.'
        },
        {
            aspect: 'continuity', label: 'Continuity', quote: 'the brass key was in her pocket',
            note: 'The key was left on the table two scenes ago.'
        }
    ]);
});

test('a half-written answer gives the notes that are already whole', () => {
    const feedback = fresh();
    const first = ANSWER.indexOf('ASPECT: Continuity');
    assert.equal(feedback.readNotes(ANSWER.slice(0, first)).length, 1,
        'the answer so far holds one complete note');
    const half = feedback.readNotes(ANSWER.slice(0, ANSWER.indexOf('Continuity')));
    assert.deepEqual(half.map(note => note.label), ['Pacing'],
        'a note that is still arriving is shown as far as it has got');
    assert.equal(half[0].quote, 'he crossed the yard in three steps');
});

test('the model\'s own markup, its quotes and its empty blocks are dealt with', () => {
    const feedback = fresh();
    const notes = feedback.readNotes([
        '**ASPECT: Pacing**',
        '**QUOTE:** "he crossed the yard"',
        '**NOTE:** It reads fast.',
        'And two things happen at once, which the next line should keep.',
        '',
        '- ASPECT: Voice and tense',
        '- QUOTE: `she had gone`',
        '- NOTE: Past perfect in a past-tense scene.',
        '',
        'ASPECT: Whimsy',
        'QUOTE: the bell',
        'NOTE: Not on the checklist, but it was found.',
        '',
        'I hope this helps!'
    ].join('\n'));
    assert.equal(notes.length, 3);
    assert.equal(notes[0].quote, 'he crossed the yard', 'the quotation marks are not part of the quote');
    assert.equal(notes[0].note, 'It reads fast. And two things happen at once, which the next line should keep.',
        'a wrapped note is joined back into one line');
    assert.equal(notes[1].label, 'Voice and tense', 'a known aspect keeps its label');
    assert.equal(notes[1].quote, 'she had gone', 'backticks are markup, not prose');
    assert.equal(notes[2].aspect, 'whimsy', 'an aspect off the checklist still names its note');
    assert.equal(notes[2].label, 'Whimsy');
});

test('a block with nothing in it is dropped, and the notes stop at the limit', () => {
    const feedback = fresh();
    assert.deepEqual(feedback.readNotes('ASPECT: Pacing\nQUOTE:\nNOTE:'), []);
    assert.deepEqual(feedback.readNotes(''), []);
    assert.deepEqual(feedback.readNotes('Nothing to report.'), [], 'prose that is not a note is not a note');
    const many = [];
    for (let index = 0; index < feedback.NOTE_LIMIT + 4; index += 1) {
        many.push(`ASPECT: Pacing\nQUOTE: line ${index}\nNOTE: note ${index}`);
    }
    assert.equal(feedback.readNotes(many.join('\n\n')).length, feedback.NOTE_LIMIT);
});

test('the notes copy as one piece of text, with the quote indented under its aspect', () => {
    const feedback = fresh();
    const body = feedback.notesText(feedback.readNotes(ANSWER), {
        label: '"First scene"', truncated: true, characters: 41200
    });
    assert.equal(body, [
        'Draft feedback on "First scene" — 2 notes',
        '',
        'Pacing',
        '  "he crossed the yard in three steps"',
        '  The crossing takes a paragraph of thinking with it. Give the yard a moment.',
        '',
        'Continuity',
        '  "the brass key was in her pocket"',
        '  The key was left on the table two scenes ago.',
        '',
        'Only the first 30,000 characters of 41,200 were read.'
    ].join('\n'));
    assert.equal(feedback.notesText([], { label: '"First scene"' }),
        'Draft feedback on "First scene" — 0 notes\n\nNo notes.');
});

test('the panel says what a run would read before it starts', () => {
    const feedback = fresh();
    assert.equal(feedback.previewText({ label: '"First scene"', words: 1240, characters: 6000 }),
        'Reading 1,240 words in "First scene"');
    assert.equal(feedback.previewText({ label: '"First scene"', words: 1, characters: 5 }),
        'Reading 1 word in "First scene"');
    assert.equal(feedback.previewText({ label: '"First chapter"', words: 9000, characters: 41200,
        truncated: true }), 'Reading the first 30,000 characters of 41,200 in "First chapter"');
    assert.equal(feedback.previewText({ label: '"First scene"', words: 0, characters: 0 }),
        'There is no prose here to read yet.');
});

test('the scene on screen is read from the editor, the chapter from its scenes in order', async () => {
    const feedback = load({
        db: dbOf([
            sceneRow('s1', { order: 0, title: 'First scene' }),
            sceneRow('s2', { order: 1, title: 'Second scene' }),
            sceneRow('s3', { order: 2, title: 'Empty scene' })
        ], {
            s1: { text: 'Saved prose.' },
            s2: { text: 'The fight at the harbour mouth.' },
            s3: { text: '   ' }
        })
    });

    const scene = await feedback.readDraft(appOf(), 'scene');
    assert.equal(scene.text, 'The wind took the sail.',
        'the open scene is read where the writer is typing, not from the last save');
    assert.equal(scene.label, '"First scene"');
    assert.deepEqual(scene.context, ['SCENE: First scene', 'POINT OF VIEW: Sable, past tense',
        'SCENE SUMMARY: Sable sets out.']);
    assert.equal(scene.words, 5);
    assert.equal(scene.truncated, false);

    const chapter = await feedback.readDraft(appOf(), 'chapter');
    assert.equal(chapter.text, 'The wind took the sail.\n\nThe fight at the harbour mouth.',
        'the chapter is its scenes in order, with the open scene read from the editor');
    assert.equal(chapter.label, '"First chapter"');
    assert.equal(chapter.scenes, 2, 'a scene with no prose is not part of the reading');
    assert.deepEqual(chapter.context, ['CHAPTER: First chapter',
        'SCENES IN ORDER:\n- First scene\n- Second scene\n- Empty scene']);

    // The story notes go with the draft: a continuity note may need to lean on them.
    window.StoryDetails = { values: () => ({ synopsis: 'A harbour pilot who cannot swim.' }) };
    const withStory = await feedback.readDraft(appOf(), 'scene');
    assert.equal(withStory.context[withStory.context.length - 1],
        'STORY SYNOPSIS: A harbour pilot who cannot swim.');
    assert.match((await feedback.readDraft(appOf(), 'chapter')).context.join('\n'), /STORY SYNOPSIS:/);
    delete window.StoryDetails;
});

test('a draft is read against the story bible: the cast, the world and the plan', async () => {
    const bible = 'THE STORY BIBLE (what this story has already settled: keep these names and ' +
        'facts, and do not contradict them):\nCAST:\n- Sable Marr — a harbour pilot who cannot swim.';
    const asked = [];
    const streamed = [];
    const feedback = load({
        db: dbOf([]),
        stream: async prompt => { streamed.push(prompt); },
        storyBible: {
            promptText: async (app, options) => { asked.push({ app, options }); return bible; }
        }
    });

    const scene = await feedback.readDraft(appOf(), 'scene');
    assert.equal(scene.context[scene.context.length - 1], bible,
        'the bible goes with the draft, so a note can lean on the story as it stands');
    assert.equal(asked[0].app.currentScene.id, 's1', 'the read hands the bible module the app it is reading for');

    // The writer's own note stays last, closest to the draft it is about.
    const noted = await feedback.readDraft(
        appOf({ feedbackNote: 'The silence is meant to be awkward.' }), 'scene');
    assert.equal(noted.context[noted.context.length - 1], 'WHAT THE WRITER WAS TRYING FOR ' +
        '(their own words, not part of the draft): The silence is meant to be awkward.');
    assert.ok(noted.context.indexOf(bible) === noted.context.length - 2, 'and the bible comes before it');

    // A chapter is read the same way, in one read of its own.
    await feedback.readDraft(appOf(), 'chapter');
    assert.equal(asked.length, 3, 'each read reads the bible once');

    // And it is in the prompt that goes out, between where the draft is from and
    // the draft itself.
    const app = appOf();
    await feedback.run(app);
    const user = streamed[streamed.length - 1][1].content;
    assert.ok(user.includes(bible), 'the bible is sent with the read');
    assert.ok(user.indexOf(bible) > user.indexOf('SCENE: First scene'), 'after the scene it belongs to');
    assert.ok(user.indexOf(bible) < user.indexOf('DRAFT:'), 'and before the draft the notes are about');
});

test('a bible that cannot be read leaves the read exactly as it was', async () => {
    const feedback = load({
        db: dbOf([]),
        storyBible: { promptText: async () => { throw new Error('the compendium is not there'); } }
    });
    assert.deepEqual((await feedback.readDraft(appOf(), 'scene')).context,
        ['SCENE: First scene', 'POINT OF VIEW: Sable, past tense', 'SCENE SUMMARY: Sable sets out.']);
});

test('a draft longer than the limit is read up to the limit, and says so', async () => {
    const feedback = load({ db: dbOf([]) });
    const long = Array(1000).fill('the wind took the sail and the bell rang').join(' ');
    const read = await feedback.readDraft(appOf({
        currentScene: { id: 's1', title: 'First scene', chapterId: 'c1', content: long }
    }), 'scene');
    assert.equal(read.characters, long.length, 'the whole draft is measured');
    assert.equal(read.text.length, feedback.CHAR_LIMIT, 'and the first part of it is read');
    assert.equal(read.truncated, true);
    assert.equal(feedback.previewText(read),
        `Reading the first 30,000 characters of ${long.length.toLocaleString('en-US')} in "First scene"`);
});

test('with nothing to read, or nowhere to read it, the panel offers nothing', async () => {
    const feedback = load({ db: dbOf([]) });
    assert.deepEqual(await feedback.readDraft(appOf({ currentScene: null }), 'scene'),
        { label: '', text: '', context: [], characters: 0, words: 0, truncated: false, scenes: 0 });
    assert.deepEqual(await feedback.readDraft(appOf({ currentProject: null }), 'chapter'),
        { label: '', text: '', context: [], characters: 0, words: 0, truncated: false, scenes: 0 });
});

test('reading a draft streams its notes in as they arrive', async () => {
    const streamed = [];
    const feedback = load({
        stream: async (prompt, onToken, app, options) => {
            streamed.push({ prompt, task: options.task, signal: options.signal });
            for (const token of ['ASPECT: Pacing\nQUOTE: he crossed the yard\n', 'NOTE: It reads fast.\n\n', ANSWER.slice(ANSWER.indexOf('ASPECT: Continuity'))]) {
                onToken(token);
            }
        }
    });
    const app = appOf();
    const message = await feedback.run(app);
    assert.equal(message, '2 notes on "First scene"');
    assert.equal(app.feedbackNotes.length, 2);
    assert.equal(app.feedbackBusy, false, 'the panel is free again once the read ends');
    assert.equal(app.feedbackStatus, '2 notes on "First scene"');
    assert.equal(app.feedbackTone, 'success');
    assert.equal(app.feedbackSource, '"First scene"');
    assert.equal(app.feedbackPreviewText, 'Reading 5 words in "First scene"');
    assert.equal(streamed.length, 1);
    assert.equal(streamed[0].task, 'feedback', 'the read uses the feedback feature\'s provider and model');
    assert.match(streamed[0].prompt[1].content, /The wind took the sail\./);
    assert.match(streamed[0].prompt[1].content, /- Pacing:/);
    assert.ok(!streamed[0].prompt[1].content.includes('- Dialogue:'), 'only the chosen things are looked for');
});

test('a read with nothing to look for, no prose, or no AI does not go out', async () => {
    let calls = 0;
    const feedback = load({ db: dbOf([]), stream: async () => { calls += 1; } });

    const bare = appOf({ feedbackAspects: [] });
    assert.equal(await feedback.run(bare), '');
    assert.equal(bare.feedbackStatus, 'Choose at least one thing to look for.');
    assert.equal(bare.feedbackTone, 'error');

    const blank = appOf({ currentScene: { id: 's1', title: 'First scene', chapterId: 'c1', content: '  ' } });
    assert.equal(await feedback.run(blank), '');
    assert.equal(blank.feedbackStatus, 'This scene has no prose yet.');

    const emptyChapter = appOf({
        feedbackScope: 'chapter',
        currentScene: { id: 's1', title: 'First scene', chapterId: 'c1', content: '' }
    });
    assert.equal(await feedback.run(emptyChapter), '');
    assert.equal(emptyChapter.feedbackStatus, 'There is no prose in this chapter yet.',
        'a chapter whose scenes hold no prose has nothing to read either');

    const offline = appOf({ aiStatus: 'offline' });
    assert.equal(await feedback.run(offline), '');
    assert.equal(offline.feedbackStatus, 'AI is not configured yet');
    assert.equal(calls, 0, 'none of these reached the provider');
});

test('an answer with no notes in it is reported rather than shown', async () => {
    const feedback = load({ stream: async (_prompt, onToken) => { onToken('Pacing looks good throughout.\n'); } });
    const app = appOf();
    assert.equal(await feedback.run(app), '');
    assert.equal(app.feedbackNotes.length, 0);
    assert.match(app.feedbackStatus, /held no notes/);
    assert.equal(app.feedbackTone, 'error');
    assert.equal(app.feedbackBusy, false);
});

test('cancelling a read stops it and keeps what it had', async () => {
    let started = null;
    const feedback = load({
        stream: async (prompt, onToken, app, options) => {
            onToken('ASPECT: Pacing\nQUOTE: he crossed the yard\nNOTE: It reads fast.\n');
            started = options.signal;
            await new Promise((resolve, reject) => {
                options.signal.addEventListener('abort', () => reject(Object.assign(
                    new Error('Aborted'), { name: 'AbortError' })));
                setTimeout(resolve, 50);
            });
        }
    });
    const app = appOf();
    const running = feedback.run(app);
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(app.feedbackBusy, true);
    feedback.cancel(app);
    assert.equal(started.aborted, true);
    await running;
    assert.equal(app.feedbackBusy, false);
    assert.equal(app.feedbackStatus, 'Cancelled, with 1 note so far');
    assert.equal(app.feedbackTone, 'info');
    assert.equal(app.feedbackNotes.length, 1, 'the note that arrived is still there to read');
});

test('the checklist starts with everything on, and is what the writer chose after that', () => {
    const feedback = fresh();
    assert.deepEqual(feedback.allAspects(),
        ['pacing', 'pov', 'continuity', 'voice', 'dialogue', 'clarity', 'opening', 'tension'],
        'the two reader lenses are on the checklist with the rest');
    const chosen = appOf({ feedbackAspects: ['dialogue'] });
    const prompt = feedback.buildPrompt({ aspectIds: chosen.feedbackAspects, draft: 'prose' });
    assert.match(prompt[1].content, /- Dialogue:/);
    assert.ok(!prompt[1].content.includes('- Pacing:'));
});

test('a pass is a set of things to look for, taken in one click', () => {
    const feedback = fresh();
    assert.deepEqual(feedback.PASSES.map(item => item.id), ['all', 'line', 'dialogue', 'copy', 'reader']);
    for (const pass of feedback.PASSES) {
        assert.ok(pass.hint, `${pass.id} says what it covers`);
    }
    assert.deepEqual(feedback.passAspects('line'), ['pacing', 'clarity', 'voice']);
    assert.deepEqual(feedback.passAspects('reader'), ['opening', 'tension'],
        'the reader lens is what someone reading without the notes would notice');
    assert.deepEqual(feedback.passAspects('all'), feedback.allAspects());
    assert.deepEqual(feedback.passAspects('gone'), [], 'an unknown pass asks for nothing');

    // A pass reads as on only while the checklist matches it exactly.
    assert.equal(feedback.passOn('line', ['voice', 'pacing', 'clarity']), true);
    assert.equal(feedback.passOn('line', ['pacing', 'clarity']), false);
    assert.equal(feedback.passOn('reader', ['opening', 'tension']), true);

    // The prompt a pass builds asks for exactly its own aspects.
    const prompt = feedback.buildPrompt({ aspectIds: feedback.passAspects('copy'), draft: 'prose' });
    assert.match(prompt[1].content, /- Continuity:/);
    assert.match(prompt[1].content, /- Clarity:/);
    assert.ok(!prompt[1].content.includes('- Dialogue:'));
});

test('what the writer was trying for rides with the read, and is judged against', async () => {
    const feedback = fresh();
    const app = appOf({ feedbackNote: '  The silence is meant to be awkward, not tense.  ' });
    const read = await feedback.readDraft(app, 'scene');
    assert.match(read.context.join('\n'),
        /WHAT THE WRITER WAS TRYING FOR \(their own words, not part of the draft\): The silence is meant to be awkward, not tense\./,
        'their words are labelled as theirs, so the model does not review them as prose');

    const withNote = feedback.buildPrompt({ aspectIds: ['pacing'], draft: 'prose', triedFor: 'a quiet scene' });
    assert.match(withNote[1].content, /Judge the draft against that/,
        'a note the writer made changes what counts as a mistake');
    const without = feedback.buildPrompt({ aspectIds: ['pacing'], draft: 'prose' });
    assert.ok(!without[1].content.includes('Judge the draft against that'),
        'with nothing said, there is nothing to judge against');
});

test('a note longer than the limit is cut, and a blank one is left out', async () => {
    const feedback = fresh();
    const read = await feedback.readDraft(appOf({ feedbackNote: 'x'.repeat(900) }), 'scene');
    const line = read.context.find(part => part.startsWith('WHAT THE WRITER'));
    assert.ok(line.length < 700 && line.endsWith('…'), 'the note is trimmed rather than sent whole');

    const blank = await feedback.readDraft(appOf({ feedbackNote: '   ' }), 'scene');
    assert.equal(blank.context.some(part => part.startsWith('WHAT THE WRITER')), false,
        'a blank note adds nothing');
});
