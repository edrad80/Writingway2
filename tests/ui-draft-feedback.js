// Feedback on a draft: the panel in the editor header, what it reads, the notes it
// streams in quoting the prose, the notes it copies, and how a read is stopped.
// The AI is stubbed, so this covers what the app sends and what it shows.
const assert = require('node:assert/strict');
const { run, openProject } = require('./browser-fixture');

const BUTTON = '.editor-header-actions button:has-text("Feedback")';
const PANEL = '.draft-feedback-modal';
const RUN = `${PANEL} .feedback-actions .btn-primary`;
const CANCEL = `${PANEL} .feedback-actions .btn-secondary`;
const STATUS = `${PANEL} .feedback-status`;
const NOTE = `${PANEL} .feedback-note`;
const COPY = `${PANEL} .feedback-footer .btn-secondary`;
const SCENE_BUTTON = `${PANEL} .feedback-scope-btn:has-text("This scene")`;
const CHAPTER_BUTTON = `${PANEL} .feedback-scope-btn:has-text("This chapter")`;

const PROSE = 'The wind took the sail. Sable crossed the yard in three steps and the bell rang.';
const SECOND = 'The harbour bell answered from the far side of the water.';
const PACING = 'ASPECT: Pacing\nQUOTE: Sable crossed the yard in three steps\n' +
    'NOTE: The crossing is over before the scene feels it. Let the yard take a moment.\n\n';
const CONTINUITY = 'ASPECT: Continuity\nQUOTE: the bell rang\n' +
    'NOTE: The bell rang at the start of this scene as well.\n';

// Replace the AI with an answer in the shape the panel reads. The second note is
// held back until the test releases it, so the notes can be watched arriving.
// With __hang set, a call waits for the abort instead of answering, so a read can
// be stopped mid-answer.
const stubRead = page => page.evaluate(({ pacing, continuity }) => {
    window.__prompts = [];
    window.__calls = [];
    window.__hold = false;
    window.__hang = false;
    window.__rewrite = '';
    window.Generation.streamGeneration = async (prompt, emit, app, options = {}) => {
        // A read is asked for as messages; a rewrite is asked for as one piece of
        // text, since that is what the rewrite modal builds.
        const messages = Array.isArray(prompt) ? prompt
            : (prompt.messages || [{ role: 'user', content: String(prompt || '') }]);
        const user = messages.find(message => message.role === 'user').content;
        window.__prompts.push(user);
        window.__calls.push({
            task: options.task,
            system: (messages.find(message => message.role === 'system') || {}).content || ''
        });
        if (options.task === 'writing') {
            // A rewrite is answered with the words the test wants to see land, since
            // answering a note is a rewrite like any other.
            emit(window.__rewrite || 'Rewritten passage.');
            return { text: '' };
        }
        if (window.__hang) {
            await new Promise(resolve => options.signal.addEventListener('abort', resolve, { once: true }));
            options.signal.throwIfAborted();
        }
        emit(pacing);
        if (window.__hold) {
            await new Promise(resolve => { window.__release = resolve; });
        }
        emit(continuity);
        return { text: '' };
    };
}, { pacing: PACING, continuity: CONTINUITY });

const status = async page => (await page.locator(STATUS).textContent()).trim();
const prompts = page => page.evaluate(() => window.__prompts.slice());
const clearPrompts = page => page.evaluate(() => { window.__prompts = []; });

// One note as the panel shows it: the aspect, the words it quotes, the comment.
const noteAt = (page, index) => page.locator(NOTE).nth(index).evaluate(element => [
    element.querySelector('.feedback-note-aspect').textContent.trim(),
    element.querySelector('.feedback-note-quote').textContent.trim(),
    element.querySelector('.feedback-note-text').textContent.trim()
]);

// The panel's width, the width its notes need, and where Copy sits.
const measure = page => page.evaluate(() => {
    const panel = document.querySelector('.draft-feedback-modal');
    const notes = document.querySelector('.feedback-notes');
    const copy = document.querySelector('.feedback-footer .btn-secondary');
    return {
        page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        panelRight: Math.round(panel.getBoundingClientRect().right),
        notes: notes.scrollWidth - notes.clientWidth,
        copyRight: Math.round(copy.getBoundingClientRect().right)
    };
});

const typeRun = async page => {
    await page.locator(RUN).click();
    await page.waitForFunction(() => window.__prompts.length > 0);
};

