// Story details: the prompt block built from a project's braindump, synopsis,
// genre and style.
const assert = require('node:assert/strict');
const { test } = require('node:test');

// The module is a browser IIFE that hangs itself off `window`, so give it one.
function load() {
    global.window = {};
    require('../src/modules/story-details.js');
    const StoryDetails = global.window.StoryDetails;
    delete global.window;
    return StoryDetails;
}

const story = load();

test('the details become one prompt block, in a fixed order', () => {
    assert.equal(story.contextText({ synopsis: 'A heist.', genre: 'thriller', style: 'dry' }),
        'STORY DETAILS:\nSynopsis: A heist.\nGenre: thriller\nStyle: dry');
    assert.equal(story.contextText({
        synopsis: 'A heist.', genre: 'thriller', style: 'dry', styleExamples: 'The rain came sideways.'
    }), 'STORY DETAILS:\nSynopsis: A heist.\nGenre: thriller\nStyle: dry\nStyle examples: The rain came sideways.',
    'the style examples come last, after the style they stand for');
    assert.equal(story.contextText({ styleExamples: 'The rain came sideways.' }),
        'STORY DETAILS:\nStyle examples: The rain came sideways.',
        'examples on their own are still a prompt block');
    assert.equal(story.contextText({ genre: 'thriller' }), 'STORY DETAILS:\nGenre: thriller',
        'a project with one field sends one line');
    assert.equal(story.contextText({ synopsis: '  A heist.  ' }), 'STORY DETAILS:\nSynopsis: A heist.',
        'the text is trimmed');
});

test('a project with no details adds nothing to a prompt', () => {
    assert.equal(story.contextText({}), '');
    assert.equal(story.contextText(), '');
    assert.equal(story.contextText({ synopsis: '   ', genre: '', style: null }), '');
});

test('the style and the examples go on their own, for a prompt that names them', () => {
    const all = { synopsis: 'A heist.', genre: 'thriller', style: 'dry', styleExamples: 'The rain came sideways.' };
    assert.equal(story.styleText(all), 'Style: dry\nStyle examples: The rain came sideways.');
    assert.equal(story.styleText({ style: 'dry' }), 'Style: dry', 'the style alone is enough');
    assert.equal(story.styleText({ synopsis: 'A heist.' }), '', 'a project with no style sends none');
    assert.equal(story.styleText(), '');
});

test('a field a prompt asks for by name is left out of the block', () => {
    const all = { synopsis: 'A heist.', genre: 'thriller', style: 'dry', styleExamples: 'The rain came sideways.' };
    assert.equal(story.contextText(all, story.STYLE_FIELDS),
        'STORY DETAILS:\nSynopsis: A heist.\nGenre: thriller',
        'a prompt that carries the style itself is not sent it again inside the block');
    assert.equal(story.contextText(all, ['style']),
        'STORY DETAILS:\nSynopsis: A heist.\nGenre: thriller\nStyle examples: The rain came sideways.',
        'and only what it asks for is left out');
    assert.equal(story.contextText({ style: 'dry' }, story.STYLE_FIELDS), '',
        'a project whose only detail is the style sends no block at all');
});

test('the braindump stands in for the synopsis until there is one', () => {
    assert.equal(story.contextText({ braindump: 'A bell, a wreck, a lie.' }),
        'STORY DETAILS:\nBraindump: A bell, a wreck, a lie.',
        'raw notes are better context than nothing');
    assert.equal(story.contextText({ braindump: 'A bell.', synopsis: 'Mira must ring it.' }),
        'STORY DETAILS:\nSynopsis: Mira must ring it.',
        'once there is a synopsis, the notes behind it are left out');
    assert.equal(story.contextText({ braindump: 'A bell.', genre: 'mystery' }),
        'STORY DETAILS:\nBraindump: A bell.\nGenre: mystery');
    assert.deepEqual(story.PROMPT_FIELDS, ['synopsis', 'genre', 'style', 'styleExamples', 'bannedWords'],
        'the braindump is not a prompt field of its own');
});

test('the words a story never uses ride with the prompts, last', () => {
    assert.equal(story.contextText({ synopsis: 'A heist.', bannedWords: 'very, suddenly' }),
        'STORY DETAILS:\nSynopsis: A heist.\nAvoid these words: very, suddenly',
        'the banned words are the last thing the model reads of the details');
    assert.equal(story.contextText({ bannedWords: 'very' }),
        'STORY DETAILS:\nAvoid these words: very',
        'they stand on their own, as the style examples do');
    assert.equal(story.contextText({ synopsis: 'A heist.', bannedWords: '  ' }),
        'STORY DETAILS:\nSynopsis: A heist.',
        'a blank list adds nothing');
});

test('the fields and their labels are the ones the panel shows', () => {
    assert.deepEqual(story.FIELDS, ['braindump', 'synopsis', 'genre', 'style', 'styleExamples', 'bannedWords']);
    assert.deepEqual(story.LABELS, {
        braindump: 'Braindump', synopsis: 'Synopsis', genre: 'Genre', style: 'Style',
        styleExamples: 'Style examples', bannedWords: 'Avoid these words'
    });
    assert.deepEqual(story.filled({
        braindump: 'Notes.', synopsis: 'A heist.', genre: '   ', style: 'dry', styleExamples: 'Rain.'
    }), { braindump: 'Notes.', synopsis: 'A heist.', style: 'dry', styleExamples: 'Rain.' },
    'blank fields are dropped, the order is kept');
    assert.deepEqual(story.filled(), {});
});

test('the prompts read the editor while it belongs to the open project', () => {
    const app = {
        currentProject: { id: 'p1', story: { synopsis: 'Saved.', genre: 'saved genre' } },
        storyDetails: { synopsis: 'Typed.', genre: '', style: '' },
        storyDetailsProjectId: 'p1'
    };
    assert.deepEqual(story.values(app), { synopsis: 'Typed.' },
        'a field the author is editing is what gets sent');
    assert.deepEqual(story.values({ ...app, storyDetailsProjectId: 'other' }),
        { synopsis: 'Saved.', genre: 'saved genre' },
        'a draft from another project is not used');
    assert.deepEqual(story.values({ currentProject: { id: 'p2' } }), {},
        'a project without details has none');
    assert.deepEqual(story.values({}), {});
});

test('opening a project fills the editor and clears the save line', () => {
    const project = {
        id: 'p1',
        story: { synopsis: 'Saved.', style: 'dry', braindump: 'Notes.', styleExamples: 'Rain.' }
    };
    const app = { currentProject: project, storyDetails: {}, storyDetailsProjectId: '', storySaveStatus: 'Save failed' };
    story.load(app);
    assert.deepEqual(app.storyDetails,
        { braindump: 'Notes.', synopsis: 'Saved.', genre: '', style: 'dry', styleExamples: 'Rain.', bannedWords: '' });
    assert.equal(app.storyDetailsProjectId, 'p1');
    assert.equal(app.storySaveStatus, '');

    const closed = { currentProject: null, storyDetails: app.storyDetails, storyDetailsProjectId: 'p1', storySaveStatus: 'Saved' };
    story.load(closed);
    assert.deepEqual(closed.storyDetails,
        { braindump: '', synopsis: '', genre: '', style: '', styleExamples: '', bannedWords: '' },
        'no project, no details');
    assert.equal(closed.storyDetailsProjectId, '');
});
