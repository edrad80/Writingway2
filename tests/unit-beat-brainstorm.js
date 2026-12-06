// Alternative next moves for a beat: what a run asks for, the cards it reads back
// out of the answer as it arrives, and what clicking one does to the beat box.
const assert = require('node:assert/strict');
const { test } = require('node:test');

// The module is a browser IIFE that hangs itself off `window` and reads `db`, so it
// gets both. They stay in place: the module reads them while it works. The app's own
// wording lives in src/modules/instructions.js, which the prompt is built from.
function load(options = {}) {
    global.window = {
        Generation: { streamGeneration: options.stream || (async () => {}) }
    };
    if (options.storyDetails) global.window.StoryDetails = options.storyDetails;
    global.db = options.db || { content: { get: async () => null } };
    for (const file of ['instructions', 'beat-brainstorm']) {
        const path = require.resolve(`../src/modules/${file}.js`);
        delete require.cache[path];
        require(path);
    }
    return global.window.BeatBrainstorm;
}

const appOf = (over = {}) => ({
    instanceKey: {},
    currentProject: { id: 'p1' },
    currentScene: {
        id: 's1', title: 'First scene', content: 'The wind took the sail.',
        povCharacter: 'Sable', tense: 'past', summary: 'Sable sets out.'
    },
    aiStatus: 'ready',
    beatInput: '',
    showBrainstorm: false,
    brainstormCards: [],
    brainstormBusy: false,
    brainstormStatus: '',
    brainstormTone: '',
    brainstormCount: 5,
    brainstormPrevious: '',
    ...over
});

// One answer, in the shape the app asks for.
const ANSWER = [
    'NAME: She burns the letter',
    'MOVE: Sable holds the letter over the stove and lets it catch. The smoke finds the hole in the roof.',
    '',
    'NAME: The harbour master is waiting',
    'MOVE: He is on the step before she has put her coat on, with the ledger already open.',
    '',
    'NAME: The debt is called in',
    'MOVE: A man she has never met pays for her passage and names the price: one night',
    'of work she cannot refuse.',
    ''
].join('\n');

test('a prompt asks for as many moves as the writer chose, in the shape the strip reads back', () => {
    const brainstorm = load();
    const [system, user] = brainstorm.buildPrompt({
        beat: 'She checks the news.',
        count: 3,
        context: ['SCENE: First scene', 'SYNOPSIS: A heist in the rain.'],
        avoid: []
    });
    assert.match(system.content, /one block of two lines per suggestion/, 'the system prompt fixes the format');
    assert.match(user.content, /propose 3 of them/, 'the count the writer chose is asked for');
    assert.match(user.content, /- Exactly 3 blocks, and no more\./);
    assert.match(user.content, /- a choice the character makes, and what it closes off/,
        'the lines the cards may take are named, so five cards are not one idea in five hats');
    assert.match(user.content, /different line from the list above/,
        'and the model is told to spread the cards across them');
    assert.match(user.content, /NAME: a few words naming the move/);
    assert.match(user.content, /MOVE: one or two sentences saying what happens/);
    assert.match(user.content, /A blank line between one block and the next/,
        'the block shape the strip reads is fixed in the ask');
    assert.match(user.content, /SCENE: First scene/, 'the context the run read goes with it');
    assert.match(user.content, /SYNOPSIS: A heist in the rain\./);
    assert.match(user.content, /THE BEAT THE WRITER HAS PLANNED:\nShe checks the news\./);
    assert.equal(/\n\n\n/.test(user.content), false, 'the parts are single-spaced');
    assert.doesNotMatch(user.content, /ALREADY OFFERED/, 'a first ask has nothing to avoid');

    const again = brainstorm.buildPrompt({
        beat: 'She checks the news.',
        count: 5,
        context: [],
        avoid: [{ label: 'She burns the letter', text: 'Sable holds the letter over the stove.' }]
    });
    assert.match(again[1].content, /propose 5 of them/);
    assert.match(again[1].content, /- Exactly 5 blocks, and no more\./);
    assert.match(again[1].content, /MOVES ALREADY OFFERED/,
        'a second ask carries what the writer has already read');
    assert.match(again[1].content, /- Sable holds the letter over the stove\./);
});

