// Rewrite: the named styles in the modal, the instruction each one asks for,
// the room a whole passage is given, the word-level view of what changed, and
// what accepting a rewrite does to the scene.
const assert = require('node:assert/strict');
const { run, openProject } = require('./browser-fixture');

const MODAL = '.rewrite-modal';
const REWRITE_BTN = 'button[title="Rewrite selected text with AI"]';
const PROMPT_BTN = `${MODAL} button:text-is("Prompt")`;
const PREVIEW = `${MODAL} .rewrite-preview`;
const DIFF = `${MODAL} .rewrite-diff`;
const STYLE = '#rewritePresetSelect';
const CUSTOM = `${MODAL} textarea[x-model="rewriteCustomInstruction"]`;
const ANSWER = `${MODAL} textarea[placeholder="Rewritten text will appear here..."]`;

// The modal's own buttons carry their wording in spanned lines, so match them
// by their accessible name rather than their raw text.
const modalButton = (page, name) => page.locator(MODAL).getByRole('button', { name, exact: true });

const state = page => page.evaluate(() => {
    const instance = window.__test.getApp();
    return {
        preset: instance.rewritePresetId,
        summary: instance.rewriteChangeSummary(),
        rows: (instance.rewriteDiff || []).map(run => run.type)
    };
});

// Select a stretch of the open scene the way a writer would: put the caret in
// the textarea and let the app notice the selection it made.
async function selectInEditor(page, start, end) {
    await page.evaluate(({ start, end }) => {
        const area = document.querySelector('.editor-textarea');
        area.focus();
        area.setSelectionRange(start, end);
        area.dispatchEvent(new KeyboardEvent('keyup', { key: 'Shift', bubbles: true }));
    }, { start, end });
}