run(async page => {
    const { project, chapter, first, second } = await openProject(page);

    // Feedback reads the prose of the scene the writer is in, so a button with no
    // scene to read says so, rather than looking pressable and doing nothing when
    // it is pressed.
    await page.evaluate(id => window.__test.getApp().showChapter(id), chapter.id);
    await page.waitForFunction(() => window.__test.getApp().currentScene === null);
    assert.equal(await page.locator(BUTTON).isDisabled(), true, 'with no scene open it cannot run');
    assert.match(await page.locator(BUTTON).getAttribute('title'),
        /Feedback reads the prose of the scene you are in: open a scene first$/,
        'and its own tooltip names what it needs');
    // Dimming is the thing that says it cannot run, and a .btn fades rather than
    // snapping, so wait for the style the browser settles on.
    await page.waitForFunction(() => {
        const button = document.querySelector('.editor-header-actions button[disabled]');
        return !!button && getComputedStyle(button).opacity === '0.5';
    }, null, { timeout: 5000 }).catch(() => {});
    assert.equal(await page.locator(BUTTON).evaluate(button => getComputedStyle(button).opacity), '0.5',
        'and it is dimmed, so it does not read as ready to press');
    assert.equal(await page.locator(BUTTON).evaluate(button => getComputedStyle(button).cursor), 'not-allowed',
        'with the pointer to match');

    // The writer types, so the scene on screen holds their prose
    await page.evaluate(async id => {
        await db.scenes.update(id, { povCharacter: 'Sable', tense: 'past' });
        await window.__test.getApp().loadScene(id);
    }, first.id);
    await page.waitForFunction(id => window.__test.getApp().currentScene.id === id, first.id);
    assert.equal(await page.locator(BUTTON).isDisabled(), false, 'a scene open brings it back');
    assert.equal(await page.locator(BUTTON).getAttribute('title'), 'Notes on this draft, quoting the prose');
    await page.locator('.editor-textarea').fill(PROSE);
    await page.waitForFunction(prose => window.__test.getApp().currentScene.content === prose, PROSE);
    await page.evaluate(async ({ id, text }) => { await db.content.update(id, { text }); },
        { id: second.id, text: SECOND });

    // A character on file and a plan for the chapter: the draft is read against the
    // story bible, as every passage is.
    await page.evaluate(async ({ projectId, chapterId }) => {
        await db.compendium.add({
            id: 'feedback-sable-marr', projectId, category: 'characters', title: 'Sable Marr',
            summary: 'A harbour pilot who cannot swim.', body: '', fields: {}, tags: []
        });
        await db.chapters.update(chapterId, {
            fields: { Beats: 'Open on the bell ringing\nShe counts the accounts twice' },
            facts: '23:44 the bell rang\ntwelve accounts counted',
            modified: new Date()
        });
        await window.__test.getApp().loadChapters();
    }, { projectId: project.id, chapterId: chapter.id });

    await stubRead(page);

    // The panel opens with every check switched on and says what it would read.
    await page.locator(BUTTON).click();
    await page.waitForSelector(PANEL);
    assert.deepEqual(await page.locator(`${PANEL} .feedback-aspect`).evaluateAll(labels => labels.map(label =>
        [label.textContent.trim(), label.querySelector('input').checked])), [
        ['Pacing', true], ['Point of view', true], ['Continuity', true],
        ['Voice and tense', true], ['Dialogue', true], ['Clarity', true],
        ['Opening', true], ['Tension', true]
    ], 'the checklist starts with everything switched on, the reader lenses included');
    assert.equal((await page.locator(`${PANEL} .feedback-scope-on`).textContent()).trim(), 'This scene');
    await page.waitForFunction(() => /^Reading /.test(window.__test.getApp().feedbackPreviewText));
    assert.equal((await page.locator(`${PANEL} .feedback-read`).textContent()).trim(),
        'Reading 16 words in "First scene"', 'and how much prose a read would take in');

    // A read streams its notes in, each one quoting the draft.
    await page.evaluate(() => { window.__hold = true; });
    await typeRun(page);
    await page.waitForFunction(() => window.__test.getApp().feedbackNotes.length === 1);
    assert.equal(await page.locator(NOTE).count(), 1, 'the first note is shown while the rest arrives');
    assert.deepEqual(await noteAt(page, 0), ['Pacing', 'Sable crossed the yard in three steps',
        'The crossing is over before the scene feels it. Let the yard take a moment.']);
    assert.equal(await page.evaluate(() => window.__test.getApp().feedbackBusy), true);
    assert.match(await status(page), /^Reading /);
    await page.waitForSelector(CANCEL, { state: 'visible' });
    await page.waitForSelector(RUN, { state: 'hidden' });
    assert.equal(await page.locator(CANCEL).isVisible(), true);
    assert.equal(await page.locator(RUN).isVisible(), false, 'Run gives way to Cancel while it reads');

    await page.evaluate(() => window.__release());
    await page.waitForFunction(() => window.__test.getApp().feedbackBusy === false);
    assert.equal(await page.locator(NOTE).count(), 2);
    assert.deepEqual(await noteAt(page, 1), ['Continuity', 'the bell rang',
        'The bell rang at the start of this scene as well.']);
    assert.equal(await status(page), '2 notes on "First scene"');
    await page.waitForSelector(`${PANEL} .feedback-empty`, { state: 'hidden' });
    assert.equal(await page.locator(`${PANEL} .feedback-empty`).isVisible(), false);
    await page.evaluate(() => { window.__hold = false; });

    // What went out: the draft, where it is from, and what to look for.
    const [sent] = await prompts(page);
    assert.ok(sent.includes(PROSE), 'the prose on the page is what the model is given');
    assert.ok(sent.includes('SCENE: First scene'));
    assert.ok(sent.includes('POINT OF VIEW: Sable, past tense'), 'with what the scene is written in');
    assert.ok(sent.includes('THE STORY BIBLE'), 'the draft is read against the story bible');
    assert.ok(sent.includes('CAST:\n- Sable Marr — A harbour pilot who cannot swim.'),
        'so a note is about this story\'s own people');
    // A note about continuity is about a number that does not add up, and the
    // numbers a chapter has settled are on its own record rather than in the prose
    // of the scene being read.
    assert.ok(sent.includes('WHAT THIS CHAPTER HAS ALREADY SETTLED (') &&
        sent.includes('- 23:44 the bell rang') && sent.includes('- twelve accounts counted'),
        'and against the times and counts the chapter has already settled');
    assert.ok(sent.includes('THE CHAPTER BEING WRITTEN ("First chapter")'),
        'and against the plan of the chapter the scene belongs to');
    assert.ok(sent.includes('\nOpen on the bell ringing\nShe counts the accounts twice'),
        'and the chapter\'s own plan as the writer wrote it');
    assert.ok(sent.indexOf('THE STORY BIBLE') < sent.indexOf('DRAFT:'), 'the bible comes before the draft');
    assert.ok(sent.includes('- Pacing:') && sent.includes('- Clarity:'), 'and the whole checklist by default');
    const [call] = await page.evaluate(() => window.__calls.slice());
    assert.equal(call.task, 'feedback', 'the read picks the feature\'s own provider and model');
    assert.match(call.system, /fiction editor/);

    // Copy hands the notes over as one piece of text.
    await page.evaluate(() => {
        window.__copied = '';
        Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: { writeText: async text => { window.__copied = text; } }
        });
    });
    await page.locator(COPY).click();
    await page.waitForFunction(() => !!window.__copied);
    const copied = await page.evaluate(() => window.__copied);
    assert.ok(copied.startsWith('Draft feedback on "First scene" — 2 notes\n'), copied.split('\n')[0]);
    assert.ok(copied.includes('  "Sable crossed the yard in three steps"'), 'every note quotes the draft');
    assert.ok(copied.includes('The bell rang at the start of this scene as well.'));
    await page.waitForFunction(() => [...document.querySelectorAll('.feedback-footer button')]
        .some(button => button.textContent.trim() === 'Copied'));
    // The button says so for a moment, then goes back to offering the copy.
    await page.waitForFunction(() => [...document.querySelectorAll('.feedback-footer button')]
        .some(button => button.textContent.trim() === 'Copy notes'), null, { timeout: 4000 });

    // The checklist is the writer's: what they switch off is not asked for again.
    await page.locator(`${PANEL} .feedback-aspect:has-text("Pacing") input`).uncheck();
    assert.deepEqual(await page.evaluate(() =>
        JSON.parse(localStorage.getItem('writingway:aiSettings')).feedbackAspects),
    ['pov', 'continuity', 'voice', 'dialogue', 'clarity', 'opening', 'tension'],
    'and is kept with the AI settings');
    await clearPrompts(page);
    await typeRun(page);
    await page.waitForFunction(() => window.__test.getApp().feedbackBusy === false);
    const [withoutPacing] = await prompts(page);
    assert.ok(!withoutPacing.includes('- Pacing:'), 'what was switched off is not looked for');
    assert.ok(withoutPacing.includes('- Continuity:'), 'and the rest still is');

    // A pass takes a set of things to look for in one click: the copy pass is what
    // contradicts the story and what is hard to follow, and nothing else.
    await page.locator(`${PANEL} .feedback-pass-btn:has-text("Copy pass")`).click();
    assert.deepEqual(await page.evaluate(() => window.__test.getApp().feedbackAspects),
        ['continuity', 'clarity'], 'a pass sets the checklist to exactly its own aspects');
    assert.deepEqual(await page.evaluate(() =>
        JSON.parse(localStorage.getItem('writingway:aiSettings')).feedbackAspects),
    ['continuity', 'clarity'], 'and the pass is what is kept with the settings');
    await clearPrompts(page);
    await typeRun(page);
    await page.waitForFunction(() => window.__test.getApp().feedbackBusy === false);
    const [copyPass] = await prompts(page);
    assert.ok(copyPass.includes('- Continuity:') && copyPass.includes('- Clarity:'));
    assert.ok(!copyPass.includes('- Dialogue:'), 'a pass asks for nothing outside itself');

    // What the writer was trying for goes with the read, and the notes are told to
    // judge the draft against it.
    await page.locator(`${PANEL} #feedbackNote`).fill('The silence is meant to be awkward.');
    await clearPrompts(page);
    await typeRun(page);
    await page.waitForFunction(() => window.__test.getApp().feedbackBusy === false);
    const [withNote] = await prompts(page);
    assert.ok(withNote.includes('WHAT THE WRITER WAS TRYING FOR (their own words, not part ' +
        'of the draft): The silence is meant to be awkward.'));
    assert.ok(withNote.includes('Judge the draft against that'));

    // Back to everything, and no note, so the rest of the run reads the whole
    // checklist as the panel opens.
    await page.locator(`${PANEL} #feedbackNote`).fill('');
    await page.locator(`${PANEL} .feedback-pass-btn:has-text("Everything")`).click();
    assert.equal(await page.evaluate(() => window.__test.getApp().feedbackAspects.length),
        await page.evaluate(() => window.DraftFeedback.allAspects().length),
        'Everything switches the whole checklist back on');

    // The chapter scope reads every scene of the chapter, in order.
    await page.locator(CHAPTER_BUTTON).click();
    await page.waitForFunction(() => window.__test.getApp().feedbackScope === 'chapter');
    await page.waitForFunction(() => /in "First chapter"$/.test(window.__test.getApp().feedbackPreviewText));
    await clearPrompts(page);
    await typeRun(page);
    await page.waitForFunction(() => window.__test.getApp().feedbackBusy === false);
    const [chapterSent] = await prompts(page);
    assert.ok(chapterSent.includes('CHAPTER: First chapter'));
    assert.ok(chapterSent.includes('SCENES IN ORDER:\n- First scene\n- Second scene'));
    assert.ok(chapterSent.includes(PROSE), 'the scene on screen is read from the editor');
    assert.ok(chapterSent.includes(SECOND), 'and the other scenes from the database');
    assert.equal(await status(page), '2 notes on "First chapter"');

    // Another scene is another draft: its prose, and no notes about the last one.
    await page.evaluate(async id => { await window.__test.getApp().loadScene(id); }, second.id);
    await page.waitForFunction(() => window.__test.getApp().feedbackNotes.length === 0);
    assert.equal(await page.locator(NOTE).count(), 0);
    await page.waitForSelector(`${PANEL} .feedback-empty`, { state: 'visible' });
    assert.equal(await page.locator(`${PANEL} .feedback-empty`).isVisible(), true);

    // A scene with no prose yet has nothing to read.
    await page.locator(SCENE_BUTTON).click();
    await page.locator('.editor-textarea').fill('');
    await page.waitForFunction(() => window.__test.getApp().currentScene.content === '');
    await clearPrompts(page);
    await page.locator(RUN).click();
    await page.waitForFunction(() =>
        window.__test.getApp().feedbackStatus === 'This scene has no prose yet.');
    assert.equal(await page.locator(NOTE).count(), 0);
    assert.equal(await page.locator(STATUS).evaluate(element => element.className.includes('error')), true);

    // Back to prose, and a read stopped by its own Cancel.
    await page.locator('.editor-textarea').fill(PROSE);
    await page.evaluate(() => { window.__hang = true; });
    await clearPrompts(page);
    await page.locator(RUN).click();
    await page.waitForFunction(() => window.__test.getApp().feedbackBusy === true);
    await page.locator(CANCEL).click();
    await page.waitForFunction(() => window.__test.getApp().feedbackBusy === false);
    assert.equal(await status(page), 'Cancelled');
    await page.waitForSelector(RUN, { state: 'visible' });
    assert.equal(await page.locator(RUN).isVisible(), true, 'and Run comes back');
    await page.evaluate(() => { window.__hang = false; });

    // Closing the panel while a read is running stops it too.
    await page.evaluate(() => { window.__hang = true; });
    await clearPrompts(page);
    await page.locator(RUN).click();
    await page.waitForFunction(() => window.__test.getApp().feedbackBusy === true);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.__test.getApp().showDraftFeedback === false);
    // The read is stopped, and the panel is free again once the step it was in
    // unwinds: closing the panel never leaves a live read behind.
    await page.waitForFunction(() => window.__test.getApp().feedbackBusy === false);
    await page.evaluate(() => { window.__hang = false; window.__hold = false; });

    // Notes are what the panel keeps: reopening shows the last read again.
    await page.locator(BUTTON).click();
    await page.waitForSelector(PANEL);
    assert.equal(await page.locator(NOTE).count(), 0, 'a stopped read left no notes behind');
    await clearPrompts(page);
    await typeRun(page);
    await page.waitForFunction(() => window.__test.getApp().feedbackBusy === false);
    assert.equal(await page.locator(NOTE).count(), 2);

    // A phone gets the panel inside its own width, and Copy within reach.
    await page.waitForSelector(COPY, { state: 'visible' });
    assert.equal(await page.locator(COPY).isVisible(), true, 'Copy sits with the notes it copies');
    const desk = await measure(page);
    console.log('     desk layout: ' + JSON.stringify(desk));
    assert.deepEqual([desk.page, desk.notes], [0, 0], 'the panel holds its notes without overflowing');
    await page.setViewportSize({ width: 390, height: 800 });
    await page.waitForTimeout(200);
    const phone = await measure(page);
    console.log('     phone layout: ' + JSON.stringify(phone));
    assert.equal(phone.page, 0, 'the panel does not run off a phone screen');
    assert.ok(phone.notes <= 1, `the notes fit a phone (${phone.notes}px over)`);
    assert.ok(phone.panelRight <= 390 && phone.copyRight <= 390, 'and Copy stays on the screen');

    // The read can be pointed at its own provider and model, like the other features.
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.locator(`${PANEL} .modal-header button`).click();
    await page.waitForFunction(() => window.__test.getApp().showDraftFeedback === false);
    await page.evaluate(() => { window.__test.getApp().showAISettings = true; });
    await page.waitForFunction(() => document.querySelectorAll('[x-text="task.name"]').length >= 6);
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('[x-text="task.name"]')]
        .map(element => element.textContent.trim())), [
        'Draft writing', 'Chapter draft', 'Scene planning', 'Workshop chat', 'Draft feedback', 'Summaries'
    ], 'AI Configuration offers a feature of its own for every step');
    assert.equal(await page.locator('[x-model="aiTaskSettings[task.id].provider"]').count(), 6,
        'each of the six features has its own provider picker');

    // A note is answered rather than only read: Fix it opens the rewrite the app
    // already has, holding the words the note quoted with the note itself as the
    // instruction, so the writer reads the prompt and the diff before anything lands.
    const heldBefore = await page.evaluate(() => {
        const app = window.__test.getApp();
        return { preset: app.rewritePresetId, instruction: app.rewriteCustomInstruction };
    });
    await page.evaluate(() => { window.__test.getApp().showAISettings = false; });
    await page.locator(BUTTON).click();
    await page.waitForSelector(PANEL);
    assert.equal(await page.locator(NOTE).count(), 2, 'the notes the last read gave are still there');
    await page.locator(`${NOTE} .feedback-note-fix`).nth(1).click();
    await page.waitForSelector('.rewrite-modal');
    assert.equal(await page.evaluate(() => window.__test.getApp().showDraftFeedback), false,
        'the notes give way to the passage one of them is about');
    assert.equal(await page.evaluate(() => window.__test.getApp().rewriteOriginalText), 'the bell rang',
        'and the passage is the words the note quoted, and nothing else');
    assert.equal(await page.locator('#rewritePresetSelect').inputValue(), 'custom',
        'the note is the instruction the modal is holding');
    const fixInstruction = await page.evaluate(() => window.__test.getApp().rewriteCustomInstruction);
    assert.ok(fixInstruction.includes('The bell rang at the start of this scene as well.'),
        'which is the note, as it was read');
    assert.ok(fixInstruction.includes('change nothing outside it'),
        'and it says the passage is the only thing there is to change');
    await page.locator('.rewrite-modal button:has-text("Prompt")').click();
    const fixPrompt = await page.locator('.rewrite-preview').textContent();
    assert.ok(fixPrompt.includes('ORIGINAL TEXT:\nthe bell rang\n'), 'the prompt holds the passage');
    assert.ok(fixPrompt.includes(fixInstruction),
        'and the note\'s instruction, which is what the writer can read before it runs');

    await page.evaluate(() => { window.__rewrite = 'no bell sounded'; });
    await page.locator('.rewrite-modal button:has-text("Rewrite")').click();
    await page.waitForFunction(() => !!window.__test.getApp().rewriteDiff);
    const rewriteCall = (await page.evaluate(() => window.__calls.slice())).pop();
    assert.equal(rewriteCall.task, 'writing', 'a note is answered by the rewrite feature, not the read');
    await page.locator('.rewrite-modal button:has-text("Accept")').click();
    await page.waitForFunction(() => window.__test.getApp().showRewriteModal === false);
    assert.equal(await page.evaluate(() => window.__test.getApp().currentScene.content),
        'The wind took the sail. Sable crossed the yard in three steps and no bell sounded.',
        'accepting puts the answer where the note said the trouble was');
    // The note's instruction is a one-off: what the writer had chosen to rewrite with
    // is theirs again once the modal is closed.
    assert.deepEqual(await page.evaluate(() => {
        const app = window.__test.getApp();
        return { preset: app.rewritePresetId, instruction: app.rewriteCustomInstruction };
    }), heldBefore, 'and the writer\'s own rewrite settings come back with it');
    assert.equal(await page.evaluate(() => window.__test.getApp().rewriteHeldChoice), null);

    // The words a note quotes can be gone by the time it is answered, since the
    // passage may have been rewritten: the note says so rather than opening a rewrite
    // on nothing at all. The same prose stands in the chapter's other scene as well,
    // and the writer changes that place too, so the words are gone from the chapter
    // entire.
    await page.evaluate(async id => {
        await db.content.update(id, {
            text: 'The wind took the sail and the yard was empty. ' +
                'The harbour bell answered from the far side of the water.'
        });
    }, first.id);
    await page.locator(BUTTON).click();
    await page.waitForSelector(PANEL);
    await page.locator(`${NOTE} .feedback-note-fix`).nth(1).click();
    await page.waitForFunction(() =>
        /not in the draft as it stands/.test(window.__test.getApp().feedbackStatus));
    assert.equal(await page.evaluate(() => window.__test.getApp().showRewriteModal), false,
        'and no rewrite opens on words that are no longer in the draft');

    // A note from a chapter read can point at a scene that is not the one on screen:
    // the app opens the scene that holds the words, since that is where the passage is.
    await page.evaluate(async () => {
        const app = window.__test.getApp();
        app.showDraftFeedback = true;
        return window.DraftFeedback.fix(app, {
            label: 'Continuity', quote: 'The harbour bell answered',
            note: 'The bell cannot answer twice in one night.'
        });
    });
    await page.waitForSelector('.rewrite-modal');
    assert.equal(await page.evaluate(() => window.__test.getApp().currentScene.id), first.id,
        'the scene that holds the words is opened');
    assert.equal(await page.evaluate(() => window.__test.getApp().rewriteOriginalText),
        'The harbour bell answered', 'and the passage comes from that scene');
    await page.locator('.rewrite-modal button:has-text("Discard")').click();
    await page.waitForFunction(() => window.__test.getApp().showRewriteModal === false);

    console.log('Draft feedback: the checklist, the streamed notes, Copy and the rewrite a note ' +
        'asks for passed.');
});
