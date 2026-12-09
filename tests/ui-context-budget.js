// Context budget: the size of the prompt the chapter draft would send for the
// scene on screen, what it is made of, what is given up when the writer asks for
// it to fit the budget, and the preview panel that shows all three.
const assert = require('node:assert/strict');
const { run, openProject } = require('./browser-fixture');

const SIZE = '.prompt-size';
const MODAL = '.prompt-preview-modal';
const PREVIEW = '.editor-tools button:has-text("Preview Prompt")';

// The beat the draft writes from is the scene's own, saved on it the way the strip
// above the editor saves an edit.
const setBeat = (page, beat) => page.evaluate(async value => {
    const app = window.__test.getApp();
    const scene = app.currentScene;
    await db.scenes.update(scene.id, { summary: value, modified: new Date(), updatedAt: Date.now() });
    scene.summary = value;
    app.schedulePromptSize();
}, beat);

// What the app holds about the prompt the current beat would send.
const size = page => page.evaluate(() => {
    const report = window.__test.getApp().promptSize;
    return report ? {
        tokens: report.tokens, raw: report.rawTokens, fits: report.fits,
        trimmed: report.trimmed, dropped: [...report.dropped],
        blocks: report.blocks.map(block => ({ label: block.label, included: block.included }))
    } : null;
});

const tone = async page => page.locator(SIZE).evaluate(el =>
    [...el.classList].find(name => name.startsWith('prompt-size-')));

