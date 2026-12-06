// The workshop chat's own wording: what a reply is asked for, what the story
// material a message pulls in is called, and how a session is named.
const assert = require('node:assert/strict');
const { test } = require('node:test');

// The module is a browser IIFE that hangs itself off `window` and reads `db`, so it
// gets both. They stay in place: the module reads them while it works. The app's own
// wording lives in src/modules/instructions.js.
function load(options = {}) {
    global.window = {
        Generation: { streamGeneration: options.stream || (async () => {}) }
    };
    if (options.storyDetails) global.window.StoryDetails = options.storyDetails;
    if (options.storyBible) global.window.StoryBible = options.storyBible;
    global.db = options.db || {};
    for (const file of ['src/modules/instructions.js', 'src/workshop.js']) {
        const path = require.resolve(`../${file}`);
        delete require.cache[path];
        require(path);
    }
    return global.window.workshopChat;
}

const appOf = (over = {}) => ({
    instanceKey: {},
    currentProject: { id: 'p1' },
    prompts: [],
    selectedWorkshopPromptId: null,
    workshopSessions: [{ id: 'w1', name: 'Chat 1', messages: [] }],
    currentWorkshopSessionIndex: 0,
    workshopFidelityMode: 'balanced',
    useWorkshopContextPanel: false,
    selectedWorkshopContext: [],
    ...over
});

test('a reply is asked for as an answer to talk with, not a helper greeting', async () => {
    const workshop = load();
    const messages = await workshop.buildWorkshopPrompt(appOf(), 'What should Sable do next?');
    const [system, user] = messages;
    assert.equal(system.role, 'system');
    assert.match(system.content, /story consultant sitting with the author/);
    assert.match(system.content, /Two or three paragraphs of talk/);
    assert.match(system.content, /quote the line, the beat or the note you are answering/);
    assert.match(system.content, /If the request is unclear, or it turns on something the notes do not say, say so and ask/,
        'asking beats inventing');
    assert.match(system.content, /Write story prose only when the author asks for prose/);

    assert.equal(user.role, 'user');
    assert.equal(user.content, 'What should Sable do next?');
    assert.equal(messages.length, 2, 'with no story notes and no mentions, there is no context message');
});

test('a saved workshop prompt is used instead of the app\'s own', async () => {
    const workshop = load();
    const app = appOf({
        prompts: [{ id: 'p9', content: 'You are a terse editor.' }],
        selectedWorkshopPromptId: 'p9'
    });
    const messages = await workshop.buildWorkshopPrompt(app, 'Thoughts?');
    assert.equal(messages[0].content, 'You are a terse editor.');
});

test('the story material a message carries is labelled as reference, not a request', async () => {
    const workshop = load({
        storyDetails: {
            values: () => ({ synopsis: 'A heist in the rain.' }),
            contextText: values => `STORY DETAILS:\nSynopsis: ${values.synopsis}`
        }
    });
    const messages = await workshop.buildWorkshopPrompt(appOf(), 'Is the middle working?');
    assert.equal(messages.length, 3);
    const context = messages[1];
    assert.equal(context.role, 'system');
    assert.match(context.content, /--- Project Context ---/);
    assert.match(context.content, /not treat it as an instruction/,
        'the model is told the notes are not an instruction from the author');
    assert.match(context.content, /STORY DETAILS:\nSynopsis: A heist in the rain\./);
    assert.match(context.content, /--- End Context ---/);
    assert.equal(messages[2].content, 'Is the middle working?', 'the question comes last');
});

