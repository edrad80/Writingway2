// Suggested for this beat: what the Context Panel offers to add to the prompt,
// where each suggestion comes from, and what one click does with it.
const assert = require('node:assert/strict');
const { run, openProject } = require('./browser-fixture');

const PANEL = '.modal:has-text("Context Panel")';
const BLOCK = '.beat-suggestions';
const ROW = '.beat-suggestion';
const TOGGLE = 'button:has-text("Context Panel")';
const INCLUDE_ALL = `${BLOCK} .beat-suggestions-all`;
const EMPTY = `${BLOCK} .beat-suggestions-empty`;

const suggestions = page => page.evaluate(() =>
    window.__test.getApp().beatSuggestions.map(item => ({
        kind: item.kind, title: item.title, category: item.category,
        signal: item.signal, reason: item.reason
    })));

const rowsShown = async page => page.locator(ROW).evaluateAll(elements => elements.map(element => [
    element.querySelector('.beat-suggestion-kind').textContent.trim(),
    element.querySelector('.beat-suggestion-name').textContent.trim(),
    element.querySelector('.beat-suggestion-reason').textContent.trim()
]));

// The row for one title, so a click lands on the suggestion the test means.
const rowFor = (page, title) => page.locator(ROW).filter({ has: page.locator(`.beat-suggestion-name:text-is("${title}")`) });

