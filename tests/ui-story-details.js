// Story details: the synopsis, genre, style and style examples edited in the
// Compendium panel, saved onto the project and sent with every prose and
// workshop prompt. The same test covers the `notes` category living on as
// `synopsis`.
const assert = require('node:assert/strict');
const { run, openProject } = require('./browser-fixture');

const PANEL = '#compendium-panel';
const BRAINDUMP = '#storyBraindump';
const SYNOPSIS = '#storySynopsis';
const GENRE = '#storyGenre';
const STYLE = '#storyStyle';
const STYLE_EXAMPLES = '#storyStyleExamples';

const savedStory = (page, projectId) =>
    page.evaluate(async id => (await db.projects.get(id)).story || null, projectId);

const fieldValues = page =>
    Promise.all([BRAINDUMP, SYNOPSIS, GENRE, STYLE, STYLE_EXAMPLES].map(sel => page.locator(sel).inputValue()));

const countLabel = async page => (await page.locator('.story-details .story-count').textContent()).trim();

// The user content of the next prose prompt, as generation builds it.
const prosePrompt = page => page.evaluate(async () => {
    const built = await window.Generation.buildBeatPrompt(window.__test.getApp(), 'She checks the news.', '');
    return built.messages.find(message => message.role === 'user').content;
});

// Everything the workshop would send with a plain message.
const workshopPrompt = page => page.evaluate(async () => {
    const messages = await window.workshopChat.buildWorkshopPrompt(window.__test.getApp(), 'hello');
    return messages.map(message => message.content).join('\n');
});

// Always end with the panel open on the wanted half, its lists loaded. The panel
// is closed first: asking for the other half of an open panel hands the switch to
// the unsaved-changes guard, which returns before the half has loaded.
async function openCompendium(page, mode = 'characters') {
    await page.evaluate(async wanted => {
        const app = window.__test.getApp();
        app.showCodexPanel = false;
        await app.openCompendium(wanted);
    }, mode);
    await page.waitForFunction(wanted => window.__test.getApp().showCodexPanel &&
        window.__test.getApp().codexPanelMode === wanted, mode);
}

// One field at a time: each saves itself when it loses focus.
async function setStory(page, values) {
    for (const [selector, value] of [[BRAINDUMP, values.braindump], [SYNOPSIS, values.synopsis],
        [GENRE, values.genre], [STYLE, values.style], [STYLE_EXAMPLES, values.styleExamples]]) {
        if (value === undefined) continue;
        await page.fill(selector, value);
        await page.locator(selector).blur();
        await page.waitForFunction(() => window.__test.getApp().storySaveStatus === 'Saved');
    }
}

const STORY = 'A betting scandal in a city that never sleeps.';
const EXAMPLES = 'Rain on the window. Nobody spoke for a while.';

