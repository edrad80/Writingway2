const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const sandbox = { window: {}, console: { debug() {}, warn: console.warn } };
vm.createContext(sandbox);
for (const file of ['src/modules/instructions.js', 'src/modules/context-budget.js', 'src/modules/model-budgets.js', 'src/generation.js',
    'src/modules/beat-mentions.js', 'src/modules/context-panel.js', 'src/modules/story-details.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), sandbox, { filename: file });
}
const { buildPrompt } = sandbox.window.Generation;

function checkBeat(input, expected, options = {}) {
    for (const preview of [false, true]) {
        const prompt = buildPrompt(input, '', { ...options, preview });
        const user = prompt.messages.find(m => m.role === 'user').content;
        // The beat rides in the scene generator prompt, where it asks for it:
        // 'Scene Instructions: {{ highlighted_text }}'.
        const block = '\nScene Instructions: ' + expected + '\n';
        assert.ok(user.includes(block), 'Incorrect beat: ' + input);
        assert.ok(user.endsWith('\n\nWrite the next 2-3 paragraphs:'),
            'and the request to write closes the prompt');
        assert.ok(prompt.asString().includes(block));
        for (const entry of options.compendiumEntries || []) {
            assert.ok(user.includes('-- ' + entry.title + ' --\n' + entry.body + '\n'));
        }
        for (const scene of options.sceneSummaries || []) {
            assert.ok(user.includes('-- ' + scene.title + ' --\n' + scene.summary + '\n'));
        }
        if (options.storyText) {
            assert.ok(user.includes('Synopsis:\n' + options.storyText + '\n\n'),
                'the story details are in the prompt, under the name the prompt asks for them by');
        }
    }
}

async function run() {
    const baseline = buildPrompt('She grabs her coat.', 'Alice sat by the window.', {
        povCharacter: 'Alice', pov: '1st person', tense: 'present'
    });
    for (const value of ['Alice', '1st person', 'present tense']) {
        assert.ok(baseline.messages[0].content.includes(value));
    }
    assert.ok(baseline.messages[0].content.includes('tells it in their own voice'),
        'a point of view is written as the rule it means, not only as its label');
    assert.ok(baseline.messages[1].content.includes('Alice sat by the window.'));
    for (const [input, expected] of [
        ['Let @[Foo] attack @[Bar]', 'Let Foo attack Bar'],
        ['Recall #[The First Battle].', 'Recall The First Battle.'],
        ['@[Alice] remembers #[The First Battle].', 'Alice remembers The First Battle.'],
        ["@[Alice]'s hand touches @[Bob]'s shoulder.", "Alice's hand touches Bob's shoulder."],
        ['@[Alice] calls @[Alice].', 'Alice calls Alice.'],
        ['@[山田 花子] remembers #[夜の街].', '山田 花子 remembers 夜の街.'],
        ['  @[Foo]\n attacks   @[Bar].  ', 'Foo attacks Bar.'],
        ['Write to foo@example.com about #42.', 'Write to foo@example.com about #42.'],
        ['Keep [ordinary brackets] intact.', 'Keep [ordinary brackets] intact.'],
        ['An incomplete @[mention', 'An incomplete @[mention'],
        ['Meet @[] and #[].', 'Meet @[] and #[].'],
        ['She grabs her coat.', 'She grabs her coat.']
    ]) checkBeat(input, expected);

    // A project's story details ride along, before the beat.
    checkBeat('She grabs her coat.', 'She grabs her coat.', {
        storyText: 'STORY DETAILS:\nGenre: crime\nStyle: spare'
    });

    // A chapter draft asks for a scene's worth of prose, and sends the chapter
    // written so far so the scene keeps the thread.
    const sized = buildPrompt('She counts the accounts twice.', 'Clara is already at the desk.', {
        povCharacter: 'Clara', pov: 'close third', tense: 'past',
        wordTarget: 500, chapterSoFar: 'The bell rang at midnight.',
        storyText: 'STORY DETAILS:\nGenre: crime\nStyle: spare'
    });
    const sizedUser = sized.messages[1].content;
    assert.ok(sizedUser.includes('\nScene Instructions: She counts the accounts twice.\n'),
        'the beat goes where the scene generator prompt asks for it');
    assert.ok(sizedUser.endsWith('\n\nWrite about 500 words:'),
        'a word target replaces the 2-3 paragraph close');
    assert.ok(!sizedUser.includes('Write the next 2-3 paragraphs:'), 'and the old close is gone');
    assert.ok(sized.messages[0].content.startsWith('You are a helpful writing assistant'),
        'the system half is the scene generator prompt\'s own line');
    assert.ok(sized.messages[0].content.includes('Stay inside Clara: the scene holds only what Clara can see'),
        'with the point of view under it, which is the part that changes with the scene');
    assert.ok(!/\d+ words/.test(sized.messages[0].content),
        'the length is asked for once, in the request itself');
    assert.ok(sizedUser.includes('\n\nHOW TO WRITE THIS PASSAGE:\nPoint of view: Clara, past tense, close third.'),
        'and where the passage sits is restated before it');
    assert.ok(sizedUser.indexOf('HOW TO WRITE THIS PASSAGE') < sizedUser.indexOf('Scene Instructions:'),
        'so the last thing read before the beat is where it sits');
    assert.ok(sizedUser.includes('\n\nTHE CHAPTER SO FAR:\nThe bell rang at midnight.'),
        'the chapter written so far rides along');
    assert.ok(sizedUser.includes('\n\nPreceding Text:\nClara is already at the desk.\n'),
        'and the scene the writer is in rides in the prompt, under the name it asks for it by');
    assert.ok(buildPrompt('One beat.', '', {}).messages[1].content
        .includes('The scene has no prose in it yet: open it.'),
        'a beat on an empty scene is told to open it');
    assert.ok(buildPrompt('One beat.', 'Alice sat by the window.', {}).messages[1].content
        .includes('Continue from the last line of the scene, without repeating it.'),
        'and a beat on a scene with prose in it is told to continue');
    assert.ok(buildPrompt('One beat.', '', {}).messages[1].content.endsWith('Write the next 2-3 paragraphs:'),
        'a single beat with no word target still closes the old way');

    const foo = { id: 'foo', title: 'Foo', body: 'Foo is a knight.' };
    const bar = { id: 'bar', title: 'Bar', body: 'Bar is a mage.' };
    const scene = { id: 'battle', title: 'The First Battle', summary: 'They fought before.' };
    const rows = items => ({
        where: () => ({ equals: () => ({ toArray: async () => items }) })
    });
    sandbox.db = { compendium: rows([foo, bar]), scenes: rows([scene]) };
    const app = {
        currentProject: { id: 'test-project' },
        beatCompendiumMap: { Foo: 'foo', Bar: 'bar' },
        beatSceneMap: { 'The First Battle': 'battle' },
        storyDetails: { synopsis: 'A heist in the rain.', genre: 'crime', style: 'spare' },
        storyDetailsProjectId: 'test-project'
    };
    const rawBeat = 'Let @[Foo] attack @[Bar] again, as in #[The First Battle]. @[Foo] wins.';
    const resolver = sandbox.window.ContextPanel;
    const compendiumEntries = await resolver.resolveCompendiumEntriesFromBeat(app, rawBeat);
    const sceneSummaries = await resolver.resolveSceneSummariesFromBeat(app, rawBeat);
    assert.equal(compendiumEntries.length, 2);
    assert.equal(compendiumEntries[0].id, 'foo');
    assert.equal(compendiumEntries[1].id, 'bar');
    assert.equal(sceneSummaries.length, 1);
    assert.equal(sceneSummaries[0].id, scene.id);
    assert.equal(sceneSummaries[0].title, scene.title);
    assert.equal(sceneSummaries[0].summary, scene.summary);
    checkBeat(rawBeat, 'Let Foo attack Bar again, as in The First Battle. Foo wins.', {
        compendiumEntries, sceneSummaries
    });
    assert.equal((await resolver.resolveCompendiumEntriesFromBeat(app, rawBeat)).length, 2);
    const sameTitle = { id: 'earlier-battle', title: scene.title, summary: 'Another fight.' };
    const panelScene = { ...scene, summary: 'Full manuscript context' };
    const prompt = await sandbox.window.Generation.buildBeatPrompt({
        ...app,
        resolveProsePromptInfo: async () => ({}),
        buildContextFromPanel: async () => ({ compendiumEntries: [foo], sceneSummaries: [panelScene, sameTitle] }),
        resolveCompendiumEntriesFromBeat: beat => resolver.resolveCompendiumEntriesFromBeat({ ...app, beatCompendiumMap: {} }, beat),
        resolveSceneSummariesFromBeat: beat => resolver.resolveSceneSummariesFromBeat({ ...app, beatSceneMap: {} }, beat)
    }, rawBeat, '');
    const context = prompt.messages[1].content;
    assert.equal(context.match(/-- Foo --/g).length, 1);
    assert.equal(context.match(/-- The First Battle --/g).length, 2);
    assert.ok(context.includes('Full manuscript context'));
    assert.ok(!context.includes('They fought before.'));
    assert.ok(context.includes('STORY DETAILS:\nSynopsis: A heist in the rain.\nGenre: crime\nStyle: spare'),
        'the project\'s story details go with the prompt');

    // What a beat's prompt is sized against follows the context window of the
    // model the prompt goes to, and the prompt says where that number came from
    // (src/modules/model-budgets.js).
    const beatApp = extra => ({
        ...app, aiProvider: 'anthropic', aiModel: 'claude-sonnet-5-5',
        promptBudget: 6000, followModelBudget: true,
        resolveProsePromptInfo: async () => ({}),
        buildContextFromPanel: async () => ({ compendiumEntries: [], sceneSummaries: [] }),
        resolveCompendiumEntriesFromBeat: async () => [],
        resolveSceneSummariesFromBeat: async () => [],
        ...extra
    });
    const followed = await sandbox.window.Generation.buildBeatPrompt(beatApp({}), 'A beat.', '');
    assert.equal(followed.budget.limit, 500000, 'half of the writing model\'s 1,000,000-token window');
    assert.deepEqual([followed.budgetInfo.source, followed.budgetInfo.model],
        ['model', 'claude-sonnet-5-5'], 'and the prompt says which model it followed');

    const ownNumber = await sandbox.window.Generation.buildBeatPrompt(
        beatApp({ followModelBudget: false }), 'A beat.', '');
    assert.equal(ownNumber.budget.limit, 6000, 'the writer\'s number is used when the switch is off');
    assert.equal(ownNumber.budgetInfo.source, 'manual');

    const unknownModel = await sandbox.window.Generation.buildBeatPrompt(
        beatApp({ aiModel: 'a-model-from-next-year' }), 'A beat.', '');
    assert.equal(unknownModel.budget.limit, 6000, 'and when the model\'s window is not known here');
    assert.equal(unknownModel.budgetInfo.source, 'unknown');
    // The prompt is reported part by part: every part named, in the order it is
    // sent, and joining the parts gives exactly the text the model receives.
    const { ContextBudget } = sandbox.window;
    const broken = buildPrompt('Let @[Foo] attack @[Bar].', 'Alice sat by the window.', {
        povCharacter: 'Alice', pov: '1st person', tense: 'present',
        compendiumEntries, sceneSummaries, storyText: 'STORY DETAILS:\nGenre: crime',
        chapterSoFar: 'The bell rang at midnight.', wordTarget: 500
    });
    assert.deepEqual(Array.from(broken.blocks, block => block.label), [
        'System prompt', 'The chapter so far', 'Compendium references', 'Previous scenes',
        'How to write this passage', 'Scene prompt'
    ], 'the parts are named and ordered as they are sent');
    assert.equal(broken.blocks[0].role, 'system');
    assert.ok(broken.blocks.slice(1).every(block => block.role === 'user'));
    assert.equal(broken.blocks.map(block => block.text).join(''),
        broken.messages[0].content + broken.messages[1].content,
        'the parts add up to the prompt');
    assert.equal(broken.budget.tokens, broken.budget.blocks.reduce((total, block) => total + block.tokens, 0),
        'the report counts what is sent');
    assert.equal(broken.budget.fits, true);
    assert.equal(broken.budget.trimmed, false);
    assert.equal(broken.budget.limit, ContextBudget.DEFAULT_BUDGET, 'and sizes it against the default budget');
    assert.equal(broken.budget.words, ContextBudget.report(broken.blocks).words);

    // Over the budget with trimming on, reference material is given up, in order,
    // and the request itself is left alone.
    const longChapter = Array(1000).fill('The bell rang at midnight.').join(' ');
    const options = {
        povCharacter: 'Alice', pov: '1st person', tense: 'present',
        compendiumEntries, sceneSummaries, storyText: 'STORY DETAILS:\nGenre: crime',
        chapterSoFar: longChapter
    };
    const over = buildPrompt('She grabs her coat.', 'Alice sat by the window.', {
        ...options, budget: 2000, trim: false
    });
    assert.ok(over.messages[1].content.includes(longChapter), 'nothing is given up with trimming off');
    assert.equal(over.budget.trimmed, false);
    assert.equal(over.budget.fits, false, 'but the prompt is reported over the budget');
    assert.equal(over.budget.rawTokens, over.budget.tokens);

    // The budget here sits above what no trim may touch -- the system prompt, the
    // scene, the story details and the restated block -- so the parts that may go
    // are the ones that have to.
    const trimmed = buildPrompt('She grabs her coat.', 'Alice sat by the window.', {
        ...options, budget: 900, trim: true
    });
    assert.deepEqual(trimmed.budget.dropped, ContextBudget.TRIM_ORDER,
        'the reference material goes in the documented order');
    assert.equal(trimmed.budget.trimmed, true);
    assert.equal(trimmed.budget.fits, true);
    assert.ok(trimmed.budget.tokens < over.budget.tokens, 'which brings the prompt under the budget');
    const sent = trimmed.messages[1].content;
    assert.ok(!sent.includes(longChapter), 'the chapter so far is gone');
    assert.ok(!sent.includes('They fought before.'), 'and so is the previous scene');
    assert.ok(!sent.includes('-- Foo --'), 'and the compendium reference');
    assert.ok(sent.includes('Alice sat by the window.'), 'the scene the writer is in stays');
    assert.ok(sent.includes('STORY DETAILS:\nGenre: crime'), 'the story details stay');
    assert.ok(sent.includes('\nScene Instructions: She grabs her coat.\n'),
        'the beat rides in the scene generator prompt');
    assert.ok(sent.endsWith('\n\nWrite the next 2-3 paragraphs:'),
        'and the request that closes it is still the last thing sent');
    assert.ok(trimmed.messages[0].content.includes('1st person'), 'the system prompt is never touched');
    assert.equal(trimmed.blocks.filter(block => block.included === false).length, 3,
        'the parts that were given up are marked as not sent');
    assert.equal(trimmed.budget.rawTokens, over.budget.rawTokens, 'the cost before trimming is still reported');

    // The story bible goes with every passage: the cast, the world, and the plan of
    // the chapter being written. The text is built by src/modules/story-bible.js.
    const bibleText = 'THE STORY BIBLE (what this story has already settled: keep these names and ' +
        'facts, and do not contradict them):\nCAST:\n- Mira Vance — A harbour pilot who cannot swim.' +
        '\n\nTHE CHAPTER BEING WRITTEN ("Twelve Accounts"), whose plan this passage serves:\n' +
        'Beats: Mira counts the books; Thorne arrives';
    const withBible = buildPrompt('She grabs her coat.', 'Alice sat by the window.', {
        povCharacter: 'Alice', pov: '1st person', tense: 'present',
        storyText: 'STORY DETAILS:\nGenre: crime', bibleText
    });
    assert.deepEqual(Array.from(withBible.blocks, block => block.label), [
        'System prompt', 'Story bible', 'How to write this passage', 'Scene prompt'
    ], 'the bible sits where the scene generator prompt does not ask for it itself');
    assert.ok(withBible.messages[1].content.includes('CAST:\n- Mira Vance — A harbour pilot who cannot swim.'),
        'and it reaches the prompt whole');
    assert.ok(withBible.messages[1].content.includes('Beats: Mira counts the books; Thorne arrives'),
        'including the chapter\'s own plan');

    // It is not reference material: a prompt over its budget gives up the scenes,
    // the references and the chapter so far before it gives up the bible.
    const bibleOver = buildPrompt('She grabs her coat.', 'Alice sat by the window.', {
        ...options, bibleText, budget: 600, trim: true
    });
    assert.ok(!bibleOver.budget.dropped.includes('Story bible'), 'the bible is never given up');
    assert.ok(bibleOver.messages[1].content.includes('CAST:\n- Mira Vance'),
        'so the passage is still written to the story the writer built');
    assert.ok(!bibleOver.messages[1].content.includes(longChapter), 'while the chapter so far still can be');

    // A budget the writer set rides along with the prompt.
    const small = buildPrompt('A beat.', '', { budget: 1200 });
    assert.equal(small.budget.limit, 1200);

    // A chapter draft is told where it is in the chapter, so that it does not
    // finish the chapter off in its third scene.
    const positioned = buildPrompt('She counts the accounts twice.', '', {
        povCharacter: 'Clara', pov: 'close third', tense: 'past', wordTarget: 500,
        scenePosition: { index: 3, total: 7 }, chapterTitle: 'The Drowned Bell'
    });
    assert.ok(positioned.messages[1].content.includes('This is scene 3 of 7 in "The Drowned Bell". ' +
        'The chapter is not finished after this scene: leave its question open.'),
        'a chapter draft is told which scene of the chapter it is writing');

    // The summary the app asks for when the writer has saved no summary prompt
    // of their own (src/generation.js).
    const { buildSummaryPrompt, SUMMARY_INSTRUCTION, CHAPTER_SUMMARY_INSTRUCTION } = sandbox.window.Generation;
    const own = buildSummaryPrompt('Alice sits by the window.');
    assert.equal(own[0].content, SUMMARY_INSTRUCTION, 'the app has a summary instruction of its own');
    assert.ok(SUMMARY_INSTRUCTION.includes('present tense') && SUMMARY_INSTRUCTION.endsWith('the summary alone.'),
        'which asks for the tense it wants, and for nothing but the summary');
    assert.deepEqual(Array.from(own, message => message.role), ['system', 'user']);
    assert.ok(own[1].content.startsWith('Please summarize the following scene text:'));
    assert.ok(own[1].content.includes('Alice sits by the window.'));
    const saved = buildSummaryPrompt('Alice sits by the window.', '  Summarize in one line.  ');
    assert.equal(saved[0].content, 'Summarize in one line.', 'a saved summary prompt wins, and is trimmed');
    const chapterSummary = buildSummaryPrompt('First scene: a bell.', '', { chapter: true });
    assert.equal(chapterSummary[0].content, CHAPTER_SUMMARY_INSTRUCTION,
        'a chapter summary has an instruction of its own');
    assert.ok(chapterSummary[1].content.includes('these scene summaries'));

    console.log('Generation.buildPrompt regression tests passed.');
}

run().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