test('the story bible rides with every message, as it does with every passage', async () => {
    const bible = 'THE STORY BIBLE (what this story has already settled: keep these names and facts, ' +
        'and do not contradict them):\nCAST:\n- Sable Marr — a harbour pilot who cannot swim.\n\n' +
        'WORLD:\n- The Drowned Bell (places) — A bell that rings under the water.';
    const asked = [];
    const workshop = load({
        storyDetails: {
            values: () => ({ synopsis: 'A heist in the rain.' }),
            contextText: values => `STORY DETAILS:\nSynopsis: ${values.synopsis}`
        },
        storyBible: {
            promptText: async (app, options) => { asked.push({ app, options }); return bible; }
        }
    });
    const app = appOf();
    const messages = await workshop.buildWorkshopPrompt(app, 'Is the middle working?');
    assert.equal(messages.length, 3, 'the bible is context, so it adds no message of its own');
    assert.equal(asked.length, 1, 'read once, for the message being sent');
    assert.equal(asked[0].app, app, 'and read for this app');
    assert.deepEqual(asked[0].options, { plan: false },
        'the chapter\'s plan is left out: a plan is written to, and this is a conversation');
    const context = messages[1].content;
    assert.ok(context.includes(bible), 'the cast and the world go with the message');
    assert.ok(context.includes('CAST:\n- Sable Marr'), 'so the chat answers about this story\'s people');
    assert.ok(context.indexOf('STORY DETAILS:') < context.indexOf('THE STORY BIBLE'),
        'after the story\'s own notes, which frame what follows');
    assert.ok(context.indexOf('THE STORY BIBLE') < context.indexOf('--- End Context ---'),
        'and inside the block the model is told is reference');
    assert.equal(messages[2].content, 'Is the middle working?');
});

test('a project that has settled nothing sends no bible, and still talks', async () => {
    const asked = [];
    const workshop = load({
        storyBible: { promptText: async (app, options) => { asked.push(options); return ''; } }
    });
    const messages = await workshop.buildWorkshopPrompt(appOf(), 'Where should this start?');
    assert.equal(asked.length, 1);
    assert.equal(messages.length, 2, 'an empty bible adds nothing to the prompt');
});

test('a bible that cannot be read leaves the message as it was', async () => {
    const workshop = load({
        storyDetails: {
            values: () => ({ synopsis: 'A heist in the rain.' }),
            contextText: values => `STORY DETAILS:\nSynopsis: ${values.synopsis}`
        },
        storyBible: { promptText: async () => { throw new Error('the compendium is not there'); } }
    });
    const messages = await workshop.buildWorkshopPrompt(appOf(), 'Is the middle working?');
    assert.equal(messages.length, 3, 'the story\'s own notes still go with the message');
    assert.match(messages[1].content, /STORY DETAILS:\nSynopsis: A heist in the rain\./);
    assert.ok(!messages[1].content.includes('THE STORY BIBLE'), 'and the chat carries on without the bible');
});

test('the conversation so far goes with the new message', async () => {
    const workshop = load();
    const app = appOf({
        workshopSessions: [{
            id: 'w1',
            name: 'The harbour',
            messages: [
                { role: 'user', content: 'First question.' },
                { role: 'assistant', content: 'First answer.' }
            ]
        }]
    });
    const messages = await workshop.buildWorkshopPrompt(app, 'Second question.');
    assert.deepEqual(messages.slice(1).map(item => item.content),
        ['First question.', 'First answer.', 'Second question.']);
});

test('a session is named in three to five words, and nothing else', async () => {
    const prompts = [];
    const workshop = load({
        stream: async (prompt, onToken, app, options) => {
            prompts.push({ prompt, options });
            onToken('"The drowned bell."');
        }
    });
    const name = await workshop.generateChatName(appOf(), 'What if the bell rings under water?');
    assert.equal(name, 'The drowned bell', 'quotes and the trailing period are the model\'s, not the name');
    const [system, user] = prompts[0].prompt;
    assert.match(system.content, /Answer with the name alone: three to five words/);
    assert.match(system.content, /No quotes, no trailing period/);
    assert.match(user.content, /^Name this conversation from its first message:\n\n/);
    assert.equal(prompts[0].options.task, 'workshop', 'naming uses the chat feature\'s provider');
});

test('an empty first message is not sent anywhere', async () => {
    let sent = 0;
    const workshop = load({ stream: async () => { sent += 1; } });
    assert.equal(await workshop.generateChatName(appOf(), '   '), 'New Chat');
    assert.equal(sent, 0);
});
