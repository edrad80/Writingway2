// Summaries: the instruction the app sends when the project has no summary prompt
// of its own, the writer's own prompt when they have one, and the scene's opening
// sentences when there is no AI to call. The AI is stubbed, so the test covers what
// the app asks for and what lands in the panel.
const assert = require('node:assert/strict');
const { run, openProject } = require('./browser-fixture');

const PANEL = '.summary-panel';
const TEXT = `${PANEL} textarea`;
const SUMMARIZE = `${PANEL} button:has-text("Summarize")`;
const SAVE = `${PANEL} button:has-text("Save")`;

const SCENE = 'She counts the accounts twice. The bell rings at midnight.';

// Answer every summary with the same two words, and keep what was asked for.
const stubSummary = page => page.evaluate(() => {
    window.__asks = [];
    window.Generation.streamGeneration = async (messages, emit) => {
        window.__asks.push(messages.map(message => ({ role: message.role, content: message.content })));
        const answer = 'A stub summary.';
        for (const piece of answer.match(/[\s\S]{1,8}/g) || []) emit(piece);
        return { text: answer };
    };
});

const asks = page => page.evaluate(() => window.__asks.map(ask => ask));
const summaryValue = page => page.locator(TEXT).inputValue();

async function summarize(page) {
    const before = (await asks(page)).length;
    // Clear the panel first, so waiting for the answer cannot pass on the last one.
    await page.evaluate(() => { window.__test.getApp().summaryText = ''; });
    await page.locator(SUMMARIZE).click();
    await page.waitForFunction(() => window.__test.getApp().summaryText === 'A stub summary.');
    return (await asks(page)).slice(before);
}

run(async page => {
    const { project, chapter, first } = await openProject(page);
    await stubSummary(page);

    // A scene of two sentences, so the fallback has something to take. It is
    // typed into the open scene, which is the one the summary is made from.
    await page.locator('.editor-textarea').fill(SCENE);
    await page.waitForFunction(async ({ id, text }) =>
        ((await db.content.get(id))?.text || '') === text, { id: first.id, text: SCENE });

    await page.evaluate(async id => window.__test.getApp().openSceneSummary(id), first.id);
    await page.waitForSelector(`${PANEL}.open`);

    // With no summary prompt in the project, the app has one of its own.
    const asked = await summarize(page);
    assert.equal(asked.length, 1, 'the app asks the model once');
    assert.deepEqual(asked[0].map(message => message.role), ['system', 'user']);
    assert.equal(asked[0][0].content, await page.evaluate(() => window.Generation.SUMMARY_INSTRUCTION),
        'the instruction is the app\'s own summary instruction');
    assert.ok(asked[0][1].content.startsWith('Please summarize the following scene text:'));
    assert.ok(asked[0][1].content.includes(SCENE), 'and the scene goes with it');
    assert.equal(await summaryValue(page), 'A stub summary.', 'the answer lands in the panel');

    // With no AI to call, the scene's own opening sentences stand in.
    await page.evaluate(() => { window.__test.getApp().aiStatus = ''; });
    await page.locator(SUMMARIZE).click();
    await page.waitForFunction(() => window.__test.getApp().summaryText.includes('The bell rings at midnight.'));
    assert.ok((await summaryValue(page)).startsWith('She counts the accounts twice.'),
        'the scene\'s first two sentences stand in');
    assert.equal((await asks(page)).length, 1, 'and the model is not asked at all');

    // A saved summary prompt takes over, whether it was picked or is the first one.
    await page.evaluate(async projectId => {
        const now = new Date();
        await db.prompts.add({
            id: 'summary-one', projectId, category: 'summary', title: 'One line',
            content: 'Summarize this scene in one line.', systemContent: '', created: now, modified: now
        });
        const app = window.__test.getApp();
        await app.loadPrompts();
        app.aiStatus = 'ready';
        app.selectedSummaryPromptId = 'summary-one';
        app.summaryText = '';
    }, project.id);
    const picked = await summarize(page);
    assert.equal(picked[0][0].content, 'Summarize this scene in one line.',
        'the prompt the writer picked is the instruction');
    await page.evaluate(() => { window.__test.getApp().selectedSummaryPromptId = null; });
    const firstOf = await summarize(page);
    assert.equal(firstOf[0][0].content, 'Summarize this scene in one line.',
        'and Default falls back to the first saved summary prompt');

    // Save puts the summary on the scene.
    await page.locator(SAVE).click();
    await page.waitForFunction(() => window.__test.getApp().showSummaryPanel === false);
    assert.equal(await page.evaluate(async id => (await db.scenes.get(id)).summary, first.id), 'A stub summary.');

    // A chapter summary is built from the summaries of its scenes, with an
    // instruction of its own.
    await page.evaluate(async id => window.__test.getApp().openChapterSummary(id), chapter.id);
    await page.waitForSelector(`${PANEL}.open`);
    const chapterAsk = await summarize(page);
    assert.equal(chapterAsk[0][0].content, 'Summarize this scene in one line.',
        'the saved prompt is still the writer\'s choice');
    assert.ok(chapterAsk[0][1].content.includes('these scene summaries'));
    assert.ok(chapterAsk[0][1].content.includes('A stub summary.'), 'the chapter reads its scene summaries');

    // With the saved prompt gone, the app's own chapter instruction is used.
    await page.evaluate(async () => {
        await db.prompts.delete('summary-one');
        const app = window.__test.getApp();
        await app.loadPrompts();
        app.selectedSummaryPromptId = null;
    });
    const builtIn = await summarize(page);
    assert.equal(builtIn[0][0].content, await page.evaluate(() => window.Generation.CHAPTER_SUMMARY_INSTRUCTION),
        'and with no saved prompt, the app\'s chapter instruction');

    console.log('Summary: the built-in instruction, a saved prompt and the fallback passed.');
});