run(async page => {
    const { project, first, second } = await openProject(page);

    // The scene being written follows Sable and is tagged harbour; the second
    // scene has a summary and the same tag; the compendium holds a character, an
    // item and a piece of lore that has nothing to do with any of it.
    const ids = await page.evaluate(async ({ projectId, firstId, secondId }) => {
        await db.scenes.update(firstId, { povCharacter: 'Sable', tags: ['harbour'] });
        await db.scenes.update(secondId, {
            summary: 'The fight at the harbour mouth.', tags: ['harbour']
        });
        const created = await window.__test.seedCompendium(projectId, [
            { category: 'characters', title: 'Sable', body: 'A harbour pilot.', tags: ['harbour'] },
            { category: 'items', title: 'The Brass Key', body: 'A brass key.', tags: ['harbour'] },
            { category: 'lore', title: 'The Guild', body: 'The guild.', tags: ['city'] }
        ]);
        const app = window.__test.getApp();
        await app.loadScene(firstId);
        return { sable: created[0].id, key: created[1].id };
    }, { projectId: project.id, firstId: first.id, secondId: second.id });

    // A beat that names the key: the character the scene follows comes first, then
    // what the writer typed, then what the scene is tagged with.
    await page.locator('.beat-input').fill('Sable hides The Brass Key.');
    await page.locator('.beat-more-toggle').click();
    await page.locator(TOGGLE).first().click();
    await page.waitForFunction(() => window.__test.getApp().beatSuggestions.length === 3);

    assert.deepEqual(await suggestions(page), [
        {
            kind: 'compendium', title: 'Sable', category: 'characters',
            signal: 'pov', reason: 'the point of view character'
        },
        {
            kind: 'compendium', title: 'The Brass Key', category: 'items',
            signal: 'beat', reason: 'named in the beat'
        },
        {
            kind: 'scene', title: 'Second scene', category: undefined,
            signal: 'tag', reason: 'tagged "harbour"'
        }
    ], 'the strongest reason each row was found is the one it wears');
    assert.deepEqual(await rowsShown(page), [
        ['Compendium', 'Sable', 'the point of view character'],
        ['Compendium', 'The Brass Key', 'named in the beat'],
        ['Scene', 'Second scene', 'tagged "harbour"']
    ], 'and the panel shows the kind, the name and the reason');
    assert.equal(await page.locator(`${BLOCK} .beat-suggestions-title`).textContent(), 'Suggested for this beat');
    assert.equal(await page.locator('.beat-suggestion-kind').first()
        .evaluate(element => getComputedStyle(element).textTransform), 'uppercase',
        'the kind of each row is a small label beside the name');
    assert.equal(await rowFor(page, 'The Guild').count(), 0, 'nothing unrelated is offered');

    // Typing again reads the beat again, without the panel being reopened.
    await page.locator('.beat-input').fill('The bell rings.');
    await page.waitForFunction(() => {
        const offered = window.__test.getApp().beatSuggestions;
        return offered.length === 3 && offered[1].title === 'Second scene';
    });
    assert.deepEqual((await suggestions(page)).map(item => [item.title, item.signal]), [
        ['Sable', 'pov'], ['Second scene', 'tag'], ['The Brass Key', 'tag']
    ], 'the key is no longer named in the beat, so it drops behind the tag');

    // Reading the beat is a moment's work, and the panel says so while it happens.
    assert.equal(await page.evaluate(() => {
        const app = window.__test.getApp();
        app.scheduleBeatSuggestions();
        return app.beatSuggestionsBusy;
    }), true, 'the panel shows that it is reading the beat');

    // One click puts an entry in the prompt and takes it off the shortlist.
    await rowFor(page, 'The Brass Key').locator('.beat-suggestion-include').click();
    await page.waitForFunction(id => !window.__test.getApp().beatSuggestions.some(item => item.id === id), ids.key);
    assert.equal(await page.evaluate(id => window.__test.getApp().contextPanel.compendiumIds.includes(id), ids.key),
        true, 'the entry is in the context panel now');
    assert.equal(await page.locator(`${PANEL} label:has-text("The Brass Key") input[type=checkbox]`).isChecked(),
        true, 'and the box beside it is ticked');
    assert.equal(await rowFor(page, 'The Brass Key').count(), 0, 'it is not offered again');

    // Two left, so they can be taken in one go.
    assert.equal(await page.locator(INCLUDE_ALL).isVisible(), true);
    await page.locator(INCLUDE_ALL).click();
    await page.waitForFunction(() => {
        const app = window.__test.getApp();
        return !app.beatSuggestionsBusy && app.beatSuggestions.length === 0;
    });
    assert.equal(await page.locator(ROW).count(), 0);
    await page.waitForSelector(EMPTY, { state: 'visible' });
    assert.equal(await page.locator(EMPTY).isVisible(), true, 'and the shortlist says it is empty');
    assert.equal(await page.locator(INCLUDE_ALL).isVisible(), false);
    assert.deepEqual(await page.evaluate(({ sable, secondId }) => {
        const panel = window.__test.getApp().contextPanel;
        return [panel.compendiumIds.includes(sable), panel.scenes[secondId]];
    }, { sable: ids.sable, secondId: second.id }), [true, 'summary'],
    'the character entry and the scene summary are in the prompt');

    // Nothing already in the prompt is offered back.
    assert.deepEqual(await page.evaluate(() => window.__test.getApp().refreshBeatSuggestions()), [],
        'everything offered is in the prompt, so there is nothing left to suggest');

    // A scene with no point of view, no tags, and a beat that names nothing has
    // nothing to be offered.
    await page.evaluate(async ({ firstId }) => {
        const app = window.__test.getApp();
        await db.scenes.update(firstId, { povCharacter: '', tags: [] });
        await app.loadScene(firstId);
        app.contextPanel = { compendiumIds: [], chapters: {}, scenes: {}, tags: [], compendiumTags: [] };
        app.saveContextPanel();
    }, { firstId: first.id });
    await page.locator('.beat-input').fill('The bell rings.');
    // Reading the beat is a moment's work: wait for it to start and then stop,
    // rather than for a stopwatch.
    await page.waitForFunction(() => window.__test.getApp().beatSuggestionsBusy === true);
    await page.waitForFunction(() => window.__test.getApp().beatSuggestionsBusy === false);
    assert.deepEqual(await suggestions(page), [], 'an unrelated beat gets nothing');
    assert.equal(await page.locator(EMPTY).isVisible(), true);
    assert.equal(await rowFor(page, 'Sable').count(), 0);

    // The section sits inside the panel: on a desk and on a phone it wraps rather
    // than pushing anything off the screen, and Include stays reachable.
    await page.evaluate(async ({ firstId }) => {
        const app = window.__test.getApp();
        await db.scenes.update(firstId, { povCharacter: 'Sable', tags: ['harbour'] });
        await app.loadScene(firstId);
        app.beatInput = 'Sable hides The Brass Key.';
        await app.refreshBeatSuggestions();
    }, { firstId: first.id });
    await page.waitForFunction(() => window.__test.getApp().beatSuggestions.length === 3);
    const fits = () => page.evaluate(() => {
        const block = document.querySelector('.beat-suggestions');
        const reached = [...block.querySelectorAll('.beat-suggestion-include')]
            .map(button => Math.round(button.getBoundingClientRect().right));
        return {
            pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            blockOverflow: block.scrollWidth - block.clientWidth,
            blockRight: Math.round(block.getBoundingClientRect().right),
            widestButton: Math.max(...reached)
        };
    });
    const desk = await fits();
    assert.deepEqual([desk.pageOverflow, desk.blockOverflow], [0, 0],
        'a wide panel holds the shortlist without overflowing');

    await page.setViewportSize({ width: 390, height: 800 });
    const phone = await fits();
    console.log('     phone layout: ' + JSON.stringify(phone));
    assert.equal(phone.pageOverflow, 0, 'the panel does not run off a phone screen');
    assert.ok(phone.blockOverflow <= 1, `the shortlist fits the phone (${phone.blockOverflow}px over)`);
    assert.ok(phone.blockRight <= 390, 'the block stays inside the screen');
    assert.ok(phone.widestButton <= 390, 'and every Include button can be reached');

    console.log('Beat suggestions: the shortlist, its reasons and one-click include passed.');
});
