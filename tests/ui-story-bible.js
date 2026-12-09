// Story bible: the Generate buttons, from the braindump to the synopsis, the cast,
// the world and the outline. The notes live on the story bible page; each part of
// the story is built on the page that holds it, so the test opens the page of the
// step it drives. The AI is stubbed, so the test covers what the app sends, what it
// does with the answer, and what it leaves alone when the answer is unusable.
const assert = require('node:assert/strict');
const { run, openProject } = require('./browser-fixture');

const PANEL = '#compendium-panel';
const STATUS = '.story-bible-status';
const BUTTONS = '.story-generate-steps .story-generate-button';
const STEP_IMPORTS = '.story-generate-steps .story-import-button';
const CANCEL = '.story-status-row .btn';
const BRAINDUMP = '#storyBraindump';

// Which page carries the step that builds each part of the story
const PAGE_OF = { characters: 'cast', worldbuilding: 'worldbuilding', outline: 'outline' };
const LABEL_OF = {
    characters: 'Generate characters',
    worldbuilding: 'Generate worldbuilding',
    outline: 'Generate outline'
};

const BRAINDUMP_TEXT = 'A harbour town, a bell that rings for the drowned, and a woman who was there.';
const SYNOPSIS_TEXT = 'Mira Vance must ring the bell for a man the town believes drowned, ' +
    'and put the account books straight before the tide turns.';

const CAST = `Name: Mira Vance
Role: Protagonist
Summary: A harbour pilot who cannot swim.
Pronouns: she/her
Groups: The Harbour Watch
Personality: Dry, watchful.
Motivations: She wants the record put straight.
Internal Conflict: She would have to admit what she did the night of the wreck.
Character Arc: From the edge of town to the middle of it.
Physical Description: Tall, weather-beaten.
Dialogue Style: Short sentences.

Name: Thorne
Role: Antagonist
Summary: The man the town believes drowned.
Motivations: To keep the account books shut.
Description: He is living above the chandlery.`;

const WORLD = `Name: The Bell Docks
Category: places
Role: setting
Summary: Where the town keeps its boats.
Sensory Description: Tar, rope and cold iron.
Location: The north end of the harbour.

Name: The Tide Almanac
Category: items
Role: technology
Summary: A printed table of tides and debts.
Effect on Society: Every pilot in the town sails by it.

Name: The Wreck of the Marigold
Category: lore
Role: key_event
Summary: Twelve men drowned.
When it happened: Eleven years before the story opens.
Implications: Nobody agrees on what the bell was ringing for.`;

const OUTLINE = `Name: 1 - Twelve Accounts
Goal and obstacle: Clara wants to know who is betting on the dead. (Constraint: Open on the bet, already live.)
Beats: Open on the bet, already live; Clara counts the accounts twice; she checks the news and there is nothing.
Information released: The ledger is in Thorne's handwriting.
What Mira believes at the end: Someone arranged for Thorne to be declared dead.
Closing image or hook: The bell rings twice, at midnight.
Length and POV reminder: ~3,500 words, close third, past tense, only scenes Mira is in.

Name: 2 - The Number on the Whiteboard
Goal and obstacle: Leo wants the board wiped.
Beats: Leo maps St. Jude in his head; he checks the almanac.
What Leo believes at the end: The numbers do not add up.
Length and POV reminder: ~2,500 words, first person, present tense.`;

const ANSWERS = [
    { match: 'Write the synopsis of this story', text: SYNOPSIS_TEXT },
    { match: 'Write the main cast', text: CAST },
    { match: 'Write the places, items and lore', text: WORLD },
    { match: 'Outline this story as chapters', text: OUTLINE }
];

