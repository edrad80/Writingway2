// Prompt budgets that follow the model: the setting and the line that says where
// the number came from, each feature following its own model's context window,
// the fallback for a model with no known window, and the prompt that is sized
// against it. See src/modules/model-budgets.js.
const assert = require('node:assert/strict');
const { run, openProject } = require('./browser-fixture');

const LINE = '.budget-line';
const FIELD = 'label:has-text("PROMPT BUDGET") input';
const FOLLOW = 'label:has-text("Follow the model") input';
const SIZE = '.prompt-size';
const PREVIEW = '.editor-tools button:has-text("Preview Prompt")';
const MODAL = '.prompt-preview-modal';

// The beat the draft writes from is the scene's own, saved on it the way the strip
// above the editor saves an edit.
const setBeat = (page, beat) => page.evaluate(async value => {
    const app = window.__test.getApp();
    const scene = app.currentScene;
    await db.scenes.update(scene.id, { summary: value, modified: new Date(), updatedAt: Date.now() });
    scene.summary = value;
    app.schedulePromptSize();
}, beat);

const line = async page => (await page.locator(LINE).textContent()).trim();

// The budget the app would size a prompt against, and the feature that decides it:
// a passage written on its own belongs to the writing feature, a chapter draft to
// its own.
const built = (page, extra) => page.evaluate(async passed => {
    const app = window.__test.getApp();
    const prompt = await window.Generation.buildBeatPrompt(app, 'She checks the news.', '', false, passed || {});
    return {
        limit: prompt.budget.limit, tokens: prompt.budgetInfo.tokens,
        source: prompt.budgetInfo.source, model: prompt.budgetInfo.model
    };
}, extra);

// Point the default provider at a model, or one feature at its own.
const choose = (page, provider, model, task) => page.evaluate(async choice => {
    const app = window.__test.getApp();
    if (choice.task) app.aiTaskSettings[choice.task] = { provider: choice.provider, model: choice.model };
    else {
        app.aiProvider = choice.provider;
        app.aiModel = choice.model;
    }
    app.saveGenerationParams();
}, { provider, model, task });

// Wait for the line to be redrawn with the new model's window.
const settled = (page, text) => page.waitForFunction(
    wanted => document.querySelector('.budget-line').textContent.includes(wanted), text);

const showSceneOptions = (page, open) => page.evaluate(async wanted => {
    const app = window.__test.getApp();
    app.showSceneOptions = wanted;
    if (!wanted) app.showAISettings = false;
}, open);

