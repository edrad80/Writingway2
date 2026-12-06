// Brainstorm cards: the strip under the beat box, the cards it streams in while the
// answer arrives, what clicking one puts in the beat, and how a run is stopped. The
// AI is stubbed, so this covers what the app sends and what it shows.
const assert = require('node:assert/strict');
const { run, openProject } = require('./browser-fixture');

const OPEN = '.beat-actions .brainstorm-open';
const STRIP = '.beat-panel .brainstorm';
const HEAD = `${STRIP} .brainstorm-head`;
const AGAIN = `${STRIP} .brainstorm-again`;
const CANCEL = `${HEAD} button:has-text("Cancel")`;
const HIDE = `${HEAD} button:has-text("Hide")`;
const COUNT = `${STRIP} .brainstorm-count select`;
const STATUS = `${STRIP} .brainstorm-status`;
const CARD = `${STRIP} .brainstorm-card`;
const USE = `${STRIP} .brainstorm-card-use`;
const RESTORE = `${STRIP} .brainstorm-restore-btn`;

const BEAT = 'She checks the news.';

// One answer, in the shape the app asks for, with a blank line between blocks.
const ANSWER = [
    'NAME: She burns the letter',
    'MOVE: Sable holds the letter over the stove and lets it catch.',
    '',
    'NAME: The harbour master is waiting',
    'MOVE: He is on the step before she has put her coat on.',
    '',
    'NAME: The debt is called in',
    'MOVE: A man she has never met pays for her passage.',
    ''
].join('\n');

// Replace the AI with that answer, in pieces, so the cards can be watched arriving.
// With __hold set the answer stops after its first piece until the test releases it.
const stubRead = page => page.evaluate(answer => {
    window.__prompts = [];
    window.__calls = [];
    window.__hold = false;
    window.Generation.streamGeneration = async (prompt, emit, app, options = {}) => {
        const messages = Array.isArray(prompt) ? prompt : prompt.messages;
        window.__prompts.push(messages.find(message => message.role === 'user').content);
        window.__calls.push({ task: options.task });
        const pieces = answer.match(/[\s\S]{1,40}/g);
        emit(pieces[0]);
        if (window.__hold) await new Promise(resolve => { window.__release = resolve; });
        for (const piece of pieces.slice(1)) emit(piece);
        return { text: '' };
    };
}, ANSWER);

const status = async page => (await page.locator(STATUS).textContent()).trim();
const prompts = page => page.evaluate(() => window.__prompts.slice());
const cards = page => page.evaluate(() => window.__test.getApp().brainstormCards.map(card => ({
    label: card.label, text: card.text
})));

// The cards on screen as the writer sees them: the name, the move, and the button.
const cardsShown = page => page.locator(CARD).evaluateAll(elements => elements.map(element => [
    element.querySelector('.brainstorm-card-name').textContent.trim(),
    element.querySelector('.brainstorm-card-move').textContent.trim(),
    element.querySelector('.brainstorm-card-use').textContent.trim()
]));

// What the strip needs to fit where it sits.
const measure = page => page.evaluate(() => {
    const strip = document.querySelector('.brainstorm');
    const list = document.querySelector('.brainstorm-cards');
    return {
        page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        stripRight: Math.round(strip.getBoundingClientRect().right),
        widestCard: Math.max(...[...strip.querySelectorAll('.brainstorm-card')]
            .map(card => Math.round(card.getBoundingClientRect().right))),
        widestButton: Math.max(...[...strip.querySelectorAll('.brainstorm-card-use')]
            .map(button => Math.round(button.getBoundingClientRect().right))),
        listOverflow: list.scrollWidth - list.clientWidth
    };
});

// Whether the buttons under the beat box can still be reached with the cards open in
// front of them: the writer has to be able to generate from a card they just took.
const reach = async page => {
    await page.locator('.beat-actions button:has-text("Generate Text")').scrollIntoViewIfNeeded();
    return page.evaluate(() => {
        const over = element => {
            const box = element.getBoundingClientRect();
            const top = document.elementFromPoint(Math.round(box.left + box.width / 2),
                Math.round(box.top + box.height / 2));
            return {
                inside: box.top >= 0 && box.bottom <= innerHeight,
                hittable: !!top && (element === top || element.contains(top))
            };
        };
        const actions = document.querySelector('.beat-actions');
        const button = [...actions.querySelectorAll('button')]
            .find(item => item.textContent.trim() === 'Generate Text');
        return { button: over(button), beat: over(document.querySelector('.beat-input')) };
    });
};

