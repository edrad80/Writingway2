// What a prompt costs and what may be given up to fit the budget: the estimate
// itself, the per-part report, and the order context is dropped in.
const assert = require('node:assert/strict');
const { test } = require('node:test');

// The modules are browser IIFEs that hang themselves off `window`, so give them one.
function load() {
    global.window = {};
    require('../src/modules/context-budget.js');
    const budget = global.window.ContextBudget;
    delete global.window;
    return budget;
}

const budget = load();

// A part of a prompt of a known size: four characters make a token here.
const part = (label, tokens, trimmable = false) => ({
    label, role: trimmable ? 'user' : 'system', trimmable, text: 'x'.repeat(tokens * 4)
});

// The parts of a prompt as buildPrompt orders them, at a known size each.
const promptOf = ({ system = 100, scene = 0, chapter = 0, prose = 0, story = 0, compendium = 0,
    previous = 0, beat = 100 } = {}) => [
    part('System prompt', system),
    part('Current scene', scene),
    part('The chapter so far', chapter, true),
    part('Prose prompt', prose),
    part('Story details', story),
    part('Compendium references', compendium, true),
    part('Previous scenes', previous, true),
    part('The beat', beat)
].filter(block => block.text.length);

test('a token is about four characters of prose', () => {
    assert.equal(budget.CHARS_PER_TOKEN, 4);
    assert.equal(budget.estimateTokens(''), 0);
    assert.equal(budget.estimateTokens(null), 0, 'nothing costs nothing');
    assert.equal(budget.estimateTokens(undefined), 0);
    assert.equal(budget.estimateTokens('abcd'), 1);
    assert.equal(budget.estimateTokens('abcde'), 2, 'a part token is counted up');
    assert.equal(budget.estimateTokens('x'.repeat(4000)), 1000);
});

test('a prompt that fits is reported part by part', () => {
    const numbers = budget.report(promptOf({ system: 100, scene: 200, chapter: 300, beat: 50 }), 1000);
    assert.equal(numbers.limit, 1000);
    assert.equal(numbers.rawTokens, 650);
    assert.equal(numbers.tokens, 650, 'everything is sent');
    assert.equal(numbers.fits, true);
    assert.equal(numbers.trimmed, false);
    assert.deepEqual(numbers.dropped, []);
    const chapter = numbers.blocks.find(block => block.label === 'The chapter so far');
    assert.equal(chapter.characters, 1200, 'a part is measured by its own text');
    assert.equal(chapter.words, 1);
    assert.equal(chapter.tokens, 300);
    assert.ok(Math.abs(chapter.share - 300 / 650) < 1e-9, 'each part says its share of the whole');
    assert.equal(numbers.blocks.find(block => block.label === 'The beat').included, true);
});

test('a prompt over its budget says so, and counts what the parts would cost', () => {
    const numbers = budget.report(promptOf({ system: 100, scene: 200, beat: 50 }), 300);
    assert.equal(numbers.rawTokens, 350);
    assert.equal(numbers.tokens, 350);
    assert.equal(numbers.fits, false);
    assert.equal(numbers.trimmed, false, 'nothing was given up to make it fit');
    assert.equal(numbers.words, 3);
});

test('nothing is given up when the prompt already fits', () => {
    const { blocks, report } = budget.fit(promptOf({ chapter: 100, compendium: 100, previous: 100 }), 2000);
    assert.equal(report.fits, true);
    assert.deepEqual(report.dropped, []);
    assert.ok(blocks.every(block => block.included !== false), 'every part is still sent');
});

test('context is given up in order, and only as far as it has to be', () => {
    const { blocks, report } = budget.fit(promptOf({
        system: 100, scene: 100, chapter: 100, compendium: 100, previous: 100, beat: 100
    }), 450);
    // 600 tokens of prompt against a 450-token budget: dropping previous scenes
    // leaves 500, and dropping the compendium references as well leaves 400, which
    // fits, so the chapter so far stays.
    assert.deepEqual(report.dropped, ['Previous scenes', 'Compendium references']);
    assert.equal(report.tokens, 400);
    assert.equal(report.rawTokens, 600, 'what the prompt would have cost is still reported');
    assert.equal(report.fits, true);
    assert.equal(report.trimmed, true);
    assert.equal(blocks.find(block => block.label === 'The chapter so far').included, true,
        'the third part in the trim order is kept once the prompt fits');
    assert.equal(blocks.find(block => block.label === 'Current scene').included, true);
});