run(async page => {
    const { project } = await openProject(page);

    // The line measures the scene on screen: the draft writes from that scene's
    // beat, whichever scene the writer is in.
    await page.waitForFunction(() => !!window.__test.getApp().promptSizeText);
    assert.equal(await page.locator(SIZE).isVisible(), true);

    // A long compendium entry in the context panel, so the prompt has reference
    // material in it that can be given up.
    await page.evaluate(async projectId => {
        await db.compendium.add({
            id: 'entry-sable', projectId, category: 'character', title: 'Sable',
            body: Array(600).fill('Sable').join(' '), summary: '', tags: [], fields: {}, order: 0
        });
        const app = window.__test.getApp();
        app.contextPanel.compendiumIds = ['entry-sable'];
        app.saveContextPanel();
    }, project.id);

    // The size line follows the beat the writer leaves on the scene, and part by
    // part the prompt is what was asked for.
    await setBeat(page, 'Sable counts the accounts twice.');
    await page.waitForFunction(() => {
        const line = document.querySelector('.prompt-size');
        return !!line && line.textContent.startsWith('≈') && !line.classList.contains('prompt-size-over');
    });
    assert.match((await page.locator(SIZE).textContent()).trim(), /^≈[\d,]+ tokens · [\d,]+ words$/);
    assert.equal(await tone(page), 'prompt-size-ok');

    const fitted = await size(page);
    assert.equal(fitted.fits, true, 'the default budget takes this prompt');
    assert.equal(fitted.trimmed, false, 'so nothing was given up');
    assert.deepEqual(fitted.blocks.map(block => block.label), [
        'System prompt', 'Compendium references', 'Scene prompt', 'Length for this scene'
    ], 'the parts of the prompt are named in the order they are sent');

    // A budget the prompt cannot fit is called out beside the beat. It sits above
    // what no trim may touch -- the system prompt, the rules before the beat and
    // the beat -- so the reference material is the part that has to give way.
    await page.evaluate(() => {
        const app = window.__test.getApp();
        app.promptBudget = 900;
        app.onPromptBudgetChange();
    });
    await page.waitForFunction(() => {
        const report = window.__test.getApp().promptSize;
        return !!report && !report.fits;
    });
    const over = await size(page);
    assert.equal(over.raw, over.tokens, 'nothing is given up with trimming off');
    assert.deepEqual(over.dropped, []);
    assert.ok(over.tokens > 900, 'and the prompt is over the budget');
    assert.equal(await tone(page), 'prompt-size-over');
    assert.ok((await page.locator(SIZE).textContent()).includes('over the 900-token budget'),
        'the line says the prompt is over the budget');

    // Turning trimming on gives up the reference material, and says so.
    await page.evaluate(() => {
        const app = window.__test.getApp();
        app.trimPromptContext = true;
        app.onPromptBudgetChange();
    });
    await page.waitForFunction(() => {
        const report = window.__test.getApp().promptSize;
        return !!report && report.trimmed && report.fits;
    });
    const trimmed = await size(page);
    assert.equal(trimmed.raw, over.raw, 'the prompt is the same size before anything is dropped');
    assert.ok(trimmed.tokens < 900, 'giving up the references brings it under the budget');
    assert.deepEqual(trimmed.dropped, ['Compendium references']);
    assert.equal(trimmed.blocks.find(block => block.label === 'Scene prompt').included, true,
        'the scene generator prompt itself is never given up');
    assert.equal(await tone(page), 'prompt-size-trimmed');
    assert.ok((await page.locator(SIZE).textContent()).includes('within the 900-token budget'));

    // Preview Prompt opens the panel: the size, a row per part, and the prompt
    // itself.
    await page.locator(PREVIEW).click();
    await page.waitForSelector(MODAL);
    assert.ok((await page.locator(`${MODAL} .prompt-preview-size`).textContent())
        .includes('within the 900-token budget'));
    assert.ok((await page.locator(`${MODAL} .prompt-preview-note`).first().textContent())
        .startsWith('Default prose prompt'), 'the panel says which prose prompt it used');
    assert.ok((await page.locator(`${MODAL} .prompt-preview-dropped`).first().textContent())
        .includes('Left out to fit the budget: compendium references'));

    const rows = await page.locator(`${MODAL} tbody tr`).evaluateAll(trs => trs.map(row =>
        [...row.querySelectorAll('td')].map(cell => cell.textContent.trim())));
    assert.equal(rows.length, trimmed.blocks.length, 'a row per part of the prompt');
    const reference = rows.find(row => row[0] === 'Compendium references');
    assert.deepEqual([reference[1], reference[5]], ['reference', 'left out'],
        'the reference material that was given up is shown as left out');
    const beat = rows.find(row => row[0] === 'Scene prompt');
    assert.deepEqual([beat[1], beat[5]], ['request', 'sent']);
    // The one line the app writes under the prompt, and part of the request rather
    // than of the reference material: the length this scene is asked for, which the
    // size line above measures like any other part.
    const length = rows.find(row => row[0] === 'Length for this scene');
    assert.deepEqual([length[1], length[5]], ['request', 'sent'],
        'the length the scene is asked for is part of the request');
    assert.ok(Number(reference[2].replace(/,/g, '')) > 400, 'and what each part costs in words');
    assert.ok((await page.locator(`${MODAL} tfoot`).textContent()).includes('budget 900 tokens'));

    const shown = await page.locator(`${MODAL} .prompt-preview-text`).textContent();
    assert.ok(shown.startsWith('SYSTEM:\n'), 'the text starts with the system prompt');
    assert.ok(shown.includes('USER:\n'), 'and then what the writer asked for');
    assert.ok(shown.includes('Sable counts the accounts twice.'), 'the beat is in it');
    assert.ok(shown.includes('Scene Instructions: Sable counts the accounts twice.'),
        'the prompt carries the beat where it asks for it');
    assert.ok(shown.trimEnd().endsWith('rather than running long, which takes the chapter past the ' +
        'length it was planned for.'),
        'and the one line the app does write under the prompt is the length the scene is asked for');
    assert.ok(!shown.includes('Sable Sable'), 'and the reference material that was given up is not');

    // Copy hands the prompt over as one piece of text.
    await page.evaluate(() => {
        window.__copied = '';
        Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: { writeText: async text => { window.__copied = text; } }
        });
    });
    await page.locator(`${MODAL} button:has-text("Copy")`).click();
    await page.waitForFunction(() => !!window.__copied);
    assert.equal(await page.evaluate(() => window.__copied), shown,
        'the whole prompt is copied as one piece of text');
    await page.waitForFunction(() => [...document.querySelectorAll('.prompt-preview-modal button')]
        .some(button => button.textContent.trim() === 'Copied'), null, { timeout: 5000 });

    await page.locator(`${MODAL} .modal-header button`).click();
    await page.waitForFunction(() => window.__test.getApp().showPromptPreview === false);
    assert.equal(await page.evaluate(() => window.__test.getApp().promptPreview), null);

    // Escape closes it as well.
    await page.locator(PREVIEW).click();
    await page.waitForSelector(MODAL);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.__test.getApp().showPromptPreview === false);

    // The budget and the switch sit with the rest of the generation settings, and
    // are kept with them.
    await page.locator('.beat-more-toggle').click();
    await page.locator('.beat-more-actions button:has-text("Scene Options")').click();
    const budgetField = page.locator('label:has-text("PROMPT BUDGET") input');
    await budgetField.waitFor();
    assert.equal(await budgetField.inputValue(), '900');
    await budgetField.fill('2500');
    await budgetField.dispatchEvent('change');
    assert.equal(await page.evaluate(() => window.__test.getApp().promptBudget), 2500);
    assert.equal(await page.evaluate(() =>
        JSON.parse(localStorage.getItem('writingway:aiSettings')).promptBudget), 2500,
        'the budget is saved with the AI settings');

    const trimToggle = page.locator('label:has-text("Trim context to fit the budget") input');
    await trimToggle.uncheck();
    assert.equal(await page.evaluate(() => window.__test.getApp().trimPromptContext), false);
    assert.equal(await page.evaluate(() =>
        JSON.parse(localStorage.getItem('writingway:aiSettings')).trimPromptContext), false,
        'and so is the switch');

    // A scene with nothing open has no prompt to size, and the line goes with it.
    // The draft writes one scene at a time, so the line follows the scene.
    await page.evaluate(() => {
        const app = window.__test.getApp();
        app.currentScene = null;
        app.schedulePromptSize();
    });
    await page.waitForFunction(() => window.__test.getApp().promptSizeText === '');
    assert.equal(await page.locator(SIZE).isVisible(), false);

    // The saved settings are read back with the rest of the AI settings.
    await page.evaluate(async () => {
        const app = window.__test.getApp();
        app.promptBudget = 6000;
        await app.loadAISettings();
    });
    assert.equal(await page.evaluate(() => window.__test.getApp().promptBudget), 2500);
    assert.equal(await page.evaluate(() => window.__test.getApp().trimPromptContext), false);

    // And back to a scene: the line measures the scene on screen again.
    await page.evaluate(() => {
        const app = window.__test.getApp();
        return app.loadScene(app.scenes[0].id);
    });
    await page.waitForFunction(() => !!window.__test.getApp().promptSizeText);
    assert.equal(await page.locator(SIZE).isVisible(), true);

    // A phone gets the panel inside its own width: the share column steps aside,
    // the parts table fits without a sideways scroll and nothing runs off screen.
    await page.setViewportSize({ width: 390, height: 800 });
    await page.evaluate(async () => {
        await window.__test.getApp().previewPrompt();
    });
    await page.waitForSelector(MODAL);
    const phone = await page.evaluate(() => {
        const root = document.documentElement;
        const wrap = document.querySelector('.prompt-preview-table-wrap');
        const share = document.querySelector('.prompt-preview-table .prompt-preview-share');
        return {
            pageOverflow: root.scrollWidth - root.clientWidth,
            tableOverflow: wrap ? wrap.scrollWidth - wrap.clientWidth : -1,
            shareHidden: !!share && getComputedStyle(share).display === 'none'
        };
    });
    console.log('     phone layout: ' + JSON.stringify(phone));
    assert.equal(phone.pageOverflow, 0, 'the panel does not run off a phone screen');
    assert.ok(phone.tableOverflow <= 1, `the parts table fits the phone (${phone.tableOverflow}px over)`);
    assert.equal(phone.shareHidden, true, 'and the share column steps aside to make it fit');

    console.log('Context budget: the size line, the length the scene is asked for, the trim order ' +
        'and the prompt preview passed.');
});