run(async page => {
    const { project } = await openProject(page);

    // The Compendium half carries the story details, above the entry list.
    await openCompendium(page);
    await page.waitForSelector(`${PANEL} .story-details`, { state: 'visible' });
    assert.deepEqual(await page.locator('.story-details .story-row label').allTextContents(),
        ['Braindump', 'Synopsis', 'Genre', 'Style', 'Style examples'], 'the five options sit under one heading');
    assert.equal(await countLabel(page), '0 of 5 filled');
    assert.deepEqual(await page.locator(`${PANEL} .comp-category-label`).allTextContents(),
        ['characters', 'synopsis'], 'the notes category is now synopsis');
    assert.deepEqual(await page.evaluate(() => window.__test.getApp().compendiumCategories),
        ['characters', 'places', 'items', 'lore', 'synopsis'], 'and the app list names it once');
    assert.equal(await savedStory(page, project.id), null, 'a new project carries no story details');
    assert.ok(!(await prosePrompt(page)).includes('STORY DETAILS'), 'so its prompts have no story block');

    // Each field is editable and saves itself onto the project.
    await setStory(page, { synopsis: STORY });
    assert.deepEqual(await savedStory(page, project.id), { synopsis: STORY });
    await setStory(page, { genre: 'near-future thriller' });
    await setStory(page, { style: 'close third, dry and spare' });
    await setStory(page, { styleExamples: EXAMPLES });
    assert.deepEqual(await savedStory(page, project.id), {
        synopsis: STORY, genre: 'near-future thriller', style: 'close third, dry and spare',
        styleExamples: EXAMPLES
    }, 'all four land on the project record');
    assert.equal(await countLabel(page), '4 of 5 filled');
    assert.equal((await page.locator('.story-save-status').textContent()).trim(), 'Saved');

    // The braindump is saved with them, and stands aside while there is a
    // synopsis to send. It is the seed the story bible generates from.
    await setStory(page, { braindump: BRAINDUMP });
    assert.equal((await savedStory(page, project.id)).braindump, BRAINDUMP,
        'the braindump lands on the project record');
    assert.equal(await countLabel(page), '5 of 5 filled');

    // Both prompts carry the fields, the style examples last.
    const prose = await prosePrompt(page);
    assert.ok(prose.includes('STORY DETAILS:\nSynopsis: ' + STORY + '\nGenre: near-future thriller\n' +
        'Style: close third, dry and spare\nStyle examples: ' + EXAMPLES),
    `the prose prompt carries the details, saw:\n${prose}`);
    assert.ok(!prose.includes('Braindump:'), 'and leaves the notes behind the synopsis out');
    const workshop = await workshopPrompt(page);
    assert.ok(workshop.includes('STORY DETAILS:\nSynopsis: ' + STORY), 'the workshop prompt carries them too');
    assert.ok(workshop.includes('Style: close third, dry and spare'));
    assert.ok(workshop.includes('Style examples: ' + EXAMPLES), 'including the examples of the voice');

    // A field emptied leaves the project, and the prompt, clean.
    await setStory(page, { genre: '' });
    assert.deepEqual(await savedStory(page, project.id), {
        braindump: BRAINDUMP, synopsis: STORY, style: 'close third, dry and spare', styleExamples: EXAMPLES
    });
    assert.equal(await countLabel(page), '4 of 5 filled');
    const proseWithoutGenre = await prosePrompt(page);
    assert.ok(!proseWithoutGenre.includes('Genre:'), 'an empty field is not sent');
    assert.ok(proseWithoutGenre.includes('Style: close third, dry and spare'));
    await setStory(page, { genre: 'near-future thriller' });

    // The worldbuilding half has no story details.
    await openCompendium(page, 'worldbuilding');
    assert.equal(await page.locator('.story-details').isVisible(), false,
        'the story details belong to the Compendium half');

    // Closing and reopening the project brings the saved details back.
    await page.evaluate(async () => { await window.__test.getApp().backToProjects(); });
    await page.waitForFunction(() => !window.__test.getApp().currentProject);
    await page.evaluate(async id => { await window.__test.getApp().openProject(id); }, project.id);
    await page.waitForFunction(id => window.__test.getApp().currentProject?.id === id, project.id);
    await openCompendium(page);
    assert.deepEqual(await fieldValues(page),
        [BRAINDUMP, STORY, 'near-future thriller', 'close third, dry and spare', EXAMPLES],
        'the panel shows what was saved');

    // Another project keeps its own, empty, details.
    const other = await page.evaluate(async () => {
        const created = await window.__test.seedProject('Second story');
        await window.__test.getApp().openProject(created.id);
        return created.id;
    });
    await page.waitForFunction(id => window.__test.getApp().currentProject?.id === id, other);
    await openCompendium(page);
    assert.deepEqual(await fieldValues(page), ['', '', '', '', ''],
        'a project without details shows empty fields');
    assert.equal(await countLabel(page), '0 of 5 filled');
    assert.ok(!(await prosePrompt(page)).includes('STORY DETAILS'),
        'and the other project\'s prompts are untouched');

    // An entry filed under the old category moves over when the panel opens.
    await page.evaluate(async () => {
        await db.compendium.add({
            id: `legacy-${Date.now()}`, projectId: window.__test.getApp().currentProject.id,
            category: 'notes', title: 'Kept from before the rename', body: 'Still here.',
            tags: [], fields: {}, created: new Date(), modified: new Date(), order: 0
        });
    });
    await openCompendium(page);
    const renamed = await page.evaluate(async () => {
        const app = window.__test.getApp();
        const entries = await db.compendium.where('projectId').equals(app.currentProject.id).toArray();
        return { categories: entries.map(entry => entry.category), counts: app.compendiumCounts };
    });
    assert.deepEqual(renamed.categories, ['synopsis'], 'the old notes entry is filed as synopsis');
    assert.equal(renamed.counts.synopsis, 1, 'and the synopsis category counts it');
    assert.equal(renamed.counts.notes, undefined, 'nothing is left under notes');

    // The entry is listed and editable under the new category.
    await page.locator(`${PANEL} .comp-category`, { hasText: 'synopsis' }).click();
    await page.waitForFunction(() => (window.__test.getApp().compendiumLists.synopsis || []).length === 1);
    assert.deepEqual(await page.locator(`${PANEL} .comp-entry-title`).allTextContents(),
        ['Kept from before the rename'], 'the entry is listed under synopsis');
    await page.locator(`${PANEL} .comp-entry-title`).click();
    await page.waitForFunction(() => window.__test.getApp().currentCompEntry?.title === 'Kept from before the rename');
    assert.equal(await page.locator(`${PANEL} .comp-editor-body`).inputValue(), 'Still here.',
        'and its body is still editable');

    console.log('Story details, the prompts that carry them and the synopsis category passed.');
});
