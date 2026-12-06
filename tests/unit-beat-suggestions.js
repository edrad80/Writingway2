// What a beat probably needs but does not name: the signals read out of the beat
// and the scene it belongs to, what is left out, and the order they come in.
const assert = require('node:assert/strict');
const { test } = require('node:test');

// The modules are browser IIFEs that hang themselves off `window`, so give them
// one, along with the `db` the app keeps its rows in.
function load(entries = [], scenes = []) {
    global.window = {};
    const rows = items => ({ where: () => ({ equals: () => ({ toArray: async () => items }) }) });
    global.db = { compendium: rows(entries), scenes: rows(scenes) };
    // `window` and `db` stay: the modules read them while they work. Reload each
    // file so a test's rows reach the module it is handed.
    for (const file of ['../src/modules/beat-mentions.js', '../src/modules/beat-suggestions.js']) {
        const path = require.resolve(file);
        delete require.cache[path];
        require(path);
    }
    return global.window.BeatSuggestions;
}

const entry = (id, title, extra = {}) => ({
    id, title, category: 'characters', tags: [], fields: {}, body: '', alwaysInContext: false, ...extra
});
const scene = (id, title, extra = {}) => ({
    id, title, chapterId: 'c1', tags: [], summary: 'Something happens.', ...extra
});

const appOf = (over = {}) => ({
    currentProject: { id: 'p1' },
    currentScene: { id: 's1', title: 'Scene one', povCharacter: 'Clara', tags: ['harbour'] },
    contextPanel: { compendiumIds: [], chapters: {}, scenes: {}, tags: [], compendiumTags: [] },
    saved: 0,
    saveContextPanel() { this.saved += 1; },
    ...over
});

const suggestions = load();

test('a title the writer typed out in the beat is whole words only', () => {
    assert.equal(suggestions.namedInBeat('The Brass Key', 'she polishes The Brass Key twice'), true);
    assert.equal(suggestions.namedInBeat('Sable', 'sable counts the accounts'), true, 'case does not matter');
    assert.equal(suggestions.namedInBeat('Sable', 'The Sables arrive at dawn'), false,
        'a longer word is not the title');
    assert.equal(suggestions.namedInBeat('Sable', 'Sable.'), true, 'punctuation still ends the word');
    assert.equal(suggestions.namedInBeat('C++ Guild', 'The C++ Guild meets'), true,
        'a title with regex characters is matched as it is written');
    assert.equal(suggestions.namedInBeat('Sable', ''), false, 'an empty beat names nothing');
    assert.equal(suggestions.namedInBeat('', 'anything at all'), false);
});

test('the point of view character, a title in the beat and a shared tag are offered, in that order', async () => {
    const module = load([
        entry('clara', 'Clara', { tags: ['harbour'] }),
        entry('key', 'The Brass Key', { category: 'items', tags: ['harbour'] }),
        entry('guild', 'The Guild', { category: 'lore', tags: ['city'] })
    ], [
        scene('s2', 'The First Battle', { tags: ['harbour'] }),
        scene('s3', 'The Ledger Room', { tags: ['office'] })
    ]);
    const offered = await module.suggest(appOf(), 'Clara hides The Brass Key.');
    assert.deepEqual(offered.map(item => [item.title, item.signal]), [
        ['Clara', 'pov'],
        ['The Brass Key', 'beat'],
        ['The First Battle', 'tag']
    ], 'the character the scene follows comes first, then the beat, then the tag');
    assert.equal(offered[0].reason, 'the point of view character');
    assert.equal(offered[1].reason, 'named in the beat');
    assert.equal(offered[2].reason, 'tagged "harbour"');
    assert.equal(offered[1].kind, 'compendium');
    assert.equal(offered[2].kind, 'scene');
    assert.equal(offered[1].category, 'items', 'an entry brings its category with it');
});

test('a scene the writer has already included is not offered back', async () => {
    const module = load([], [scene('s2', 'The First Battle', { tags: ['harbour'] })]);
    const panel = { compendiumIds: [], chapters: {}, scenes: { s2: 'summary' }, tags: [], compendiumTags: [] };
    assert.deepEqual(await module.suggest(appOf({ contextPanel: panel }), 'The First Battle again.'), []);
    const byChapter = load([], [scene('s2', 'The First Battle', { tags: ['harbour'] })]);
    assert.deepEqual(await byChapter.suggest(appOf({
        contextPanel: { ...panel, scenes: {}, chapters: { c1: 'full' } }
    }), 'The First Battle again.'), [], 'a chapter mode brings its scenes in too');
    const byTag = load([], [scene('s2', 'The First Battle', { tags: ['harbour'] })]);
    assert.deepEqual(await byTag.suggest(appOf({
        contextPanel: { ...panel, scenes: {}, tags: ['harbour'] }
    }), 'The First Battle again.'), [], 'and so does a selected scene tag');
});