run(async page => {
    const { project, chapter, first } = await openProject(page);
    await page.evaluate(id => window.__test.getApp().loadScene(id), first.id);

    // A scene with one sentence to rewrite, and the whole sentence selected.
    await page.locator('.editor-textarea').fill('The rain came down.');
    await selectInEditor(page, 0, 19);
    await page.waitForSelector(REWRITE_BTN, { state: 'visible' });
    await page.locator(REWRITE_BTN).click();
    await page.waitForSelector(MODAL, { state: 'visible' });

    // The modal shows the passage, the three named styles and room for a custom one.
    assert.equal(await page.locator(`${MODAL} textarea[readonly]`).first().inputValue(), 'The rain came down.');
    assert.deepEqual(await page.locator(`${STYLE} option`).allTextContents(),
        ['Tighter', 'More descriptive', "Show, don't tell", 'Custom instruction']);
    assert.equal(await state(page).then(s => s.preset), 'tighter', 'and opens on the first style');
    assert.deepEqual(await state(page).then(s => s.rows), [], 'with nothing rewritten yet');
    assert.equal(await page.locator(CUSTOM).isVisible(), false, 'the custom box waits for Custom');

    // The styles each ask the model for something different, and the modal can
    // show exactly what it will send.
    await page.locator(PROMPT_BTN).click();
    const tighter = await page.locator(PREVIEW).textContent();
    assert.ok(tighter.includes('Rewrite the passage to be tighter'), `the first style asks for a tighter passage, saw:\n${tighter}`);
    assert.ok(tighter.includes('ORIGINAL TEXT:\nThe rain came down.\n\nREWRITTEN TEXT:'), 'and carries the passage');

    await page.selectOption(STYLE, 'show');
    const showing = await page.locator(PREVIEW).textContent();
    assert.ok(showing.includes('show rather than tell'), 'the third style asks to show, not tell');
    assert.ok(showing.includes('The rain came down.'), 'the passage is still there');

    await page.selectOption(STYLE, 'custom');
    await page.waitForSelector(CUSTOM, { state: 'visible' });
    await page.locator(CUSTOM).fill('Make it a telegram.');
    await page.locator(CUSTOM).blur();
    assert.ok((await page.locator(PREVIEW).textContent()).startsWith('Make it a telegram.'),
        'a custom instruction is the one that is sent');
    await page.selectOption(STYLE, 'show');

    // A whole sentence is given more room than the app's per-paragraph setting.
    await page.evaluate(() => {
        window.testRewriteCalls = [];
        window.Generation.streamGeneration = async (prompt, emit, instance, options) => {
            window.testRewriteCalls.push({ prompt, options });
            emit(window.testRewriteCalls.length === 1 ? 'The rain hammered down hard.' : 'Rain fell.');
            return { finishReason: 'stop' };
        };
    });
    await modalButton(page, 'Rewrite').click();
    await page.waitForFunction(() => window.__test.getApp().rewriteDiff !== null);

    const called = await page.evaluate(() => window.testRewriteCalls[0]);
    assert.equal(called.options.task, 'writing', 'the rewrite uses the writing feature\'s model');
    assert.equal(called.options.maxTokens, 300, 'a four-word passage keeps the smallest answer allowance');
    assert.ok(called.prompt.startsWith('Rewrite the passage to show rather than tell'),
        'the style the writer chose is the instruction that was sent');
    assert.equal(await page.locator(ANSWER).inputValue(), 'The rain hammered down hard.');
    assert.equal((await state(page)).summary, '4 words → 5 words', 'and the modal counts both passages');

    // What changed is readable word by word: the words that stayed, the ones the
    // model dropped, and the ones it wrote.
    await modalButton(page, 'Show what changed').click();
    await page.waitForSelector(`${DIFF} .diff-add`, { state: 'visible' });
    assert.equal(await page.locator(`${DIFF} span:not(.diff-add):not(.diff-del)`).textContent(), 'The rain ',
        'the words both passages share are shown unmarked');
    assert.equal(await page.locator(`${DIFF} .diff-del`).textContent(), 'came down.',
        'the words the model dropped are struck through');
    assert.equal(await page.locator(`${DIFF} .diff-add`).textContent(), 'hammered down hard.',
        'and the words it wrote are marked as added');
    assert.equal(await page.locator(ANSWER).isVisible(), false, 'the plain answer steps aside for the marks');
    await modalButton(page, 'Plain text').click();
    await page.waitForSelector(ANSWER, { state: 'visible' });

    // Retry asks again, and the second answer replaces the first.
    await modalButton(page, 'Retry').click();
    await page.waitForFunction(() => window.__test.getApp().rewriteOutput === 'Rain fell.');
    assert.equal(await page.evaluate(() => window.testRewriteCalls.length), 2, 'the same instruction is sent again');
    assert.equal((await state(page)).summary, '4 words → 2 words');

    // Accepting puts the answer in the scene, saves it, and leaves it selected.
    await modalButton(page, 'Accept').click();
    await page.waitForSelector(MODAL, { state: 'hidden' });
    await page.waitForFunction(() => window.__test.getApp().saveStatus === 'Saved');
    assert.equal(await page.locator('.editor-textarea').inputValue(), 'Rain fell.');
    await page.waitForFunction(() => {
        const area = document.querySelector('.editor-textarea');
        return document.activeElement === area && area.selectionStart === 0 && area.selectionEnd === 10;
    }, null, { timeout: 5000 });
    assert.equal(await page.evaluate(async id => (await db.content.get(id)).text, first.id), 'Rain fell.',
        'and the scene is saved with them');

    // A scene that changed under the modal is not overwritten: the writer is told
    // to start again instead of losing an edit they made in the meantime.
    await page.evaluate(async id => {
        const instance = window.__test.getApp();
        await instance.loadScene(id);
    }, first.id);
    await selectInEditor(page, 0, 10);
    await page.waitForSelector(REWRITE_BTN, { state: 'visible' });
    await page.locator(REWRITE_BTN).click();
    await page.waitForSelector(MODAL, { state: 'visible' });
    await modalButton(page, 'Rewrite').click();
    await page.waitForFunction(() => window.__test.getApp().rewriteOutput.length > 0);
    await page.locator('.editor-textarea').fill('Rain fell, and kept falling.');
    const [dialog] = await Promise.all([
        page.waitForEvent('dialog'),
        page.locator(`${MODAL} button:text-is("Accept")`).click()
    ]);
    assert.match(dialog.message(), /scene changed/i);
    assert.equal(await page.locator(MODAL).isVisible(), true, 'the modal stays open');
    assert.equal(await page.evaluate(async id => (await db.content.get(id)).text, first.id), 'Rain fell.',
        'and the writer\'s own edit is untouched');

    // Discarding closes the modal and leaves the scene as it was.
    await modalButton(page, 'Discard').click();
    await page.waitForSelector(MODAL, { state: 'hidden' });
    assert.equal(await page.locator('.editor-textarea').inputValue(), 'Rain fell, and kept falling.');
    assert.equal(await page.evaluate(() => window.__test.getApp().showRewritePromptPreview), false,
        'the prompt panel is closed with it');

    // A rewrite keeps to the story: a character on file and the plan of the chapter
    // the passage sits in both lead the prompt, ahead of the instruction, and the
    // facts the chapter has already settled follow them.
    await page.evaluate(async ({ projectId, chapterId }) => {
        await db.compendium.add({
            id: 'rewrite-sable-marr', projectId, category: 'characters', title: 'Sable Marr',
            summary: 'A harbour pilot who cannot swim.', body: '', fields: {}, tags: []
        });
        await db.chapters.update(chapterId, {
            fields: { Beats: 'Open on the bell ringing\nShe counts the accounts twice' },
            facts: '23:44 the bell rang\ntwelve accounts counted',
            modified: new Date()
        });
        await window.__test.getApp().loadChapters();
    }, { projectId: project.id, chapterId: chapter.id });

    await selectInEditor(page, 0, 10);
    await page.waitForSelector(REWRITE_BTN, { state: 'visible' });
    await page.locator(REWRITE_BTN).click();
    await page.waitForSelector(MODAL, { state: 'visible' });
    await page.locator(PROMPT_BTN).click();
    const withBible = await page.locator(PREVIEW).textContent();
    assert.ok(withBible.startsWith('THE STORY BIBLE'), `the bible leads the prompt, saw:\n${withBible}`);
    assert.ok(withBible.includes('CAST:\n- Sable Marr — A harbour pilot who cannot swim.'),
        'with the cast the story has settled');
    assert.ok(withBible.includes('THE CHAPTER BEING WRITTEN ("First chapter")'),
        'and the plan of the chapter the passage sits in');
    assert.ok(withBible.includes('Open on the bell ringing\nShe counts the accounts twice'),
        'with the chapter\'s plan carried as the writer wrote it');
    assert.ok(withBible.includes('WHAT THIS CHAPTER HAS ALREADY SETTLED (') &&
        withBible.includes('- 23:44 the bell rang'),
        'and the times and counts the chapter\'s own prose has settled');
    assert.ok(withBible.indexOf('THE STORY BIBLE') < withBible.indexOf('ORIGINAL TEXT:'),
        'so the passage still comes last');

    // And the prompt the model is handed is that same one.
    const sentBefore = await page.evaluate(() => window.testRewriteCalls.length);
    await modalButton(page, 'Rewrite').click();
    await page.waitForFunction(count => window.testRewriteCalls.length > count, sentBefore);
    const sentWithBible = await page.evaluate(index => window.testRewriteCalls[index].prompt, sentBefore);
    assert.ok(sentWithBible.startsWith('THE STORY BIBLE'),
        `the rewrite is sent with the bible, saw:\n${sentWithBible.slice(0, 200)}`);
    assert.ok(sentWithBible.includes('Rewrite the passage to show rather than tell'),
        'the instruction is still the one the style asks for');
    assert.ok(sentWithBible.includes('- twelve accounts counted'),
        'and the facts the chapter settled are sent with it');
    assert.ok(sentWithBible.endsWith('ORIGINAL TEXT:\nRain fell,\n\nREWRITTEN TEXT:'),
        'and the selected passage is the last thing in it');
    await modalButton(page, 'Discard').click();
    await page.waitForSelector(MODAL, { state: 'hidden' });

    console.log('Rewrite: the named styles, the room given, the diff and accepting passed.');
});
