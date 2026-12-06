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