test('only the counts the strip offers are asked for', () => {
    const brainstorm = load();
    assert.deepEqual(brainstorm.COUNTS, [3, 5]);
    assert.equal(brainstorm.DEFAULT_COUNT, 5, 'five cards, since three rarely span the kinds of turn');
    assert.equal(brainstorm.chosenCount(null, 5), 5);
    assert.equal(brainstorm.chosenCount(null, '5'), 5);
    assert.equal(brainstorm.chosenCount(null, 4), 5, 'a number the strip does not offer is not asked for');
    assert.equal(brainstorm.chosenCount(null, 0), 5);
    assert.equal(brainstorm.chosenCount({ brainstormCount: 5 }, undefined), 5, 'the writer\'s saved choice');
    assert.equal(brainstorm.chosenCount({ brainstormCount: 3 }, undefined), 3);
    assert.equal(brainstorm.chosenCount({}, undefined), 5);
});

test('the cards are read out of an answer as it arrives', () => {
    const brainstorm = load();
    const whole = brainstorm.readCards(ANSWER);
    assert.equal(whole.length, 3);
    assert.deepEqual(whole[0], {
        label: 'She burns the letter',
        text: 'Sable holds the letter over the stove and lets it catch. The smoke finds the hole in the roof.'
    });
    assert.equal(whole[2].text,
        'A man she has never met pays for her passage and names the price: one night of work she cannot refuse.',
        'a move wrapped over two lines is read as one');

    // Half an answer gives the cards that are complete, which is what the strip
    // shows while the rest is still arriving.
    const partial = brainstorm.readCards(ANSWER.split('\n').slice(0, 7).join('\n'));
    assert.equal(partial.length, 2, 'the block still being written is not a card yet');
    assert.deepEqual(partial.map(card => card.label), ['She burns the letter', 'The harbour master is waiting']);
    assert.deepEqual(brainstorm.readCards(''), []);
});

test('a block with no move in it is dropped, and one with no name still lands', () => {
    const brainstorm = load();
    const cards = brainstorm.readCards([
        'NAME: A move with no move written yet',
        '',
        'MOVE: She takes the long way home, past the yard where the dogs are.',
        '',
        'NAME: Named but silent',
        ''
    ].join('\n'));
    assert.equal(cards.length, 1);
    assert.equal(cards[0].label, 'Next move', 'a card without a name of its own still has one to show');
    assert.match(cards[0].text, /^She takes the long way home/);
});

test('the model\'s own emphasis and quoting are not part of a card', () => {
    const brainstorm = load();
    const cards = brainstorm.readCards([
        '- **NAME:** "She burns the letter"',
        '- **MOVE:** "Sable holds the letter over the stove"',
        ''
    ].join('\n'));
    assert.deepEqual(cards, [{
        label: 'She burns the letter',
        text: 'Sable holds the letter over the stove'
    }]);
});

test('an answer written as a list is read rather than thrown away', () => {
    const brainstorm = load();
    const listed = brainstorm.readLooseCards([
        'Here are three directions the story could take:',
        '',
        '1. She burns the letter: the proof goes up the chimney.',
        '2. The harbour master arrives with the ledger.',
        '3. The debt is called in by a stranger.',
        '',
        'Let me know if you want more.'
    ].join('\n'));
    assert.equal(listed.length, 3);
    assert.equal(listed[0].label, 'Next move');
    assert.equal(listed[0].text, 'She burns the letter: the proof goes up the chimney.');
    assert.equal(listed.some(card => /Let me know/.test(card.text)), false,
        'the prose around the list is not a card');
    assert.deepEqual(brainstorm.readLooseCards('She could burn the letter.'), [],
        'one line is not a list of moves');
    // The blocks win when the model wrote them, however the answer is dressed.
    assert.equal(brainstorm.cardsOf(ANSWER).length, 3);
    assert.equal(brainstorm.cardsOf(listed.map(card => card.text).map(text => `1. ${text}`).join('\n')).length, 3);
});

test('the most cards the strip will show is capped', () => {
    const brainstorm = load();
    const many = Array.from({ length: 9 }, (value, index) => `NAME: Move ${index}\nMOVE: Something happens.`).join('\n\n');
    assert.equal(brainstorm.readCards(many).length, brainstorm.CARD_LIMIT);
});