// Replace the AI with answers keyed by the instruction each step sends, and keep
// every prompt so the test can read what the app asked for.
const stubAnswers = (page, answers) => page.evaluate(answers => {
    window.__prompts = [];
    window.Generation.streamGeneration = async (prompt, emit) => {
        const user = prompt.find(message => message.role === 'user').content;
        window.__prompts.push(user);
        const answer = answers.find(item => user.includes(item.match));
        if (!answer) throw new Error(`no stubbed answer for: ${user.slice(0, 80)}`);
        // Answer in pieces, the way a stream arrives.
        for (const piece of answer.text.match(/[\s\S]{1,60}/g) || []) emit(piece);
        return { text: answer.text };
    };
}, answers);

const prompts = page => page.evaluate(() => window.__prompts);

const status = async page => (await page.locator(STATUS).textContent()).trim();

async function waitForStatus(page, wanted) {
    try {
        await page.waitForFunction(({ sel, text }) =>
            (document.querySelector(sel)?.textContent || '').includes(text), { sel: STATUS, text: wanted });
    } catch (e) {
        throw new Error(`the status line never said ${JSON.stringify(wanted)}; it says ` +
            `${JSON.stringify(await status(page).catch(() => '<none>'))}`);
    }
    return status(page);
}

// Alpine writes its x-show through a scheduler tick, so wait for the DOM to
// catch up with the state rather than reading it the instant it changes.
const waitForShown = (page, selector, shown) => page.waitForFunction(({ selector, shown }) => {
    const element = document.querySelector(selector);
    return !!element && (getComputedStyle(element).display !== 'none') === shown;
}, { selector, shown });

// Answer the next confirmation ourselves, so the test can read it.
const answerConfirm = (page, choice = true) => page.evaluate(choice => {
    window.__confirmMessage = '';
    window.confirm = message => { window.__confirmMessage = message; return choice; };
}, choice);

const confirmMessage = page => page.evaluate(() => window.__confirmMessage);

const savedStory = (page, projectId) =>
    page.evaluate(async id => (await db.projects.get(id)).story || null, projectId);

const entriesOf = (page, projectId) => page.evaluate(async id => {
    const rows = await db.compendium.where('projectId').equals(id).toArray();
    return rows
        .sort((a, b) => (a.order || 0) - (b.order || 0) || String(a.title).localeCompare(String(b.title)))
        .map(entry => ({
            category: entry.category, title: entry.title, summary: entry.summary, fields: entry.fields
        }));
}, projectId);

const chaptersAndScenes = (page, projectId) => page.evaluate(async id => {
    const chapters = await db.chapters.where('projectId').equals(id).toArray();
    const scenes = await db.scenes.where('projectId').equals(id).toArray();
    return chapters
        .sort((a, b) => (a.order || 0) - (b.order || 0))
        .map(chapter => ({
            title: chapter.title,
            fields: chapter.fields || {},
            scenes: scenes.filter(scene => scene.chapterId === chapter.id)
                .sort((a, b) => (a.order || 0) - (b.order || 0))
                .map(scene => ({ title: scene.title, summary: scene.summary, pov: scene.pov,
                    tense: scene.tense, povCharacter: scene.povCharacter }))
        }));
}, projectId);

async function openCompendium(page, mode = 'story') {
    await page.evaluate(async wanted => {
        const app = window.__test.getApp();
        app.showCodexPanel = false;
        await app.openCompendium(wanted);
    }, mode);
    await page.waitForFunction(wanted => window.__test.getApp().showCodexPanel &&
        window.__test.getApp().codexPanelMode === wanted, mode);
}

// The Generate button of one part of the story, on the page that holds it
async function generateButton(page, step) {
    await openCompendium(page, PAGE_OF[step]);
    return page.locator(`${BUTTONS}:text-is("${LABEL_OF[step]}")`);
}

// Build one part of the story: open its page and press its Generate button
async function build(page, step) {
    const button = await generateButton(page, step);
    await button.click();
}

