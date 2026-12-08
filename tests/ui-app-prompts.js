// The app's own prompts, read in the Prompts panel: the wording each step sends
// when the writer has saved no prompt of their own. A step whose wording a saved
// prompt can replace is copied into the writer's own prompts; the steps the app
// keeps for itself are read, and put on the clipboard.
const assert = require('node:assert/strict');
const { run, openProject } = require('./browser-fixture');

const PANEL = '.prompts-panel.open';
const TOGGLE = 'button:has-text("The app\'s own prompts")';
const CARDS = `${PANEL} .app-prompt:visible`;

// What the panel is showing, entry by entry: the name, the copy button's word and
// the wording in each box under it.
const shown = page => page.evaluate(() => [...document.querySelectorAll('.app-prompts .app-prompt')]
    .map(card => ({
        name: card.querySelector('strong').textContent.trim(),
        button: card.querySelector('.app-prompt-copy').textContent.trim(),
        parts: [...card.querySelectorAll('pre')].map(pre => pre.textContent)
    })));

const listed = page => page.evaluate(() => window.__test.getApp().appPromptList()
    .map(entry => ({ id: entry.id, name: entry.name, replaceable: !!entry.category })));

const status = page => page.locator(`${PANEL} .app-prompts-status`).textContent();

const ownPrompts = (page, projectId) => page.evaluate(async id => {
    const rows = await db.prompts.where('projectId').equals(id).toArray();
    return rows.map(row => ({ category: row.category, title: row.title, content: row.content }));
}, projectId);

run(async page => {
    const { project } = await openProject(page);

    // The panel opens on the writer's own prompts: the app's own are behind a button.
    await page.evaluate(() => { window.__test.getApp().showPromptsPanel = true; });
    await page.waitForSelector(PANEL);
    await page.locator(`${PANEL} .comp-category`).first().waitFor({ state: 'visible' });
    assert.equal(await page.locator(`${PANEL} .app-prompts`).isVisible(), false,
        'the app\'s own prompts are not shown until they are asked for');
    assert.equal(await page.locator(`${PANEL} .comp-category`).first().isVisible(), true,
        'the writer\'s own prompts are what the panel shows first');

    await page.locator(TOGGLE).click();
    await page.waitForSelector(CARDS);
    await page.locator(`${PANEL} .comp-category`).first().waitFor({ state: 'hidden' });
    assert.equal(await page.locator(`${PANEL} .comp-category`).first().isVisible(), false,
        'the writer\'s own list gives way to the app\'s');

    // Every step is there, in order, with the word that says what can be done with it.
    const entries = await listed(page);
    assert.ok(entries.length >= 10, `${entries.length} entries listed`);
    const cards = page.locator(CARDS);
    assert.equal(await cards.count(), entries.length);
    const all = await shown(page);
    assert.equal(all.length, entries.length);
    for (let i = 0; i < entries.length; i++) {
        assert.equal(all[i].name, entries[i].name);
        assert.equal(all[i].button, entries[i].replaceable ? 'Copy into my prompts' : 'Copy');
    }

    // The wording shown is the wording the app sends, read from the same place the
    // steps read it.
    const instr = await page.evaluate(() => ({
        system: window.Instructions.SCENE_SYSTEM,
        prompt: window.Instructions.SCENE_PROMPT,
        feedback: window.Instructions.FEEDBACK_SYSTEM
    }));
    const proseAt = entries.findIndex(entry => entry.id === 'prose');
    assert.equal(all[proseAt].parts[0],
        `${instr.system}\n\nPoint of view: {povName}, {tense}, {pov}.`,
        'the prose entry shows the app\'s system message and the line that follows the scene');
    assert.equal(all[proseAt].parts[1], instr.prompt);
    const feedbackAt = entries.findIndex(entry => entry.id === 'feedback');
    assert.deepEqual(all[feedbackAt].parts, [instr.feedback], 'the read of a draft is there to read');

    // Copying a replaceable one makes it a prompt of the writer's own.
    await cards.nth(proseAt).locator('.app-prompt-copy').click();
    await page.waitForFunction(() => window.__test.getApp().appPromptsStatus !== '');
    assert.match(await status(page), /is now one of your prompts/);
    const own = await ownPrompts(page, project.id);
    assert.equal(own.length, 1, 'one prompt of the writer\'s own was made');
    assert.equal(own[0].category, 'prose');
    assert.equal(own[0].title, entries[proseAt].name);
    assert.equal(own[0].content, instr.prompt, 'and it carries the app\'s own prompt');
    assert.equal(await page.evaluate(() => window.__test.getApp().currentPrompt.title),
        entries[proseAt].name, 'it opens ready to edit');
    assert.equal(await page.locator(`${PANEL} .app-prompts`).isVisible(), true,
        'the app\'s own prompts stay on screen while one is copied');

    // A step the app keeps goes to the clipboard instead: the words, not a prompt.
    const before = await status(page);
    await cards.nth(feedbackAt).locator('.app-prompt-copy').click();
    await page.waitForFunction(was => window.__test.getApp().appPromptsStatus !== was, before);
    assert.match(await status(page), /copied to the clipboard|would not let the app copy/);
    assert.equal((await ownPrompts(page, project.id)).length, 1,
        'and no prompt of the writer\'s own is made for it');

    // Shutting it puts the writer's own prompts back.
    await page.locator(TOGGLE).click();
    await page.locator(`${PANEL} .app-prompts`).waitFor({ state: 'hidden' });
    assert.equal(await page.locator(`${PANEL} .app-prompts`).isVisible(), false);
    assert.equal(await page.locator(`${PANEL} .comp-category`).first().isVisible(), true);

    console.log('The app\'s own prompts: the list, the two kinds of copy and the prompt a copy makes passed.');
});