test('an entry already in the panel, or already named with a mention, is not offered back', async () => {
    const rows = [entry('sable', 'Sable'), entry('guild', 'The Guild', { tags: ['city'], alwaysInContext: true })];

    const module = load(rows);
    assert.deepEqual(await module.suggest(appOf({ contextPanel: {
        compendiumIds: ['sable'], chapters: {}, scenes: {}, tags: [], compendiumTags: []
    } }), 'Sable counts the accounts.'), [], 'an entry the panel holds needs no suggestion');

    const byMention = load(rows);
    assert.deepEqual(await byMention.suggest(appOf(), 'She hides @[Sable] in the ledger.'), [],
        'a mention is in the prompt already');

    const always = load(rows);
    assert.deepEqual(await always.suggest(appOf(), 'The Guild is quiet.'), [],
        'and an entry that is always sent is in the prompt already');

    const byCompendiumTag = load(rows);
    assert.deepEqual(await byCompendiumTag.suggest(appOf({ contextPanel: {
        compendiumIds: [], chapters: {}, scenes: {}, tags: [], compendiumTags: ['city']
    } }), 'The Guild is quiet.'), [], 'a compendium tag selection brings its entries in');
});

test('a scene with no summary, and the scene being written, are never offered', async () => {
    const module = load([], [
        scene('s1', 'Scene one', { summary: 'The scene on screen.', tags: ['harbour'] }),
        scene('s2', 'The First Battle', { summary: '', tags: ['harbour'] })
    ]);
    assert.deepEqual(await module.suggest(appOf(), 'The First Battle was loud.'), [],
        'a scene with no summary has nothing to add to a prompt');
});

test('the shortlist stops at six, strongest first', async () => {
    const many = [];
    for (let index = 0; index < 8; index += 1) many.push(entry('e' + index, 'Name ' + index));
    const module = load(many);
    const beat = many.map(row => row.title).join(', ') + '.';
    const offered = await module.suggest(appOf({ currentScene: {
        id: 's1', title: 'Scene one', povCharacter: '', tags: []
    } }), beat);
    assert.equal(offered.length, module.LIMIT, 'no more than the shortlist holds');
    assert.equal(offered.length, 6);
    assert.deepEqual(offered.map(item => item.title), [
        'Name 0', 'Name 1', 'Name 2', 'Name 3', 'Name 4', 'Name 5'
    ], 'titles in the beat are offered in alphabetical order');
});

test('a beat with nothing to go on, or no scene to belong to, offers nothing', async () => {
    const rows = [entry('sable', 'Sable'), entry('clara', 'Clara')];
    const module = load(rows);
    assert.deepEqual(await module.suggest(appOf({ currentScene: null }), 'Sable counts.'), [],
        'no scene, no suggestions');
    assert.deepEqual(await module.suggest(appOf({ currentProject: null }), 'Sable counts.'), [],
        'no project, no rows to read');
    assert.deepEqual(await module.suggest(appOf({ currentScene: {
        id: 's1', title: 'Scene one', povCharacter: '', tags: []
    } }), 'The bell rings.'), [], 'nothing named, nothing tagged, no character followed');
});

test('including a suggestion is what the writer would have done by hand', () => {
    const module = load();
    const app = appOf();
    module.include(app, { id: 'sable', kind: 'compendium', title: 'Sable' });
    assert.deepEqual(app.contextPanel.compendiumIds, ['sable']);
    assert.equal(app.saved, 1, 'the panel is saved once it changed');
    module.include(app, { id: 'sable', kind: 'compendium', title: 'Sable' });
    assert.deepEqual(app.contextPanel.compendiumIds, ['sable'], 'and an entry is never added twice');

    module.include(app, { id: 's2', kind: 'scene', title: 'The First Battle' });
    assert.equal(app.contextPanel.scenes.s2, 'summary', 'a scene comes in by its summary');
    assert.equal(app.saved, 3);

    const noPanel = appOf({ contextPanel: null });
    module.include(noPanel, { id: 'sable', kind: 'compendium' });
    assert.equal(noPanel.saved, 0, 'with no panel there is nothing to include into');
});