test('cards read as text, for a log or a test', () => {
    const brainstorm = load();
    assert.equal(brainstorm.cardsText([]), 'No moves.');
    assert.equal(brainstorm.cardsText([{ label: 'She burns the letter', text: 'The smoke finds the roof.' }]),
        '1. She burns the letter\n   The smoke finds the roof.');
});

test('what a run reads is the scene, the story notes and the end of the prose', async () => {
    const brainstorm = load({
        storyDetails: { values: () => ({ synopsis: 'A heist in the rain.', genre: 'crime' }) }
    });
    const long = 'x'.repeat(brainstorm.PROSE_LIMIT + 500);
    const app = appOf({ currentScene: { id: 's1', title: 'First scene', content: long, povCharacter: 'Sable', tense: 'past' } });
    const read = await brainstorm.readScene(app, 'She checks the news.');
    const context = read.context.join('\n');
    assert.match(context, /SCENE: First scene/);
    assert.match(context, /POINT OF VIEW: Sable, past tense/);
    assert.match(context, /SYNOPSIS: A heist in the rain\./);
    assert.match(context, /GENRE: crime/);
    assert.match(context, /THE PROSE SO FAR/);
    assert.ok(context.length < long.length, 'the prose is read from its end, not whole');
    assert.equal(read.beat, 'She checks the news.');

    // A scene the editor is not holding is read from the database.
    const stored = load({ db: { content: { get: async () => ({ text: 'The row in the database.' }) } } });
    const other = appOf({ currentScene: { id: 's9', title: 'Another scene', content: '' } });
    const readOther = await stored.readScene(other, 'A beat.');
    assert.match(readOther.context.join('\n'), /The row in the database\./);
});

test('a run streams the cards into the strip and says how many arrived', async () => {
    const calls = [];
    const brainstorm = load({
        stream: async (prompt, onToken, app, options) => {
            calls.push({ prompt, app, options });
            for (const piece of ANSWER.match(/[\s\S]{1,40}/g)) onToken(piece);
        }
    });
    const app = appOf({ beatInput: 'She checks the news.' });
    const result = await brainstorm.run(app);
    assert.equal(result, '3 moves for this beat');
    assert.equal(app.brainstormCards.length, 3, 'every card in the answer reached the strip');
    assert.deepEqual(app.brainstormCards.map(card => card.label),
        ['She burns the letter', 'The harbour master is waiting', 'The debt is called in']);
    assert.equal(app.brainstormBusy, false, 'the run is over');
    assert.equal(app.brainstormStatus, '3 moves for this beat');
    assert.equal(app.brainstormTone, 'success');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].options.task, 'writing', 'the writing feature\'s provider writes them');
    assert.equal(calls[0].app, app);
    assert.deepEqual(app.brainstormCards[0].text, brainstorm.readCards(ANSWER)[0].text);
});

test('a second run is asked for different moves than the first', async () => {
    const prompts = [];
    const brainstorm = load({
        stream: async (prompt, onToken) => {
            prompts.push(prompt[1].content);
            onToken(ANSWER);
        }
    });
    const app = appOf({ beatInput: 'She checks the news.' });
    await brainstorm.run(app);
    await brainstorm.run(app);
    assert.equal(prompts.length, 2);
    assert.doesNotMatch(prompts[0], /ALREADY OFFERED/);
    assert.match(prompts[1], /MOVES ALREADY OFFERED/,
        'regenerating says what the writer has already read');
    assert.match(prompts[1], /- Sable holds the letter over the stove/);
    // The count the writer chose goes with it
    app.brainstormCount = 5;
    await brainstorm.run(app);
    assert.match(prompts[2], /propose 5 of them/);
});

test('a run says what is missing rather than sending anything', async () => {
    let sent = 0;
    const brainstorm = load({ stream: async () => { sent += 1; } });

    const noBeat = appOf();
    assert.equal(await brainstorm.run(noBeat), '');
    assert.match(noBeat.brainstormStatus, /Write the beat first/);
    assert.equal(noBeat.brainstormTone, 'error');

    const noAI = appOf({ beatInput: 'She checks the news.', aiStatus: 'loading' });
    assert.equal(await brainstorm.run(noAI), '');
    assert.equal(noAI.brainstormStatus, 'AI is not configured yet');

    const noScene = appOf({ beatInput: 'She checks the news.', currentScene: null });
    assert.equal(await brainstorm.run(noScene), '');

    assert.equal(sent, 0, 'nothing reached the provider');
});