run(async page => {
    const { project } = await openProject(page);
    await openCompendium(page);
    await page.waitForSelector(`${PANEL} .story-details`, { state: 'visible' });

    // The story bible is the notes and nothing else: no step, no list.
    assert.equal(await page.locator(`${PANEL} .story-generate-steps:visible`).count(), 0,
        'the story bible page holds the notes alone');
    assert.equal(await page.locator(`${PANEL} .compendium-panel-body`).isVisible(), false,
        'and no entry list');
    assert.equal(await page.locator('.story-details textarea').count(), 4,
        'the braindump, the synopsis, the style examples and the banned words are the notes');
    assert.equal(await page.locator('.story-details input').count(), 2, 'with the genre and the style');
    assert.equal((await page.locator('.story-label-row .story-generate-button').textContent()).trim(), 'Generate',
        'the synopsis has its own Generate button');

    // Each part of the story is built on the page that holds it, one step each,
    // and the step that writes a sheet carries its Import.
    await openCompendium(page, 'cast');
    assert.deepEqual(await page.locator('.story-generate-steps .story-step-what strong:visible').allTextContents(),
        ['Characters'], 'the cast page builds the cast');
    assert.deepEqual(await page.locator(`${STEP_IMPORTS}:visible`).allTextContents(), ['Import characters'],
        'and imports the character sheet');
    const idleCast = await generateButton(page, 'characters');
    assert.equal(await idleCast.isDisabled(), true,
        'nothing can be built before the notes are written');
    assert.match(await idleCast.getAttribute('title'), /braindump or a synopsis/,
        'and the button says what it is waiting for');
    await openCompendium(page, 'worldbuilding');
    assert.deepEqual(await page.locator('.story-generate-steps .story-step-what strong:visible').allTextContents(),
        ['Worldbuilding'], 'the worldbuilding page builds the world');
    assert.equal(await (await generateButton(page, 'worldbuilding')).isDisabled(), true);
    await openCompendium(page, 'outline');
    assert.deepEqual(await page.locator('.story-generate-steps .story-step-what strong:visible').allTextContents(),
        ['Outline'], 'the outline page builds the outline');
    assert.equal(await (await generateButton(page, 'outline')).isDisabled(), true);
    // A project with no outline rows says where they come from.
    assert.equal(await page.locator('.outline-page-row').count(), 0, 'and holds no rows yet');
    await page.waitForSelector(`${PANEL} .outline-page-empty`, { state: 'visible' });

    // The braindump, then the genre, wake the steps up.
    await openCompendium(page, 'story');
    await page.fill(BRAINDUMP, BRAINDUMP_TEXT);
    await page.locator(BRAINDUMP).blur();
    await page.fill('#storyGenre', 'literary mystery');
    await page.locator('#storyGenre').blur();
    await page.waitForFunction(() => window.__test.getApp().storySaveStatus === 'Saved');
    assert.equal(await page.locator('.story-details .story-count').textContent(), '2 of 6 filled');
    const castButton = await generateButton(page, 'characters');
    assert.equal(await castButton.isDisabled(), false);
    assert.match(await castButton.getAttribute('title'), /Compendium/,
        'a live button says what it does');
    assert.equal(await (await generateButton(page, 'outline')).isDisabled(), false,
        'an outline can be built from a braindump alone');

    await stubAnswers(page, ANSWERS);

    // Synopsis: the answer lands in the field and on the project.
    await openCompendium(page, 'story');
    await page.locator('.story-label-row .story-generate-button').click();
    assert.equal(await waitForStatus(page, 'Synopsis written'), 'Synopsis written');
    assert.equal(await page.locator('#storySynopsis').inputValue(), SYNOPSIS_TEXT);
    assert.equal((await savedStory(page, project.id)).synopsis, SYNOPSIS_TEXT,
        'the generated synopsis is saved with the project');
    assert.equal(await page.locator('.story-details .story-count').textContent(), '3 of 6 filled');

    // Characters: confirmed first, then added as character entries.
    await answerConfirm(page);
    await build(page, 'characters');
    assert.equal(await waitForStatus(page, 'Added 2 entries'),
        'Added 2 entries (2 new) to the Compendium');
    assert.equal(await confirmMessage(page),
        'Add 2 entries to the Compendium? (2 new, 0 replacing an existing name)');
    const cast = (await entriesOf(page, project.id)).filter(entry => entry.category === 'characters');
    assert.deepEqual(cast.map(entry => entry.title), ['Mira Vance', 'Thorne']);
    assert.equal(cast[0].summary, 'A harbour pilot who cannot swim.');
    assert.equal(cast[0].fields.Pronouns, 'she/her');
    assert.equal(cast[0].fields['Internal Conflict'],
        'She would have to admit what she did the night of the wreck.');
    assert.equal(cast[1].fields.Description, 'He is living above the chandlery.');
    assert.ok((await page.locator(`${PANEL} .comp-entry-title`).allTextContents()).includes('Mira Vance'),
        'the new entries are listed in the half that is open');

    // Worldbuilding: filed by Category, listed in the other half.
    await build(page, 'worldbuilding');
    assert.equal(await waitForStatus(page, 'Added 3 entries'), 'Added 3 entries (3 new) to Worldbuilding');
    const world = (await entriesOf(page, project.id)).filter(entry => entry.category !== 'characters');
    assert.deepEqual(world.map(entry => [entry.category, entry.title]), [
        ['places', 'The Bell Docks'], ['items', 'The Tide Almanac'], ['lore', 'The Wreck of the Marigold']
    ], 'each element lands in the category its Role names');
    assert.equal(world[0].fields.Location, 'The north end of the harbour.');
    assert.equal(world[2].fields['When it happened'], 'Eleven years before the story opens.');
    await openCompendium(page, 'worldbuilding');
    await page.waitForFunction(() => window.__test.getApp().openCompCategories.includes('places'));
    assert.deepEqual(await page.locator(`${PANEL} .comp-entry-title`).allTextContents(),
        ['The Bell Docks', 'The Tide Almanac', 'The Wreck of the Marigold'],
        'the generated entries are listed in the Worldbuilding half');

    // Outline: chapters with their fields, one scene per beat.
    await build(page, 'outline');
    assert.equal(await waitForStatus(page, 'Added 2 chapters'),
        'Added 2 chapters (2 new, 0 updated) and 5 new scenes');
    assert.equal(await page.locator('.outline-notice span').textContent(),
        'Added 2 chapters (2 new, 0 updated) and 5 new scenes',
        'the result also shows above the editor');
    const outline = await chaptersAndScenes(page, project.id);
    assert.deepEqual(outline.map(chapter => chapter.title),
        ['First chapter', '1 - Twelve Accounts', '2 - The Number on the Whiteboard'],
        'the generated chapters join the ones the project already had');
    const [first, second] = outline.slice(1);
    assert.equal(first.fields['Goal and obstacle'], 'Clara wants to know who is betting on the dead.');
    assert.equal(first.fields.Constraint, 'Open on the bet, already live.');
    assert.equal(first.fields['POV Character'], 'Mira');
    assert.equal(first.fields['Closing image or hook'], 'The bell rings twice, at midnight.');
    assert.equal(second.fields.Belief, 'The numbers do not add up.');
    assert.deepEqual(first.scenes.map(scene => scene.title),
        ['Open on the bet, already live', 'Clara counts the accounts twice',
            'she checks the news and there is nothing.'],
        'every beat is a scene');
    assert.deepEqual(first.scenes.map(scene => scene.summary), [
        'Open on the bet, already live', 'Clara counts the accounts twice',
        'she checks the news and there is nothing.'
    ]);
    assert.deepEqual([first.scenes[0].pov, first.scenes[0].tense, first.scenes[0].povCharacter],
        ['3rd person limited', 'past', 'Mira'], 'the reminder line sets the POV');
    assert.deepEqual([second.scenes[0].pov, second.scenes[0].tense],
        ['1st person', 'present']);
    assert.deepEqual(await page.evaluate(() => window.__test.getApp().chapters.map(c => c.title)),
        ['First chapter', '1 - Twelve Accounts', '2 - The Number on the Whiteboard'],
        'the open project picks the new chapters up');

    // The outline page is the outline the project holds: one editable row per
    // chapter, each in the sheet's own text, and a save writes the edit back.
    assert.deepEqual(await page.locator('.outline-page-row-name').allTextContents(),
        ['1 - Twelve Accounts', '2 - The Number on the Whiteboard'],
        'the outline page lists the rows the project holds');
    assert.equal(await page.locator('.outline-page-row-text').count(), 2, 'one box of text each');
    const rowText = await page.locator('.outline-page-row-text').first().inputValue();
    assert.match(rowText, /^Goal and obstacle: /, 'the row opens with its own columns');
    assert.match(rowText, /Beats: Open on the bet, already live/, 'and carries its beats');
    await page.locator('.outline-page-row-text').first()
        .fill(rowText.replace('Clara counts the accounts twice', 'Clara counts the accounts three times'));
    await page.locator('.outline-page-row').first().locator('button:text-is("Save")').click();
    await page.waitForFunction(() =>
        (window.__test.getApp().outlinePanelStatus || '').includes('Saved'));
    const keptRow = await page.evaluate(() => window.__test.getApp().outlineRows()[0]);
    assert.ok(keptRow.beats.includes('Clara counts the accounts three times'),
        'the edit is the row\'s beat');
    assert.equal(keptRow.name, '1 - Twelve Accounts', 'and the row keeps the name a chapter links to');

    // What the app asked for: the notes above each step, and what is already on
    // file, so a second run does not write the same cast twice.
    const sent = await prompts(page);
    assert.equal(sent.length, 4);
    assert.ok(sent[0].includes('BRAINDUMP (the writer\'s raw notes):\n' + BRAINDUMP_TEXT),
        'the synopsis is written from the braindump');
    assert.ok(sent[0].includes('GENRE: literary mystery'));
    assert.ok(sent[0].includes('Write the synopsis of this story'));
    assert.ok(sent[1].includes('SYNOPSIS:\n' + SYNOPSIS_TEXT), 'the cast is written from the synopsis');
    assert.ok(sent[2].includes('CHARACTERS ALREADY ON FILE:\n- Mira Vance — A harbour pilot who cannot swim.'),
        'the world is written around the cast');
    assert.ok(sent[3].includes('WORLD ELEMENTS ALREADY ON FILE'), 'the outline is written around the world');
    assert.ok(sent[3].includes('CHAPTERS ALREADY IN THE PROJECT'));
    assert.ok(sent[3].includes('- First chapter'));

    // The page covers the editor while it is open, so it goes before a beat is
    // written from the editor.
    await page.locator(`${PANEL} button:text-is("Back to the editor")`).click();
    await page.waitForFunction(() => !window.__test.getApp().showCodexPanel);

    // What a passage written afterwards carries: the bible. The cast, the world and
    // the plan of the chapter the scene is in go with a beat, whether or not the
    // beat names anyone, so the prose keeps to the story the writer built.
    const scene = await page.evaluate(async () => {
        const app = window.__test.getApp();
        const chapters = await db.chapters.where('projectId').equals(app.currentProject.id).toArray();
        const chapter = chapters.find(row => row.title === '1 - Twelve Accounts');
        const scenes = await db.scenes.where('projectId').equals(app.currentProject.id).toArray();
        const mine = scenes.filter(row => row.chapterId === chapter.id)
            .sort((one, other) => (one.order || 0) - (other.order || 0))[0];
        await app.loadScene(mine.id);
        return mine.id;
    });
    await page.waitForFunction(id => window.__test.getApp().currentScene?.id === id, scene);
    // The prose is written scene by scene now, so the prompt the chapter draft
    // would send for this scene is the one the bible rides with.
    const passage = await page.evaluate(async () => {
        const app = window.__test.getApp();
        const chapter = (app.chapters || []).find(row => row.title === '1 - Twelve Accounts');
        const prompt = await window.ChapterDraft.promptForScene(
            app, chapter, app.currentScene.id, chapter.fields || {});
        return prompt.messages.find(message => message.role === 'user').content;
    });
    assert.ok(passage.includes('CAST:\n- Mira Vance — A harbour pilot who cannot swim.\n' +
        '- Thorne — The man the town believes drowned.'), 'with the cast on file, one line each');
    assert.ok(passage.includes('WORLD:\n- The Bell Docks (places) — Where the town keeps its boats.'),
        'and the world, in the half each element belongs to');
    assert.ok(passage.includes('THE CHAPTER BEING WRITTEN ("1 - Twelve Accounts"), whose plan this passage serves:'),
        'and the plan of the chapter the scene is written for, which the prompt asks for by {{ plan }}');
    assert.ok(!passage.includes('THE STORY BIBLE'),
        'and no block of the app\'s beside it: a prompt that carries the cast and the world has the ' +
        'story in it');
    assert.ok(!passage.includes('BEAT TO EXPAND:') && !passage.includes('HOW TO WRITE THIS PASSAGE'),
        'so the beat rides in the prompt itself rather than under a heading of the app\'s');
    assert.ok(passage.includes('Length: about '),
        'and the one line the app does write under it is the length the chapter draft asks a scene ' +
        'for, which is a share of the chapter\'s own length rather than anything about the story');

    // An entry the Compendium editor wrote has no summary and no body: its text is in
    // its sheet fields, which is the only place the character is described. A prompt
    // sent the bare name describes nobody, so the sheet is what has to go with it.
    const entriesBefore = (await entriesOf(page, project.id)).length;
    const withSheet = await page.evaluate(async () => {
        const app = window.__test.getApp();
        const id = 'entry-written-in-the-editor';
        await db.compendium.add({
            id, projectId: app.currentProject.id, category: 'characters', title: 'Sable Marr',
            summary: '', body: '', tags: [],
            fields: { Role: 'protagonist', 'Dialogue Style': 'Clipped, exact.' }
        });
        const chapter = (app.chapters || []).find(row => row.title === '1 - Twelve Accounts');
        const prompt = await window.ChapterDraft.promptForScene(
            app, chapter, app.currentScene.id, chapter.fields || {});
        await db.compendium.delete(id);
        return prompt.messages.find(message => message.role === 'user').content;
    });
    assert.ok(withSheet.includes('- Sable Marr\n  Role: protagonist\n  Dialogue Style: Clipped, exact.'),
        'an entry whose text is in its sheet fields carries the sheet, not its name alone');
    assert.equal((await entriesOf(page, project.id)).length, entriesBefore,
        'and the entry the check added is gone again');

    // The rest of the story bible steps are driven from their pages again.
    await openCompendium(page, 'story');
    await page.waitForFunction(() => window.__test.getApp().showCodexPanel);

    // The other prompts carry the bible too: a read of the draft is against the
    // story as it stands, and so is the chat. A conversation is not a passage, so
    // the chat carries the cast and the world but leaves the chapter's plan out.
    const feedback = await page.evaluate(async () =>
        (await window.DraftFeedback.readDraft(window.__test.getApp(), 'scene')).context.join('\n'));
    assert.ok(feedback.includes('CAST:\n- Mira Vance — A harbour pilot who cannot swim.'),
        'a note on the draft leans on the cast on file');
    assert.ok(feedback.includes('THE CHAPTER BEING WRITTEN ("1 - Twelve Accounts")'),
        'and on the plan of the chapter the scene belongs to');

    const chat = await page.evaluate(async () =>
        (await window.workshopChat.buildWorkshopPrompt(window.__test.getApp(), 'Is the middle working?'))
            .map(message => message.content).join('\n'));
    assert.ok(chat.includes('CAST:\n- Mira Vance — A harbour pilot who cannot swim.'),
        'and the chat talks with the cast on file');
    assert.ok(chat.includes('WORLD:\n- The Bell Docks (places) — Where the town keeps its boats.'),
        'and its world');
    assert.ok(!chat.includes('THE CHAPTER BEING WRITTEN'),
        'but a plan is written to, and a chat is a conversation');

    await stubAnswers(page, ANSWERS);

    // Running characters again updates the same two entries.
    await answerConfirm(page);
    await build(page, 'characters');
    assert.equal(await waitForStatus(page, 'Added 2 entries (0 new, 2 updated)'),
        'Added 2 entries (0 new, 2 updated) to the Compendium');
    assert.equal(await confirmMessage(page),
        'Add 2 entries to the Compendium? (0 new, 2 replacing an existing name)');
    assert.deepEqual((await entriesOf(page, project.id)).filter(entry => entry.category === 'characters')
        .map(entry => entry.title), ['Mira Vance', 'Thorne'], 'no character is duplicated');

    // Declining the confirmation leaves the project alone.
    await answerConfirm(page, false);
    await build(page, 'characters');
    assert.equal(await waitForStatus(page, 'Nothing was added'), 'Nothing was added');
    assert.deepEqual((await entriesOf(page, project.id)).filter(entry => entry.category === 'characters')
        .map(entry => entry.title), ['Mira Vance', 'Thorne']);

    // An answer that cannot be read says so, and adds nothing.
    await answerConfirm(page);
    await stubAnswers(page, [{ match: 'Write the main cast', text: 'I am afraid I cannot help with that.' }]);
    await build(page, 'characters');
    const failure = await waitForStatus(page, 'The answer held no characters');
    assert.match(failure, /Try again, or ask a bigger model/);
    assert.deepEqual((await entriesOf(page, project.id)).filter(entry => entry.category === 'characters')
        .map(entry => entry.title), ['Mira Vance', 'Thorne'], 'a broken answer changes nothing');

    // Cancel stops a generation that is still running.
    await page.evaluate(() => {
        window.Generation.streamGeneration = (prompt, emit, app, { signal }) => new Promise((resolve, reject) => {
            const stop = () => reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
            if (signal.aborted) return stop();
            signal.addEventListener('abort', stop);
        });
    });
    await build(page, 'worldbuilding');
    await waitForStatus(page, 'Generating the worldbuilding');
    // The line reports progress, and Cancel is offered, while it runs.
    await waitForShown(page, STATUS, true);
    await waitForShown(page, CANCEL, true);
    await page.locator(CANCEL).click();
    assert.equal(await waitForStatus(page, 'Generation cancelled'), 'Generation cancelled');
    assert.equal(await page.evaluate(() => window.__test.getApp().storyBibleBusy), false,
        'the buttons come back');
    await waitForShown(page, CANCEL, false); // and the Cancel button goes
    assert.equal((await entriesOf(page, project.id)).length, 5, 'nothing was written');

    // A project with no notes cannot generate, and says why.
    await page.evaluate(() => { delete window.confirm; }); // the fixture accepts dialogs again
    const other = await page.evaluate(async () => {
        const created = await window.__test.seedProject('Second story');
        await window.__test.getApp().openProject(created.id);
        return created.id;
    });
    await page.waitForFunction(id => window.__test.getApp().currentProject?.id === id, other);
    await openCompendium(page, 'story');
    const emptyCast = await generateButton(page, 'characters');
    assert.equal(await emptyCast.isDisabled(), true);
    assert.match(await emptyCast.getAttribute('title'), /braindump or a synopsis/);
    assert.equal((await entriesOf(page, other)).length, 0, 'and it was left alone');

    console.log('Story bible generation: the synopsis, the cast, the world and the outline passed.');
});