run(async page => {
    const { project, first } = await openProject(page);
    const aiCalls = [];
    page.on('request', request => {
        if (request.url().includes('/api/ai')) aiCalls.push(request.url());
    });

    // A character on file is part of the story's bible, and the cards are asked for
    // against it: a move has to be one this story could make.
    await page.evaluate(async id => {
        await db.compendium.add({
            id: 'sable-marr', projectId: id, category: 'characters', title: 'Sable Marr',
            summary: 'A smuggler who owes the harbour master.', body: '', fields: {}, tags: []
        });
    }, project.id);

    await page.evaluate(async id => { await window.__test.getApp().loadScene(id); }, first.id);
    await page.waitForFunction(id => window.__test.getApp().currentScene.id === id, first.id);
    await page.locator('.beat-input').fill(BEAT);
    await stubRead(page);

    // The button opens the strip, which asks for a few moves and shows each card as
    // soon as it is complete.
    assert.equal(await page.locator(STRIP).isVisible(), false, 'the strip starts out of the way');
    await page.evaluate(() => { window.__hold = true; });
    await page.locator(OPEN).click();
    await page.waitForSelector(STRIP, { state: 'visible' });
    await page.waitForFunction(() => window.__prompts.length === 1);
    assert.equal((await page.locator(`${STRIP} .brainstorm-title`).textContent()).trim(),
        'What could happen next');
    await page.waitForFunction(() => window.__test.getApp().brainstormCards.length === 1);
    const [arriving] = await cardsShown(page);
    assert.equal(arriving[0], 'She burns the letter', 'the card is on screen as soon as it is complete');
    assert.equal(arriving[2], 'Use this');
    assert.ok('Sable holds the letter over the stove and lets it catch.'.startsWith(arriving[1]),
        `the card shows the words that have arrived (${arriving[1]})`);
    assert.equal(await page.evaluate(() => window.__test.getApp().brainstormBusy), true);
    assert.match(await status(page), /^Thinking of what could happen next/);
    await page.waitForSelector(CANCEL, { state: 'visible' });
    assert.equal(await page.locator(HIDE).isVisible(), false, 'Hide gives way to Cancel while it thinks');
    assert.equal(await page.locator(AGAIN).isDisabled(), true, 'and the ask cannot be made twice');

    await page.evaluate(() => window.__release());
    await page.waitForFunction(() => window.__test.getApp().brainstormBusy === false);
    assert.deepEqual(await cardsShown(page), [
        ['She burns the letter', 'Sable holds the letter over the stove and lets it catch.', 'Use this'],
        ['The harbour master is waiting', 'He is on the step before she has put her coat on.', 'Use this'],
        ['The debt is called in', 'A man she has never met pays for her passage.', 'Use this']
    ], 'every card in the answer reached the strip');
    assert.deepEqual(await cards(page), [
        { label: 'She burns the letter', text: 'Sable holds the letter over the stove and lets it catch.' },
        { label: 'The harbour master is waiting', text: 'He is on the step before she has put her coat on.' },
        { label: 'The debt is called in', text: 'A man she has never met pays for her passage.' }
    ]);
    assert.equal(await status(page), '3 moves for this beat');
    assert.equal(await page.locator(STATUS).evaluate(element =>
        element.className.includes('brainstorm-success')), true);
    await page.waitForSelector(AGAIN, { state: 'visible' });
    assert.equal((await page.locator(AGAIN).textContent()).trim(), 'Regenerate');
    await page.evaluate(() => { window.__hold = false; });

    // What went out: the beat, what happens in the scene, and the count chosen.
    const [sent] = await prompts(page);
    assert.ok(sent.includes('THE BEAT THE WRITER HAS PLANNED:\nShe checks the news.'));
    assert.ok(sent.includes('SCENE: First scene'));
    assert.ok(sent.includes('Manuscript.'), 'the prose so far goes with it');
    assert.ok(sent.includes('THE STORY BIBLE'), 'the bible rides with the cards');
    assert.ok(sent.includes('CAST:\n- Sable Marr — A smuggler who owes the harbour master.'),
        'with the cast on file, so a move is one this story could make');
    assert.ok(sent.includes('propose 5 of them'),
        'five is what a writer who has not chosen gets, since three rarely span the kinds of turn');
    assert.ok(sent.includes('- a choice the character makes, and what it closes off'),
        'and the lines the cards may take are named in the ask');
    assert.ok(!sent.includes('ALREADY OFFERED'), 'a first ask has nothing to avoid');
    assert.deepEqual(await page.evaluate(() => window.__calls), [{ task: 'writing' }],
        'the writing feature\'s provider writes the cards');

    // Clicking a card puts it in the beat box, and the card says so.
    await page.locator(USE).first().click();
    await page.waitForFunction(text => window.__test.getApp().beatInput === text,
        'Sable holds the letter over the stove and lets it catch.');
    assert.equal(await page.locator('.beat-input').inputValue(),
        'Sable holds the letter over the stove and lets it catch.');
    assert.equal((await page.locator(USE).first().textContent()).trim(), 'In the beat');
    assert.equal(await page.locator(CARD).first().evaluate(element =>
        element.className.includes('brainstorm-card-used')), true);
    await page.waitForSelector(RESTORE, { state: 'visible' });

    // Clicking the same card again is not a change: the beat the writer had before
    // it is still the one that can be put back.
    await page.locator(USE).first().click();
    assert.equal(await page.evaluate(() => window.__test.getApp().brainstormPrevious), BEAT);

    await page.locator(RESTORE).click();
    await page.waitForFunction(beat => window.__test.getApp().beatInput === beat, BEAT);
    assert.equal(await page.locator('.beat-input').inputValue(), BEAT, 'the writer\'s own beat is back');
    await page.waitForSelector(RESTORE, { state: 'hidden' });
    assert.equal(await page.evaluate(() => window.__test.getApp().brainstormPrevious), '');
    assert.equal((await page.locator(USE).first().textContent()).trim(), 'Use this');
    assert.equal(await page.locator(CARD).count(), 3, 'and the cards are still there to read');

    // Asking again says what the writer has already read, so it is not the same ask.
    await page.evaluate(async () => { window.__test.getApp().runBrainstorm(); });
    await page.waitForFunction(() => window.__prompts.length === 2);
    await page.waitForFunction(() => window.__test.getApp().brainstormBusy === false);
    const [, again] = await prompts(page);
    assert.ok(again.includes('MOVES ALREADY OFFERED'), 'a second ask carries what was read before');
    assert.ok(again.includes('- Sable holds the letter over the stove and lets it catch.'));
    assert.equal(await page.locator(CARD).count(), 3, 'and the new cards replace the old ones');

    // The writer chooses how many moves to be offered, and the choice is kept.
    await page.locator(COUNT).selectOption('3');
    assert.equal(await page.evaluate(() => JSON.parse(
        localStorage.getItem('writingway:aiSettings')).brainstormCount), 3,
    'how many moves to offer is kept with the AI settings');
    await page.locator(AGAIN).click();
    await page.waitForFunction(() => window.__prompts.length === 3);
    await page.waitForFunction(() => window.__test.getApp().brainstormBusy === false);
    const [, , chosen] = await prompts(page);
    assert.ok(chosen.includes('propose 3 of them'), 'the count the writer chose is the count asked for');
    assert.equal(await page.locator(COUNT).inputValue(), '3');

    // A run stopped by its own Cancel keeps the cards that arrived.
    await page.evaluate(() => {
        window.__partial = false;
        window.Generation.streamGeneration = async (prompt, emit, app, options = {}) => {
            emit('NAME: She burns the letter\nMOVE: The smoke finds the roof.\n\n');
            window.__partial = true;
            await new Promise(resolve => options.signal.addEventListener('abort', resolve, { once: true }));
            options.signal.throwIfAborted();
        };
    });
    await page.locator(AGAIN).click();
    await page.waitForFunction(() => window.__partial === true);
    await page.waitForFunction(() => window.__test.getApp().brainstormCards.length === 1);
    await page.locator(CANCEL).click();
    await page.waitForFunction(() => window.__test.getApp().brainstormBusy === false);
    assert.equal(await status(page), 'Cancelled, with 1 move so far');
    assert.equal(await page.locator(STRIP).isVisible(), true, 'the strip stays where the writer can see it');
    assert.deepEqual(await cards(page), [{
        label: 'She burns the letter', text: 'The smoke finds the roof.'
    }], 'the card that had arrived is still there to read');
    await page.waitForSelector(AGAIN, { state: 'visible' });

    // A run that answers nothing the strip can read says so rather than leaving a
    // blank strip behind.
    await page.evaluate(() => {
        window.Generation.streamGeneration = async (prompt, emit) => {
            window.__prompts.push('no moves');
            emit('I am not able to help with that.');
            return { text: '' };
        };
    });
    await page.locator(AGAIN).click();
    await page.waitForFunction(() => /held no moves/.test(window.__test.getApp().brainstormStatus));
    assert.equal(await page.locator(CARD).count(), 0);
    assert.equal(await page.locator(STATUS).evaluate(element =>
        element.className.includes('brainstorm-error')), true);
    await stubRead(page);

    // With no beat there is nothing to work from.
    await page.locator('.beat-input').fill('');
    await page.waitForFunction(() => !window.__test.getApp().beatInput);
    await page.waitForSelector(AGAIN, { state: 'visible' });
    assert.equal(await page.locator(AGAIN).isDisabled(), true, 'there is nothing to ask about yet');
    await page.evaluate(() => {
        window.__test.getApp().beatInput = '   ';
        window.__test.getApp().brainstormStatus = '';
    });
    await page.evaluate(async () => { await window.__test.getApp().runBrainstorm(); });
    await page.waitForFunction(() => /Write the beat first/.test(window.__test.getApp().brainstormStatus));
    assert.equal(await page.locator(CARD).count(), 0);
    assert.equal((await prompts(page)).includes('   '), false, 'nothing was sent for an empty beat');

    // A little work to look at: cards back, and the beat written.
    await page.locator('.beat-input').fill(BEAT);
    await page.evaluate(async () => { await window.__test.getApp().runBrainstorm(); });
    await page.waitForFunction(() => window.__test.getApp().brainstormCards.length === 3);

    // Hide keeps the cards, and opening again shows them without asking twice.
    const asked = (await prompts(page)).length;
    await page.locator(HIDE).click();
    await page.waitForFunction(() => window.__test.getApp().showBrainstorm === false);
    await page.waitForSelector(STRIP, { state: 'hidden' });
    await page.locator(OPEN).click();
    await page.waitForSelector(STRIP, { state: 'visible' });
    assert.equal(await page.locator(CARD).count(), 3, 'the cards the writer already read come back');
    assert.equal((await prompts(page)).length, asked, 'showing them again asks for nothing');

    // The strip sits inside the beat panel: on a desk and on a phone the cards stay
    // inside the screen and can be reached.
    const desk = await measure(page);
    console.log('     desk layout: ' + JSON.stringify(desk));
    assert.deepEqual([desk.page, desk.listOverflow], [0, 0],
        'a wide screen holds the cards without overflowing');
    const deskReach = await reach(page);
    console.log('     desk reach: ' + JSON.stringify(deskReach));
    assert.deepEqual(deskReach, {
        button: { inside: true, hittable: true }, beat: { inside: true, hittable: true }
    }, 'the cards are above the beat box, not over it: the beat and its buttons still work');
    await page.setViewportSize({ width: 390, height: 800 });
    await page.waitForTimeout(200);
    const phone = await measure(page);
    console.log('     phone layout: ' + JSON.stringify(phone));
    assert.equal(phone.page, 0, 'the strip does not run off a phone screen');
    assert.ok(phone.stripRight <= 390 && phone.widestCard <= 390 && phone.widestButton <= 390,
        'every card and its button is inside the screen');
    assert.ok(phone.listOverflow <= 1, `the cards fit the phone (${phone.listOverflow}px over)`);
    const phoneReach = await reach(page);
    console.log('     phone reach: ' + JSON.stringify(phoneReach));
    assert.deepEqual(phoneReach, {
        button: { inside: true, hittable: true }, beat: { inside: true, hittable: true }
    }, 'and a phone can still reach the beat box and the buttons under the cards');

    // How many moves to offer survives a reload of the settings.
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.evaluate(async () => {
        const app = window.__test.getApp();
        app.brainstormCount = 5;
        await app.loadAISettings();
    });
    assert.equal(await page.evaluate(() => window.__test.getApp().brainstormCount), 3,
        'the saved count is read back with the AI settings, not the one in memory');

    assert.deepEqual(aiCalls, [], 'the cards never went through the app\'s own AI endpoint');

    console.log('Beat brainstorm: the cards, the beat they land in and the count passed.');
});
