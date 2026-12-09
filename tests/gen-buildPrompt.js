const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const sandbox = { window: {}, console: { debug() {}, warn: console.warn } };
vm.createContext(sandbox);
for (const file of ['src/modules/instructions.js', 'src/modules/csv-format.js', 'src/modules/outline-csv.js',
    'src/modules/story-bible.js', 'src/modules/context-budget.js', 'src/modules/model-budgets.js', 'src/generation.js',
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
        assert.ok(user.trim().endsWith('narration and dialogue as contextually'),
            'and the scene generator prompt is the last thing sent');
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
    // The app's own prompt is where the prose is asked for. A time, a day or a
    // count the model invents and then contradicts itself about is the one thing
    // the chapter's prose above it cannot quietly put right, so the rule against
    // a second one is the app's own wording rather than the writer's to add.
    assert.ok(baseline.messages[1].content
        .includes('count or measurement it writes agrees with the material above'),
    'the app asks for times, days and counts that agree with what is above them');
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

    // A project's story details ride along, in the place the prompt asks for them.
    checkBeat('She grabs her coat.', 'She grabs her coat.', {
        storyText: 'STORY DETAILS:\nGenre: crime\nStyle: spare'
    });

    // A chapter draft sends the chapter written so far so the scene keeps the
    // thread, and the app writes no line of its own around the prompt.
    const sized = buildPrompt('She counts the accounts twice.', 'Clara is already at the desk.', {
        povCharacter: 'Clara', pov: 'close third', tense: 'past',
        chapterSoFar: 'The bell rang at midnight.',
        storyText: 'STORY DETAILS:\nGenre: crime\nStyle: spare'
    });
    const sizedUser = sized.messages[1].content;
    assert.ok(sizedUser.includes('\nScene Instructions: She counts the accounts twice.\n'),
        'the beat goes where the scene generator prompt asks for it');
    assert.ok(sizedUser.trim().endsWith('narration and dialogue as contextually'),
        'and the prompt is the last thing sent, with nothing of the app\'s under it');
    assert.ok(!sizedUser.includes('HOW TO WRITE THIS PASSAGE'),
        'so nothing restates the rules, and nothing says where the scene sits');
    assert.ok(!sizedUser.includes('Write about') && !sizedUser.includes('Write the next'),
        'and no word count is asked for');
    assert.ok(sized.messages[0].content.startsWith('You are a helpful writing assistant'),
        'the system half is the scene generator prompt\'s own line');
    assert.ok(sized.messages[0].content.includes('Stay inside Clara: the scene holds only what Clara can see'),
        'with the point of view under it, which is the part that changes with the scene');
    assert.ok(sizedUser.includes('\n\nTHE CHAPTER SO FAR:\nThe bell rang at midnight.'),
        'the chapter written so far rides along, as reference material');
    assert.ok(sizedUser.includes('\n\nPreceding Text:\nClara is already at the desk.\n'),
        'and the scene the writer is in rides in the prompt, under the name it asks for it by');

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
    assert.ok(context.includes('STORY DETAILS:\nSynopsis: A heist in the rain.\nGenre: crime\n'),
        'the project\'s story details go with the prompt, without the style in them');
    assert.ok(context.includes('Writing style:\nStyle: spare'),
        'because the prompt asks for the style by name, and the style goes where it asks');

    // The chapter's own plan reaches the passage by the name the prompt asks for it
    // by. The built-in prompt names the cast and the world too, so the bible block
    // itself is empty: every part of it is carried by the prompt.
    sandbox.db.compendium = rows([{ id: 'clara', title: 'Clara', category: 'characters', body: 'A counter of accounts.' }]);
    const planned = await sandbox.window.Generation.buildBeatPrompt({
        ...app,
        currentScene: { chapterId: 'ch1' },
        chapters: [{ id: 'ch1', title: 'Twelve Accounts', scenes: [], fields: { 'Goal and obstacle': 'She wants the ledger to balance.' } }],
        resolveProsePromptInfo: async () => ({}),
        buildContextFromPanel: async () => ({ compendiumEntries: [], sceneSummaries: [] }),
        resolveCompendiumEntriesFromBeat: async () => [],
        resolveSceneSummariesFromBeat: async () => []
    }, 'She counts the accounts twice.', '');
    const plannedText = planned.messages[1].content;
    const plannedLabels = Array.from(planned.blocks, block => block.label);
    assert.ok(plannedText.includes('THE CHAPTER BEING WRITTEN ("Twelve Accounts"), whose plan this passage serves:'),
        'the chapter\'s plan goes into the prompt\'s {{ plan }}');
    assert.ok(plannedText.includes('Goal and obstacle: She wants the ledger to balance.'),
        'with the plan the outline wrote for it');
    assert.ok(!plannedLabels.includes('Story bible'),
        'and nothing of the bible is sent beside it, since the prompt carries every part');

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
        chapterSoFar: 'The bell rang at midnight.'
    });
    // The order is the caching order: what one request has in common with the next
    // first, what changes with this scene last.
    assert.deepEqual(Array.from(broken.blocks, block => block.label), [
        'System prompt', 'Compendium references', 'Previous scenes', 'The chapter so far', 'Scene prompt'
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

    // The same parts message by message, which is what a provider that caches a
    // request prefix is sent: the head of the prompt that one scene of a chapter
    // shares with the next is marked stable, and nothing else is (see
    // cacheableRequest in src/generation.js).
    const shape = list => Array.from(list, part => [part.role, part.label, part.text, !!part.stable]);
    assert.deepEqual(shape(broken.parts), shape(broken.blocks),
        'the parts are the blocks, message by message');
    assert.deepEqual(Array.from(broken.parts, part => part.stable && part.label).filter(Boolean),
        ['System prompt'], 'and the story the app knows is the only head one scene shares with the next');
    assert.equal(broken.parts.map(part => part.text).join(''),
        broken.messages[0].content + broken.messages[1].content,
        'and read either way the model is sent the same request');
    // A prompt whose head is built from the story as the app knows it marks that
    // head, which is what makes the second scene of a chapter a cache read.
    const withHead = buildPrompt('A beat.', '', {
        povCharacter: 'Clara', pov: 'close third', tense: 'past',
        // A prompt that asks for the beat alone, so the story details and the bible
        // are the app's own blocks rather than carried by the prompt.
        prosePrompt: 'Write the scene.\n{{ plan }}\n\n{{ preceding_text }}',
        storyText: 'STORY DETAILS:\nGenre: crime', bibleText: 'THE STORY BIBLE:\nCAST:\n- Clara'
    });
    assert.deepEqual(Array.from(withHead.blocks, block => block.label),
        ['System prompt', 'Story details', 'Story bible', 'Scene prompt'],
        'the story as the app knows it goes out before the scene\'s own material');
    assert.deepEqual(Array.from(withHead.parts, part => part.stable && part.label).filter(Boolean),
        ['System prompt', 'Story details', 'Story bible'],
        'and that head is what the app says does not change from one scene to the next');

    // What a part the writer's prompt asks for by name is left out of, and the
    // scene's own material always last.
    const late = buildPrompt('She counts the accounts twice.', 'Clara is at the desk.', {
        povCharacter: 'Clara', pov: 'close third', tense: 'past',
        chapterSoFar: 'The bell rang at midnight.'
    });
    assert.deepEqual(Array.from(late.blocks, block => block.label),
        ['System prompt', 'The chapter so far', 'Scene prompt'],
        'the chapter so far is the last thing before the request, since it changes with every scene');

    // The facts a chapter has settled ride with the scene that follows them, as the
    // last reference material before the request: they change as the chapter is
    // written, and they are above the request the one thing that says which hour it
    // is. The text is built by src/modules/settled-facts.js.
    const settled = buildPrompt('She counts the accounts twice.', 'Clara is at the desk.', {
        povCharacter: 'Clara', pov: 'close third', tense: 'past',
        chapterSoFar: 'The bell rang at midnight.',
        settledFacts: 'WHAT THIS CHAPTER HAS ALREADY SETTLED (these are on the page, so a second ' +
            'number beside them would contradict it:\n- 23:44 the bell rang'
    });
    assert.deepEqual(Array.from(settled.blocks, block => block.label),
        ['System prompt', 'The chapter so far', 'Settled facts', 'Scene prompt'],
        'the facts go above the request to write, under the name of their own');
    assert.ok(settled.messages[1].content.includes('- 23:44 the bell rang'));
    assert.ok(settled.messages[1].content.trim().endsWith('narration and dialogue as contextually'),
        'and nothing of the app\'s goes under the prompt itself');
    assert.equal(settled.budget.blocks.find(block => block.label === 'Settled facts').trimmable, false,
        'what the story has settled is not given up to fit a budget');
    assert.ok(!late.messages[1].content.includes('WHAT THIS CHAPTER HAS ALREADY SETTLED'),
        'and a chapter that has settled nothing has no block at all');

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
    assert.ok(sent.trim().endsWith('narration and dialogue as contextually'),
        'and the scene generator prompt is still the last thing sent');
    assert.ok(trimmed.messages[0].content.includes('1st person'), 'the system prompt is never touched');
    assert.equal(trimmed.blocks.filter(block => block.included === false).length, 3,
        'the parts that were given up are marked as not sent');
    assert.equal(trimmed.budget.rawTokens, over.budget.rawTokens, 'the cost before trimming is still reported');

    // The story bible goes with a passage whose scene generator prompt leaves the
    // cast and the world to the app: the cast, the world, and the plan of the chapter
    // being written. The text is built by src/modules/story-bible.js.
    const bibleText = 'THE STORY BIBLE (what this story has already settled: keep these names and ' +
        'facts, and do not contradict them):\nCAST:\n- Mira Vance — A harbour pilot who cannot swim.' +
        '\n\nTHE CHAPTER BEING WRITTEN ("Twelve Accounts"), whose plan this passage serves:\n' +
        'Mira counts the books\nThorne arrives';
    const withBible = buildPrompt('She grabs her coat.', 'Alice sat by the window.', {
        povCharacter: 'Alice', pov: '1st person', tense: 'present',
        storyText: 'STORY DETAILS:\nGenre: crime', bibleText
    });
    assert.deepEqual(Array.from(withBible.blocks, block => block.label), [
        'System prompt', 'Story bible', 'Scene prompt'
    ], 'the bible is a block of its own when the prompt does not ask for the cast and the world');
    assert.ok(withBible.messages[1].content.includes('CAST:\n- Mira Vance — A harbour pilot who cannot swim.'),
        'and it reaches the prompt whole');
    assert.ok(withBible.messages[1].content.includes('Mira counts the books\nThorne arrives'),
        'including the chapter\'s own plan, as the writer wrote it');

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

    // The app writes no line of its own around the prompt: what it knows goes into
    // the prompt's own {{ }} names, and the prompt alone is the request.
    const carried = buildPrompt('She counts the accounts twice.', '', {
        povCharacter: 'Clara', pov: 'close third', tense: 'past',
        storyText: 'STORY DETAILS:\nGenre: crime',
        castText: 'CAST:\n- Clara', worldText: 'WORLD:\n- The Drowned Bell'
    });
    assert.deepEqual(Array.from(carried.blocks, block => block.label),
        ['System prompt', 'Scene prompt']);
    assert.ok(carried.messages[1].content.includes('CAST:\n- Clara') &&
        carried.messages[1].content.includes('WORLD:\n- The Drowned Bell'),
        'and the material it names is in the prompt');

    // The one line of its own the app does write, and the one caller that asks for
    // it: the length a chapter draft asks a scene for. The draft divides the length
    // the chapter's own outline asks for between the chapter's scenes, so it is the
    // app rather than the writer that decided what the scene is worth, and a model
    // that is not told writes a scene of its own length. See SCENE_LENGTH_ASK in
    // src/modules/instructions.js.
    const { SCENE_LENGTH_ASK } = sandbox.window.Instructions;
    const share = SCENE_LENGTH_ASK(700, 3500);
    const expectedShare = 'Length: about 700 words, this scene\'s share of the 3,500 the chapter is ' +
        'planned for. Write the scene to that length and end it there rather than running long, ' +
        'which takes the chapter past the length it was planned for.';
    assert.equal(share, expectedShare, 'the length reads as the writer\'s own numbers');
    assert.equal(SCENE_LENGTH_ASK(500, 0),
        'Length: about 500 words. Write the scene to that length and end it there rather than ' +
        'running long, which takes the chapter past the length it was planned for.',
        'a chapter whose outline names no length is asked for the scene alone');
    assert.ok(SCENE_LENGTH_ASK(1750, 7000).includes('7,000'),
        'and a count of words is written with its thousands marked');
    const lengthSized = buildPrompt('She counts the accounts twice.', '', {
        ...options, lengthText: share, budget: 600, trim: true
    });
    assert.deepEqual(Array.from(lengthSized.blocks, block => block.label).slice(-2),
        ['Scene prompt', 'Length for this scene'],
        'the length goes last, after the writer\'s own prompt');
    const lengthBlock = lengthSized.blocks.find(block => block.label === 'Length for this scene');
    assert.equal(lengthBlock.role, 'user');
    assert.ok(!lengthBlock.trimmable,
        'the request is not the reference material a prompt gives up to stay inside its budget');
    assert.equal(lengthBlock.included, true, 'so a prompt over its budget keeps it');
    assert.ok(lengthSized.messages[1].content.includes(share), 'and it reaches the model');

    // What the chapter draft sends: its own length line, built from the words the
    // dial gives the scene and the length the chapter was planned at. No other
    // caller passes either, so no other caller's prompt carries a line of the app's.
    const drafted = await sandbox.window.Generation.buildBeatPrompt(
        beatApp({}), 'She counts the accounts twice.', '', false, { sceneWords: 700, chapterWords: 3500 });
    assert.ok(drafted.messages[1].content.includes(share),
        'the scene a draft writes is asked for the length its share comes to');
    assert.ok(Array.from(drafted.blocks, block => block.label).includes('Length for this scene'));
    const plain = await sandbox.window.Generation.buildBeatPrompt(beatApp({}), 'A beat.', '');
    assert.ok(!Array.from(plain.blocks, block => block.label).includes('Length for this scene'),
        'while a passage written outside a chapter is asked for none');
    const unknown = await sandbox.window.Generation.buildBeatPrompt(
        beatApp({}), 'A beat.', '', false, { sceneWords: 0, chapterWords: 0 });
    assert.ok(!unknown.messages[1].content.includes('Length: about'),
        'and a caller that divides no length out is asked for none');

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
