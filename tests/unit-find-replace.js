// Find and replace: the literal search, its two options, and the three things
// the bar can do with a match.
const assert = require('node:assert/strict');
const { test } = require('node:test');

// The module is a browser IIFE that hangs itself off `window`, so give it one.
function load() {
    global.window = {};
    require('../src/modules/find-replace.js');
    const FindReplace = global.window.FindReplace;
    delete global.window;
    return FindReplace;
}

const find = load();
const spans = (text, options) => find.findMatches(text, options).map(match => [match.start, match.end]);

test('a search is a literal string, not a pattern', () => {
    assert.equal(find.escapeRegExp('a.b*c?'), 'a\\.b\\*c\\?');
    assert.equal(find.matcher({ query: '' }), null, 'an empty search has no expression');
    assert.equal(find.matcher({ query: 'x' }).source, 'x');
    assert.deepEqual(spans('a.b axb a.b', { query: 'a.b' }), [[0, 3], [8, 11]],
        'the dot matches a dot, not any character');
    assert.deepEqual(spans('cost is $5 (each)', { query: '$5' }), [[8, 10]]);
});

test('the search ignores case unless it is asked not to', () => {
    assert.deepEqual(spans('Rain rain RAIN', { query: 'rain' }), [[0, 4], [5, 9], [10, 14]]);
    assert.deepEqual(spans('Rain rain RAIN', { query: 'rain', matchCase: true }), [[5, 9]]);
    assert.deepEqual(find.findMatches('', { query: 'rain' }), []);
    assert.deepEqual(find.findMatches('Rain', { query: '' }), []);
});

test('whole word keeps the search off longer words', () => {
    assert.deepEqual(spans('rain rains rainbow rain', { query: 'rain', wholeWord: true }),
        [[0, 4], [19, 23]]);
    assert.deepEqual(spans('a train of rain', { query: 'rain', wholeWord: true }), [[11, 15]],
        'train is not a match for rain');
    assert.deepEqual(spans('well-known wells', { query: 'well-', wholeWord: true }), [[0, 5]],
        'a query ending on a dash has no trailing boundary to hold');
    assert.deepEqual(spans('three (three) three', { query: '(three)', wholeWord: true }),
        [[6, 13]], 'a query that starts on a bracket holds its boundary at the end');
});

test('replacing all matches says how many it replaced', () => {
    assert.deepEqual(find.replaceAll('Rain rain RAIN', { query: 'rain' }, 'snow'),
        { text: 'snow snow snow', count: 3 });
    assert.deepEqual(find.replaceAll('Rain rain', { query: 'rain', matchCase: true }, 'snow'),
        { text: 'Rain snow', count: 1 });
    assert.deepEqual(find.replaceAll('Rain', { query: 'hail' }, 'snow'),
        { text: 'Rain', count: 0 }, 'nothing to replace leaves the text alone');
    assert.deepEqual(find.replaceAll('cat cat', { query: 'cat' }, ''),
        { text: ' ', count: 2 }, 'replacing with nothing cuts the words out');
});

test('replacing one match steps forward, and wraps round', () => {
    const options = { query: 'rain' };
    const text = 'rain rain rain';
    const first = find.replaceOne(text, options, 'snow', 0);
    assert.deepEqual([first.text, first.start, first.end, first.count],
        ['snow rain rain', 0, 4, 3], 'the first match is replaced, and the caret sits after it');
    const second = find.replaceOne(first.text, options, 'snow', first.end);
    assert.deepEqual(second.text, 'snow snow rain');
    const third = find.replaceOne(second.text, options, 'snow', second.end);
    assert.equal(third.text, 'snow snow snow');
    assert.equal(find.replaceOne(third.text, options, 'snow', third.end), null,
        'with none left, there is nothing to replace');
    assert.deepEqual(find.replaceOne('rain rain', options, 'snow', 3).text, 'rain snow',
        'from the middle of a match, the next match is the one replaced');
    assert.equal(find.replaceOne('rain rain', options, 'snow', 99).text, 'snow rain',
        'past the last match, the search wraps to the first');
});

test('the bar says how many matches it found', () => {
    const app = { currentScene: { content: 'rain rain rain' }, findQuery: 'rain', findActiveIndex: 2 };
    assert.equal(find.count(app), 3);
    assert.equal(app.findNotice, '3 matches');
    assert.equal(app.findActiveIndex, -1, 'counting leaves the editor off the matches');
    app.findQuery = 'rain rain';
    assert.equal(find.count(app), 1);
    assert.equal(app.findNotice, '1 match', 'one match is said in the singular');
    app.findQuery = 'hail';
    assert.equal(find.count(app), 0);
    assert.equal(app.findNotice, 'No matches');
});

test('the bar reads its settings from the app and searches the open scene', () => {
    const app = {
        currentScene: { content: 'The rain came down. The rain stopped.' },
        findQuery: 'rain', findMatchCase: false, findWholeWord: false
    };
    assert.deepEqual(find.matches(app).map(match => match.start), [4, 24]);
    app.findQuery = 'Rain';
    assert.deepEqual(find.matches(app).map(match => match.start), [4, 24],
        'the capital is ignored while match case is off');
    app.findMatchCase = true;
    assert.deepEqual(find.matches(app).map(match => match.start), [],
        'and with it on, the capital finds nothing in this scene');
    app.findMatchCase = false;
    app.findQuery = 'rain';
    app.findWholeWord = true;
    assert.deepEqual(find.matches(app).map(match => match.start), [4, 24]);
    app.findQuery = 'rainf';
    assert.deepEqual(find.matches(app), [], 'a search with no matches finds none');
    app.currentScene = null;
    assert.deepEqual(find.matches(app), [], 'a scene with no text has no matches');
});
