// Context budget: the size of the prompt for the current beat, what it is made
// of, what is given up when the writer asks for it to fit the budget, and the
// preview panel that shows all three.
const assert = require('node:assert/strict');
const { run, openProject } = require('./browser-fixture');

const SIZE = '.beat-size-row .beat-size';
const HINT = '.beat-size-hint';
const DETAILS = '.beat-size-details';
const MODAL = '.prompt-preview-modal';
const PREVIEW = '.beat-actions button:has-text("Preview Prompt")';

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

    // With no beat there is nothing to size, so the line stays away.
    assert.equal(await page.locator(SIZE).isVisible(), false);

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

    // The size line appears once the writer stops typing, and part by part the
    // prompt is what was asked for.
    await page.locator('.beat-input').fill('Sable counts the accounts twice.');
    await page.waitForFunction(() => !!window.__test.getApp().promptSizeText);
    assert.match((await page.locator(SIZE).textContent()).trim(), /^≈[\d,]+ tokens · [\d,]+ words$/);
    assert.equal(await tone(page), 'prompt-size-ok');
    assert.equal(await page.locator(HINT).isVisible(), false);

    const fitted = await size(page);
    assert.equal(fitted.fits, true, 'the default budget takes this prompt');
    assert.equal(fitted.trimmed, false, 'so nothing was given up');
    assert.deepEqual(fitted.blocks.map(block => block.label), [
        'System prompt', 'Current scene', 'Compendium references', 'How to write this passage', 'The beat'
    ], 'the parts of the prompt are named in the order they are sent');

    // A budget the prompt cannot fit is called out beside the beat.
    await page.evaluate(() => {
        const app = window.__test.getApp();
        app.promptBudget = 600;
        app.onPromptBudgetChange();
    });
    await page.waitForFunction(() => {
        const report = window.__test.getApp().promptSize;
        return !!report && !report.fits;
    });
    const over = await size(page);
    assert.equal(over.raw, over.tokens, 'nothing is given up with trimming off');
    assert.deepEqual(over.dropped, []);
    assert.ok(over.tokens > 600, 'and the prompt is over the budget');
    assert.equal(await tone(page), 'prompt-size-over');
    assert.equal(await page.locator(HINT).isVisible(), true, 'the line says what to do about it');
    assert.ok((await page.locator(SIZE).textContent()).includes('over the 600-token budget'));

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
    assert.ok(trimmed.tokens < 600, 'giving up the references brings it under the budget');
    assert.deepEqual(trimmed.dropped, ['Compendium references']);
    assert.equal(trimmed.blocks.find(block => block.label === 'The beat').included, true,
        'the beat itself is never given up');
    assert.equal(await tone(page), 'prompt-size-trimmed');
    assert.ok((await page.locator(SIZE).textContent()).includes('within the 600-token budget'));

    // Details opens the panel: the size, a row per part, and the prompt itself.
    await page.locator(DETAILS).click();
    await page.waitForSelector(MODAL);
    assert.ok((await page.locator(`${MODAL} .prompt-preview-size`).textContent())
        .includes('within the 600-token budget'));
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
    const beat = rows.find(row => row[0] === 'The beat');
    assert.deepEqual([beat[1], beat[5]], ['request', 'sent']);
    assert.ok(Number(reference[2].replace(/,/g, '')) > 400, 'and what each part costs in words');
    assert.ok((await page.locator(`${MODAL} tfoot`).textContent()).includes('budget 600 tokens'));

    const shown = await page.locator(`${MODAL} .prompt-preview-text`).textContent();
    assert.ok(shown.startsWith('SYSTEM:\n'), 'the text starts with the system prompt');
    assert.ok(shown.includes('USER:\n'), 'and then what the writer asked for');
    assert.ok(shown.includes('Sable counts the accounts twice.'), 'the beat is in it');
    assert.ok(shown.includes('Manuscript.'), 'so is the scene being written');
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

    // The Preview Prompt button opens the same panel, and Escape closes it.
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
    assert.equal(await budgetField.inputValue(), '600');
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

    // Nothing is measured for an empty beat.
    await page.locator('.beat-input').fill('');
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

    // A phone gets the panel inside its own width: the share column steps aside,
    // the parts table fits without a sideways scroll and nothing runs off screen.
    await page.setViewportSize({ width: 390, height: 800 });
    await page.evaluate(async () => {
        const app = window.__test.getApp();
        app.beatInput = 'Sable counts the accounts twice.';
        await app.previewPrompt();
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

    console.log('Context budget: the size line, the trim order and the prompt preview passed.');
});