test('the request itself is never given up, however small the budget', () => {
    const { report } = budget.fit(promptOf({ system: 400, scene: 200, beat: 100 }), 100);
    assert.deepEqual(report.dropped, [], 'there is no reference material to give up here');
    assert.equal(report.fits, false, 'a prompt that cannot be trimmed to fit is still reported over');
    assert.equal(report.tokens, 700, 'the beat, the scene and the system prompt all still go');

    const withContext = budget.fit(promptOf({ system: 400, scene: 200, chapter: 100, previous: 100, beat: 100 }),
        100);
    assert.deepEqual(withContext.report.dropped, ['Previous scenes', 'The chapter so far'],
        'the reference material goes before the request is touched');
    assert.equal(withContext.report.tokens, 700);
    assert.equal(withContext.report.fits, false);
});

test('every trimmable part can be given up when that is what it takes', () => {
    const { report } = budget.fit(promptOf({ system: 100, chapter: 100, compendium: 100, previous: 100 }),
        250);
    assert.deepEqual(report.dropped, budget.TRIM_ORDER);
    assert.equal(report.tokens, 200, 'the system prompt and the beat are all that is left');
    assert.equal(report.fits, true);
});

test('the trim order is the documented one: scene context first, the chapter last', () => {
    assert.deepEqual(budget.TRIM_ORDER, ['Previous scenes', 'Compendium references', 'The chapter so far']);
    assert.deepEqual(budget.report(promptOf({}), 1000).trimOrder, budget.TRIM_ORDER);
});

test('sizes read the way the app says them', () => {
    assert.equal(budget.tokens(8400), '≈8,400 tokens');
    assert.equal(budget.tokens(1), '≈1 token');
    assert.equal(budget.words(7100), '7,100 words');
    assert.equal(budget.words(1), '1 word');
    const fits = budget.report(promptOf({ system: 100, beat: 100 }), 1000);
    assert.equal(budget.summaryText(fits), '≈200 tokens · 2 words');
    const trimmed = budget.fit(promptOf({ system: 100, chapter: 100, beat: 100 }), 250).report;
    assert.equal(budget.summaryText(trimmed), '≈200 tokens · 2 words · within the 250-token budget');
    const over = budget.report(promptOf({ system: 100, scene: 200, beat: 100 }), 250);
    assert.equal(budget.summaryText(over), '≈400 tokens · 3 words · over the 250-token budget');
});

test('what was given up is named in the trim order, not the order it is sent in', () => {
    // The prompt orders the compendium references before the previous scenes; the
    // trim order is the other way round, and that is the order the line names them.
    const fitted = budget.fit(promptOf({ system: 100, compendium: 100, previous: 100, beat: 100 }), 150)
        .report;
    assert.deepEqual(fitted.dropped, ['Previous scenes', 'Compendium references']);
});

test('what was given up is named in the trim order', () => {
    const none = budget.report(promptOf({}), 1000);
    assert.equal(budget.droppedText(none), '');
    const one = budget.fit(promptOf({ system: 100, previous: 100, beat: 100 }), 150).report;
    assert.equal(budget.droppedText(one), 'previous scenes');
    const two = budget.fit(promptOf({ system: 100, previous: 100, compendium: 100, beat: 100 }), 150).report;
    assert.equal(budget.droppedText(two), 'previous scenes and compendium references');
    assert.equal(budget.droppedText(null), '');
});

test('a budget of nothing leaves the default in place', () => {
    assert.equal(budget.DEFAULT_BUDGET, 6000);
    for (const value of [0, -1, null, undefined, 'x']) {
        assert.equal(budget.report(promptOf({}), value).limit, budget.DEFAULT_BUDGET, `budget ${value}`);
        assert.equal(budget.fit(promptOf({}), value).report.limit, budget.DEFAULT_BUDGET);
    }
});

test('a prompt with no parts is empty rather than broken', () => {
    const numbers = budget.report([], 1000);
    assert.equal(numbers.tokens, 0);
    assert.equal(numbers.words, 0);
    assert.equal(numbers.fits, true);
    assert.deepEqual(numbers.blocks, []);
    assert.deepEqual(budget.fit([], 1000).blocks, []);
    assert.equal(budget.report(null, 1000).tokens, 0);
});