run(async page => {
    await openProject(page);

    // The budget sits with the rest of the generation settings, beside the switch
    // that makes it follow the model. The settings live behind More actions.
    await page.locator('.beat-more-toggle').click();
    await page.locator('.beat-more-actions button:has-text("Scene Options")').click();
    await page.locator(LINE).waitFor();
    assert.equal(await page.locator(FOLLOW).isChecked(), true,
        'following the model is on to begin with');

    // No model chosen yet, so there is no window to follow: the writer's number is
    // used, and the field below stays theirs to set.
    assert.equal(await line(page), 'No model is chosen yet, so prompts use the 6,000 tokens you set.');
    assert.equal(await page.locator(FIELD).isVisible(), true,
        'the number to set is the one in use');
    assert.equal(await page.locator(FIELD).inputValue(), '6000');
    assert.deepEqual(await built(page), { limit: 6000, tokens: 6000, source: 'unknown', model: '' });

    // A model whose window the app knows: half of it, and the field steps aside.
    await choose(page, 'anthropic', 'claude-sonnet-5-5');
    await settled(page, 'Prompts follow');
    assert.equal(await line(page),
        'Prompts follow claude-sonnet-5-5 (a 1,000,000-token window): half of it, 500,000 tokens.');
    assert.equal(await page.evaluate(() => window.__test.getApp().budgetFollowsModel()), true);
    await page.locator(FIELD).waitFor({ state: 'hidden' });
    assert.equal(await page.locator(FIELD).isVisible(), false,
        'so the number to set steps aside: the model has it');
    assert.deepEqual(await built(page),
        { limit: 500000, tokens: 500000, source: 'model', model: 'claude-sonnet-5-5' });

    // The line beside the beat is measured against that number, and the preview
    // panel says where it came from.
    await showSceneOptions(page, false);
    await setBeat(page, 'Sable counts the accounts twice.');
    await page.waitForFunction(() => {
        const report = window.__test.getApp().promptSize;
        return !!report && report.limit === 500000;
    });
    assert.equal(await page.evaluate(() => window.__test.getApp().promptSize.limit), 500000,
        'the size line reports against the model\'s window');
    assert.ok((await page.locator(SIZE).textContent()).startsWith('≈'),
        'and it still reads as a size');
    await page.locator(PREVIEW).click();
    await page.waitForSelector(MODAL);
    assert.equal((await page.locator(`${MODAL} .prompt-preview-budget`).textContent()).trim(),
        "Budget: 500,000 tokens, half of claude-sonnet-5-5's 1,000,000-token window.");
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.__test.getApp().showPromptPreview === false);

    // Each feature follows the model it will send its prompt to. The line beside
    // the editor sizes the chapter draft's prompt, so it follows the drafting
    // model: changing another feature's model leaves it where it was.
    await showSceneOptions(page, true);
    await choose(page, 'google', 'gemini-3.8-flash', 'drafting');
    await settled(page, '524,288 tokens');
    assert.equal(await line(page),
        'Prompts follow gemini-3.8-flash (a 1,048,576-token window): half of it, 524,288 tokens.');
    assert.equal((await built(page, { task: 'drafting' })).limit, 524288,
        'the chapter draft follows its own model, which takes 1,048,576 tokens');
    await choose(page, 'openai', 'gpt-6.2-sol', 'writing');
    assert.equal((await built(page)).limit, 525000,
        'while a passage written on its own follows the writing model');
    assert.equal(await line(page),
        'Prompts follow gemini-3.8-flash (a 1,048,576-token window): half of it, 524,288 tokens.',
        'and the line, which belongs to the draft, is unchanged');
    assert.equal((await built(page, { task: 'drafting' })).limit, 524288, 'and so is the draft');

    // A model with no window in the table is not guessed at: the writer's number
    // is used and the line says why.
    await choose(page, 'custom', 'a-model-from-next-year', 'drafting');
    await settled(page, 'is not known');
    assert.equal(await line(page),
        'a-model-from-next-year\'s context window is not known, so prompts use the 6,000 tokens you set.');
    await page.locator(FIELD).waitFor({ state: 'visible' });
    assert.equal(await page.locator(FIELD).isVisible(), true, 'so the number is the writer\'s again');
    assert.equal(await page.locator(FIELD).inputValue(), '6000', 'and it is the number the line names');
    assert.deepEqual(await built(page, { task: 'drafting' }),
        { limit: 6000, tokens: 6000, source: 'unknown', model: 'a-model-from-next-year' });

    // AI Settings names the window beside the model it belongs to.
    await choose(page, 'anthropic', 'claude-sonnet-5-5', 'writing');
    await page.evaluate(() => { window.__test.getApp().showAISettings = true; });
    await page.locator('.ai-task-row').first().waitFor();
    const rowOf = name => page.locator('.ai-task-row')
        .filter({ has: page.locator('.ai-task-name', { hasText: name }) });
    // x-show reveals an element a tick after it is asked to (Alpine waits for
    // transitions), so wait for the row to say it rather than sampling it.
    await page.waitForFunction(
        () => document.querySelectorAll('.ai-task-row')[0].innerText.includes('1,000,000-token window'),
        null, { timeout: 5000 });
    const writingRow = rowOf('Draft writing');
    assert.ok((await writingRow.innerText()).includes('1,000,000-token window'),
        'the feature whose model it is says how much room it has');
    const feedbackRow = rowOf('Draft feedback');
    assert.equal((await feedbackRow.innerText()).includes('token window'), false,
        'a feature on the default provider keeps its row plain');
    assert.ok((await feedbackRow.innerText()).includes('Refresh'), 'and the row is there for every feature');

    // Each feature names the temperature it is asked at, and can be given one of its
    // own: prose wants room to surprise, a read of the draft wants the same answer
    // twice.
    const writingRowText = await writingRow.innerText();
    assert.ok(writingRowText.includes('TEMPERATURE 0.9'),
        `the writing row names the temperature the step recommends, saw: ${writingRowText}`);
    assert.ok(writingRowText.includes('what this step recommends'),
        'and says the number is the step\'s own recommendation');
    assert.ok((await feedbackRow.innerText()).includes('TEMPERATURE 0.3'),
        'a read of the draft is asked for at a steadier temperature');
    const setTaskTemperature = (name, value) => page.evaluate(({ name, value }) => {
        const row = [...document.querySelectorAll('.ai-task-row')]
            .find(element => element.innerText.includes(name));
        const slider = row.querySelector('input[type="range"]');
        slider.value = String(value);
        slider.dispatchEvent(new Event('input', { bubbles: true }));
    }, { name, value });
    await setTaskTemperature('Draft writing', 0.5);
    await page.waitForFunction(() => window.__test.getApp().aiTaskSettings.writing.temperature === 0.5);
    assert.equal(await page.evaluate(() =>
        JSON.parse(localStorage.getItem('writingway:aiSettings')).tasks.writing.temperature), 0.5,
    'a step given its own temperature keeps it');
    assert.equal(await page.evaluate(() => window.__test.getApp().aiTaskSettings.feedback.temperature), null,
        'and the other steps are left as they were');

    // The app-wide slider sets every step at once, which is what a writer reaching
    // for it means.
    await page.evaluate(() => { window.__test.getApp().temperature = 1.1; });
    await page.waitForFunction(() => window.__test.getApp().aiTaskSettings.feedback.temperature === 1.1);
    assert.equal(await page.evaluate(() => window.__test.getApp().aiTaskSettings.writing.temperature), 1.1,
        'moving it sets every step');
    assert.equal(await page.evaluate(() => window.AISettings.resolveTask(window.__test.getApp(),
        'feedback').temperature), 1.1, 'and that is the temperature a step then asks at');

    // The picker offers only models the provider still serves. Claude 3.5 Sonnet,
    // which the app itself used to start a writer on, retired on October 28, 2025.
    const options = await page.evaluate(() => [...document.querySelector('select[x-model="aiModel"]').options]
        .map(option => option.value + '|' + option.textContent.trim()));
    assert.ok(options.includes('claude-sonnet-5-5|Claude Sonnet 5.5 — recommended'),
        'the picker names the model the writer would start on, and says it is the one to start on');
    assert.equal(options.some(option => option.includes('claude-3-5-sonnet')), false,
        'and no longer offers the one that retired');

    // The switch turns the whole thing off, and is kept with the AI settings.
    await page.evaluate(() => { window.__test.getApp().showAISettings = false; });
    await page.evaluate(() => { window.__test.getApp().showSceneOptions = true; });
    await page.locator(FOLLOW).waitFor();
    await page.locator(FOLLOW).uncheck();
    await settled(page, 'the 6,000 tokens you set');
    assert.equal(await line(page), 'Prompts may run to the 6,000 tokens you set.');
    await page.locator(FIELD).waitFor({ state: 'visible' });
    assert.equal(await page.locator(FIELD).isVisible(), true, 'and the number to set comes back');
    assert.deepEqual(await built(page),
        { limit: 6000, tokens: 6000, source: 'manual', model: 'claude-sonnet-5-5' });
    assert.equal(await page.evaluate(() =>
        JSON.parse(localStorage.getItem('writingway:aiSettings')).followModelBudget), false,
        'the switch is saved with the AI settings');

    // A number the writer sets is used as it stands, and both settings come back.
    await page.locator(FIELD).fill('2500');
    await page.locator(FIELD).dispatchEvent('change');
    await settled(page, '2,500 tokens');
    assert.equal((await built(page)).limit, 2500);
    await page.evaluate(async () => {
        const app = window.__test.getApp();
        app.followModelBudget = true;
        app.promptBudget = 6000;
        // Write back the model the app itself used to start a writer on, so the
        // saved settings hold a model whose provider has since retired it.
        const saved = JSON.parse(localStorage.getItem('writingway:aiSettings'));
        saved.model = 'claude-3-5-sonnet-20241022';
        localStorage.setItem('writingway:aiSettings', JSON.stringify(saved));
        await app.loadAISettings();
    });
    const restored = await page.evaluate(() => {
        const app = window.__test.getApp();
        return { follow: app.followModelBudget, budget: app.promptBudget, model: app.aiModel };
    });
    assert.deepEqual(restored, { follow: false, budget: 2500, model: 'claude-sonnet-5-5' },
        'the saved switch and number come back, and a retired model as the one that replaced it');

    // Switching it back on puts the model in charge again. The line follows the
    // draft's model, so the draft is given a model whose window is known.
    await choose(page, 'anthropic', 'claude-sonnet-5-5', 'drafting');
    await page.locator(FOLLOW).check();
    await settled(page, 'Prompts follow');
    assert.equal((await built(page, { task: 'drafting' })).limit, 500000);
    assert.equal((await built(page)).limit, 500000, 'and the writing model still sizes its own prompt');

    // On a phone the line and the number to set still fit the panel.
    await page.setViewportSize({ width: 390, height: 800 });
    await page.locator(FOLLOW).uncheck();
    await page.locator(FIELD).waitFor({ state: 'visible' });
    assert.equal(await line(page), 'Prompts may run to the 2,500 tokens you set.',
        'the number that came back from the settings is the one in use');
    const phone = await page.evaluate(() => {
        const line = document.querySelector('.budget-line').getBoundingClientRect();
        const label = [...document.querySelectorAll('label')]
            .find(el => el.textContent.includes('PROMPT BUDGET'));
        const field = label.querySelector('input[type=number]').getBoundingClientRect();
        return {
            pageOverflow: document.documentElement.scrollWidth - window.innerWidth,
            lineRight: Math.round(line.right),
            fieldRight: Math.round(field.right),
            width: window.innerWidth
        };
    });
    console.log('     phone layout: ' + JSON.stringify(phone));
    assert.equal(phone.pageOverflow, 0, 'the settings do not run off a phone screen');
    assert.ok(phone.lineRight <= phone.width, 'and the line stays inside it');
    assert.ok(phone.fieldRight <= phone.width, 'so does the field under it');

    console.log('Model budgets: the switch, the windows and the prompts sized against them passed.');
});