test('an answer with no moves in it fails with something the writer can act on', async () => {
    const brainstorm = load({ stream: async (prompt, onToken) => onToken('I am not able to help with that.') });
    const app = appOf({ beatInput: 'She checks the news.' });
    assert.equal(await brainstorm.run(app), '');
    assert.match(app.brainstormStatus, /held no moves/);
    assert.equal(app.brainstormTone, 'error');
    assert.deepEqual(app.brainstormCards, []);
    assert.equal(app.brainstormBusy, false);
});

test('cancel stops a run and keeps what had already arrived', async () => {
    let began;
    const started = new Promise(resolve => { began = resolve; });
    const brainstorm = load({
        stream: async (prompt, onToken, app, options) => {
            onToken('NAME: She burns the letter\nMOVE: The smoke finds the roof.\n\n');
            began();
            await new Promise(resolve => setTimeout(resolve, 60));
            options.signal.throwIfAborted();
        }
    });
    const app = appOf({ beatInput: 'She checks the news.' });
    const running = brainstorm.run(app);
    await started;
    brainstorm.cancel(app);
    assert.equal(await running, '');
    assert.equal(app.brainstormStatus, 'Cancelled, with 1 move so far');
    assert.equal(app.brainstormTone, 'info');
    assert.equal(app.brainstormCards.length, 1, 'the card that arrived is still there');
    assert.equal(app.brainstormBusy, false);
});

test('a run in flight is not started again by another click', async () => {
    let sent = 0;
    let release;
    let began;
    const started = new Promise(resolve => { began = resolve; });
    const brainstorm = load({
        stream: async (prompt, onToken) => {
            sent += 1;
            onToken(ANSWER);
            began();
            await new Promise(resolve => { release = resolve; });
        }
    });
    const app = appOf({ beatInput: 'She checks the news.' });
    const first = brainstorm.run(app);
    await started;
    const second = await brainstorm.run(app);
    assert.equal(second, '', 'the second click is ignored');
    assert.equal(app.brainstormBusy, true);
    release();
    await first;
    assert.equal(sent, 1);
    assert.equal(app.brainstormBusy, false);
});

test('clicking a card fills the beat box and keeps the beat that was there', () => {
    const brainstorm = load();
    const app = appOf({ beatInput: 'She checks the news.' });
    const looked = [];
    app.schedulePromptSize = () => looked.push('size');
    app.scheduleBeatSuggestions = () => looked.push('suggestions');
    const card = { label: 'She burns the letter', text: 'Sable holds the letter over the stove.' };

    assert.equal(brainstorm.use(app, card), card.text);
    assert.equal(app.beatInput, card.text);
    assert.equal(app.brainstormPrevious, 'She checks the news.', 'the writer\'s own beat is kept');
    assert.equal(brainstorm.isUsed(app, card), true);
    assert.deepEqual(looked, ['size', 'suggestions'], 'the app is asked to look at the beat again');

    // Clicking the same card again does not overwrite what is remembered with it.
    brainstorm.use(app, card);
    assert.equal(app.brainstormPrevious, 'She checks the news.');

    assert.equal(brainstorm.isUsed(app, { text: 'Something else entirely.' }), false);
    assert.equal(brainstorm.restore(app), 'She checks the news.');
    assert.equal(app.beatInput, 'She checks the news.');
    assert.equal(app.brainstormPrevious, '');
    assert.deepEqual(looked, ['size', 'suggestions', 'size', 'suggestions']);
    assert.equal(brainstorm.restore(app), '', 'there is nothing left to put back');
});

test('a card used on an empty beat box has nothing to put back', () => {
    const brainstorm = load();
    const app = appOf();
    brainstorm.use(app, { text: 'Sable holds the letter over the stove.' });
    assert.equal(app.beatInput, 'Sable holds the letter over the stove.');
    assert.equal(app.brainstormPrevious, '');
    assert.equal(brainstorm.restore(app), '');
});
