// Chapter draft: the Draft button in the chapter's outline panel writes the
// chapter's prose from its scenes, one scene at a time. The AI is stubbed, so
// the test covers what the app sends, where the prose lands, what it leaves
// alone, and how a draft is stopped.
const assert = require('node:assert/strict');
const { run, openProject } = require('./browser-fixture');

const DRAFT = '.summary-panel .chapter-draft-button';
const CANCEL = '.summary-panel .chapter-draft-cancel';
const HINT = '.summary-panel .sheet-field-draft .sheet-field-hint';
const STATUS = '.summary-panel .chapter-draft-status';
const FACTS = '.summary-panel .settled-facts-open';

const BEATS = ['Open on the bell ringing', 'She counts the accounts twice', 'The tide turns at midnight'];

const statusText = async page => (await page.locator(STATUS).textContent()).trim();

// Replace the AI with prose named after the beat it was given, and keep every
// prompt and call the draft makes. A call made while window.__hang is set waits
// for the abort instead of answering, so a draft can be cancelled mid-scene. A
// call made while window.__gate is set waits for window.__release, so what the
// chapter box holds between two scenes can be read. A call whose beat names the
// text in window.__cut comes back as an answer that stopped short of its end, for
// the reason in window.__cutWhy: 'room' (the app's own room per scene) or 'stream'
// (an answer cut off by the clock of whatever was carrying it). Every such answer
// is cut while window.__cutOnce is false, and only the first one for a beat while
// it is true, so a scene the app writes again can be made to finish.
// A call whose beat names the text in window.__nothing comes back with nothing in
// it at all, the way generation.js fails one when the model spends the whole room it
// was given thinking and never writes a word: the same reason rides on the failure
// ("room"), so the app can tell it from a refusal or from a model that sends nothing
// back. Every such call fails while window.__nothingOnce is false, and only the first
// one for a beat while it is true, so a scene the app writes again in a bigger room
// can be made to answer.
// A reading of what a scene settled is asked for through the Summaries feature as
// the draft runs; those calls are kept in their own lists, so every prompt and
// call below is the scene generator's own.
const stubDraft = page => page.evaluate(() => {
    window.__prompts = [];
    window.__calls = [];
    // The reading of what a scene settled goes out through the Summaries feature
    // while the draft runs, so it is kept apart from the drafting calls: the
    // prompts and the calls below are the scene generator's own.
    window.__factPrompts = [];
    window.__factCalls = [];
    window.__hang = false;
    window.__gate = false;
    window.__release = null;
    window.__cut = null;
    window.__cutWhy = 'room';
    window.__cutOnce = false;
    window.__cutCount = 0;
    window.__nothing = null;
    window.__nothingOnce = false;
    window.__nothingCount = 0;
    window.Generation.streamGeneration = async (prompt, emit, app, options = {}) => {
        // A draft's prompt is the object buildBeatPrompt returns; a reading of
        // what a scene settled is asked for as messages, in the shape a summary
        // is. Both are read here as the messages that go out.
        const messages = Array.isArray(prompt) ? prompt : (prompt.messages || []);
        const user = messages.find(message => message.role === 'user').content;
        // A reading of what a passage settled: the facts the passage gives, one
        // per line, in the shape the app reads them back in.
        if (options.task === 'summary') {
            window.__factPrompts.push(user);
            window.__factCalls.push({ task: options.task, maxTokens: options.maxTokens });
            const settled = [];
            if (user.includes('bell ringing')) settled.push('23:44 the bell rang');
            if (user.includes('counts the accounts')) settled.push('twelve accounts counted');
            const answer = settled.join('\n');
            for (const piece of answer.match(/[\s\S]{1,16}/g) || []) emit(piece);
            return { text: answer, truncated: false, stoppedBecause: '' };
        }
        window.__prompts.push(user);
        window.__calls.push({ task: options.task, maxTokens: options.maxTokens });
        if (window.__gate) {
            await new Promise(resolve => {
                window.__release = () => { window.__release = null; resolve(); };
            });
        }
        if (window.__hang) {
            await new Promise(resolve => options.signal.addEventListener('abort', resolve, { once: true }));
            options.signal.throwIfAborted();
        }
        const beat = (user.match(/Scene Instructions: ([^\n]+)/) || [])[1] || 'the beat';
        if (window.__nothing && beat.includes(window.__nothing)) {
            window.__nothingCount++;
            if (!window.__nothingOnce || window.__nothingCount === 1) {
                const error = new Error('The model returned no prose. Check the model or increase Max ' +
                    'Length. (anthropic: the answer ran into the length it was given before any prose ' +
                    'came out, and stopped with "max_tokens".)');
                error.reason = 'room';
                throw error;
            }
        }
        const answer = `Prose for ${beat}.`;
        for (const piece of answer.match(/[\s\S]{1,16}/g) || []) {
            options.signal?.throwIfAborted();
            emit(piece);
        }
        const odd = !!window.__cut && beat.includes(window.__cut);
        const truncated = odd && (!window.__cutOnce || window.__cutCount === 0);
        if (truncated) window.__cutCount++;
        return { text: answer, truncated, stoppedBecause: truncated ? window.__cutWhy : '' };
    };
});

const prompts = page => page.evaluate(() => window.__prompts.map(user => user));
const calls = page => page.evaluate(() => window.__calls.map(call => call));
const factCalls = page => page.evaluate(() => window.__factCalls.map(call => call));
const factPrompts = page => page.evaluate(() => window.__factPrompts.map(user => user));
// What the chapter has settled, as its record holds it.
const factsOf = (page, chapterId) => page.evaluate(id => db.chapters.get(id)
    .then(row => String((row && row.facts) || '').split('\n').filter(Boolean)), chapterId);

// The chapter's scenes, with the prose each one holds.
const scenesOf = (page, projectId, chapterId) => page.evaluate(async ({ projectId, chapterId }) => {
    const scenes = await db.scenes.where('projectId').equals(projectId).toArray();
    const mine = scenes.filter(scene => scene.chapterId === chapterId)
        .sort((one, other) => (one.order || 0) - (other.order || 0));
    const rows = [];
    for (const scene of mine) {
        const content = await db.content.get(scene.id);
        rows.push({
            title: scene.title, beat: scene.summary || '',
            words: (content && content.wordCount) || 0, text: (content && content.text) || '',
            stoppedShort: !!scene.stoppedShort, stoppedWhy: scene.stoppedWhy || ''
        });
    }
    return rows;
}, { projectId, chapterId });

// Wait for the scenes a run just made: a read can arrive before the write.
async function settled(page) {
    await page.waitForFunction(() => window.__test.getApp().chapterScenesBusy === false);
    await page.waitForTimeout(400);
}

async function openChapter(page, chapterId) {
    await page.evaluate(async id => window.__test.getApp().openChapterSummary(id), chapterId);
    await page.waitForSelector('.summary-panel.open .sheet-fields');
}

run(async page => {
    const { project, chapter, first } = await openProject(page);
    await stubDraft(page);
    // Save the scene the fixture filled in through the app, so the chapter knows
    // how long it is: a scene's length is recorded when it is saved.
    await page.evaluate(async id => {
        const app = window.__test.getApp();
        await app.loadScene(id);
        await app.saveScene();
    }, first.id);
    await page.waitForFunction(id => window.__test.getApp().currentScene?.id === id, first.id);

    // The chapter's scenes, as the planner lands them: the two it already had, one
    // of them written, plus one scene per beat of its outline. The beats go onto
    // the chapter's own outline, which is the plan the draft writes to.
    await page.evaluate(async ({ projectId, chapterId, beats }) => {
        const app = window.__test.getApp();
        await db.chapters.update(chapterId, {
            fields: { Beats: beats.join('\n') }, modified: new Date(), updatedAt: Date.now()
        });
        for (const beat of beats) {
            await window.__test.seedScene(projectId, chapterId, beat);
        }
        await app.loadChapters();
    }, { projectId: project.id, chapterId: chapter.id, beats: BEATS });
    await settled(page);
    await openChapter(page, chapter.id);
    assert.equal((await scenesOf(page, project.id, chapter.id)).length, 5);

    // The button names the work and nothing else. How many scenes it will write
    // and how long they come to are the plan's business, not a label to read, and a
    // button that can run has nothing to explain.
    assert.equal(await page.locator(DRAFT).textContent(), 'Generate Chapter');
    assert.equal(await page.locator(DRAFT).isDisabled(), false);
    assert.equal(await page.locator(HINT).textContent(), '');
    assert.equal(await page.locator(HINT).isVisible(), false,
        'a button that can run says nothing beside it');

    // A character on file is part of the story's bible, so every scene the draft
    // writes carries it, along with the chapter's own plan from its outline.
    await page.evaluate(async id => {
        await db.compendium.add({
            id: 'mira-vance', projectId: id, category: 'characters', title: 'Mira Vance',
            summary: 'A harbour pilot who cannot swim.', body: '', fields: {}, tags: []
        });
    }, project.id);

    await page.locator(DRAFT).click();
    await page.waitForFunction(() => window.__test.getApp().chapterDraftBusy === false &&
        /^Wrote \d+ scenes? in /.test(window.__test.getApp().chapterDraftStatus));
    assert.equal(await statusText(page), 'Wrote 4 scenes in "First chapter"');

    // The prose landed in the scenes themselves, in order, and the scene that
    // already had prose was left exactly as it was.
    assert.deepEqual((await scenesOf(page, project.id, chapter.id)).map(scene => [scene.title, scene.text]), [
        ['First scene', 'Manuscript.'],
        ['Second scene', 'Prose for Second scene.'],
        ['Open on the bell ringing', 'Prose for Open on the bell ringing.'],
        ['She counts the accounts twice', 'Prose for She counts the accounts twice.'],
        ['The tide turns at midnight', 'Prose for The tide turns at midnight.']
    ], 'every unwritten scene holds its own prose, and the written scene is untouched');
    assert.deepEqual((await scenesOf(page, project.id, chapter.id)).map(scene => scene.words),
        [1, 4, 7, 7, 7], 'and each scene knows how long it is');
    // The chapter's own text is the page the draft writes to: the pane holds the
    // chapter rather than following the scenes, so the chapter comes together in
    // one window instead of scene by scene replacing the one before it.
    assert.equal(await page.evaluate(() => window.__test.getApp().currentScene), null,
        'the draft puts the scene down rather than walking the scenes onto the page');
    assert.equal(await page.locator('.editor-textarea').count(), 0,
        'so no scene\'s editor takes the chapter\'s place while it is written');
    assert.equal(await page.locator('.chapter-text').inputValue(),
        'Manuscript.\n\nProse for Second scene.\n\nProse for Open on the bell ringing.\n\n' +
        'Prose for She counts the accounts twice.\n\nProse for The tide turns at midnight.',
        'and the chapter\'s own text holds the whole chapter, its scenes in order');

    // What the app asked for: one prompt per scene written, in order, each the
    // scene generator prompt with the story's material dropped into its names.
    const asked = await prompts(page);
    assert.equal(asked.length, 4, 'one prompt per scene written');
    // The one line the app writes of its own, and the reason it writes it: a scene
    // is a share of the chapter's own length, and a model that is not told the share
    // writes a scene of its own length. This chapter's outline names no length, so
    // the app divides out its own size for one scene (see SCENE_WORDS).
    const appSize = 'Length: about 500 words. Write the scene to that length and end it there rather ' +
        'than running long, which takes the chapter past the length it was planned for.';
    for (const user of asked) {
        assert.ok(user.includes('THE CHAPTER SO FAR:'), 'each scene carries the chapter written so far');
        assert.ok(user.includes('CAST:\n- Mira Vance — A harbour pilot who cannot swim.'),
            'and the cast on file, under the name the prompt asks for it by');
        assert.ok(user.includes('\nScene Instructions: '), 'and its own beat');
        assert.ok(user.trim().endsWith('narration and dialogue as contextually\n\n' + appSize),
            'with the length the scene is asked for under it, and nothing else of the app\'s');
    }
    assert.ok(asked[0].includes('\nScene Instructions: Second scene\n'),
        'the first scene written is the first one without prose');
    // The scene generator prompt asks for the prose already in the scene; this one
    // has none, so nothing stands under the name.
    assert.ok(asked[0].includes('Preceding Text:\n\n\nSynopsis:'),
        'the empty scene carries no prose under the name the prompt asks for it by');
    assert.ok(asked[0].includes('THE CHAPTER SO FAR:\nManuscript.'),
        'and it is written after the prose the chapter already had');
    assert.ok(asked[1].includes('Prose for Second scene.'), 'the next scene sees the one just written');
    assert.ok(asked[3].includes('Prose for She counts the accounts twice.'));
    assert.deepEqual((await calls(page)).map(call => call.task), ['drafting', 'drafting', 'drafting', 'drafting'],
        'a chapter draft is its own feature in AI settings');
    assert.deepEqual([...new Set((await calls(page)).map(call => call.maxTokens))], [1000],
        'and asks for room for a scene rather than the next paragraph');

    // What each scene settled is read back out of its prose and kept on the
    // chapter, and the scenes written after it are sent it: a draft invents a
    // number when nothing says which one is true, and the prose that has already
    // been written is the only place that does. The reading goes out through the
    // Summaries feature, since it is the same kind of pass over the prose, and the
    // prose the chapter already held is read first, so a scene written into a
    // part-written chapter keeps to what is already on its page.
    assert.deepEqual(await factsOf(page, chapter.id), ['23:44 the bell rang', 'twelve accounts counted'],
        'the times and counts the scenes gave are kept on the chapter');
    assert.equal((await factCalls(page)).length, 5,
        'the prose the chapter already held, then each scene the draft wrote');
    assert.deepEqual([...new Set((await factCalls(page)).map(call => call.task))], ['summary'],
        'a reading is asked for through the Summaries feature');
    assert.ok((await factPrompts(page))[0].includes('Manuscript.'),
        'and the first reading is of the prose the chapter already had');
    assert.ok(!asked[1].includes('WHAT THIS CHAPTER HAS ALREADY SETTLED'),
        'a scene is not sent facts that have not been settled yet');
    assert.ok(asked[2].includes('WHAT THIS CHAPTER HAS ALREADY SETTLED (') &&
        asked[2].includes('- 23:44 the bell rang'),
        'the scene written after that time is sent it, to keep to');
    assert.ok(asked[3].includes('- twelve accounts counted'),
        'and the scene after that is sent both of them');

    // The writer reads the list and corrects it: what a model read out of a
    // passage is a proposal, and the writer's own list is what the next scene is
    // written to.
    assert.equal(await page.locator(FACTS).textContent(), 'Settled facts (2)');
    await page.locator(FACTS).click();
    await page.waitForSelector('.settled-facts-modal');
    assert.equal(await page.locator('.settled-facts-input').inputValue(),
        '23:44 the bell rang\ntwelve accounts counted',
        'the box holds the facts the chapter has settled, one per line');
    await page.locator('.settled-facts-input').fill('23:41 the bell rang\ntwelve accounts counted');
    await page.locator('.settled-facts-keep').click();
    await page.waitForFunction(() => !!window.__test.getApp().settledFactsStatus);
    assert.deepEqual(await factsOf(page, chapter.id), ['23:41 the bell rang', 'twelve accounts counted'],
        'keeping the writer\'s own list is what the chapter holds');
    assert.equal(await page.locator(FACTS).textContent(), 'Settled facts (2)');
    const corrected = await page.evaluate(async () => {
        const app = window.__test.getApp();
        const chapter = app.summaryChapter();
        const scene = (app.scenes || []).find(row => row.chapterId === chapter.id &&
            row.title === 'The tide turns at midnight');
        const prompt = await window.ChapterDraft.promptForScene(app, chapter, scene.id, app.chapterOutlineFields);
        return prompt.asString();
    });
    assert.ok(corrected.includes('- 23:41 the bell rang'),
        'the next scene is written to the corrected time');
    assert.ok(!corrected.includes('23:44'), 'and not to the one it replaced');
    await page.locator('.settled-facts-modal .modal-header button').click();
    await page.waitForFunction(() => window.__test.getApp().showSettledFacts === false);

    // With every scene written, there is nothing left to draft: the same button,
    // disabled, with the reason said beside it.
    assert.equal(await page.locator(DRAFT).textContent(), 'Generate Chapter');
    assert.equal(await page.locator(DRAFT).isDisabled(), true);
    assert.equal(await page.locator(HINT).textContent(), 'Every one of the 5 scenes already has prose');
    assert.equal(await page.locator(HINT).isVisible(), true);
    const again = await page.evaluate(async () => {
        const app = window.__test.getApp();
        return window.ChapterDraft.run(app, app.summaryChapter(), { fields: app.chapterOutlineFields });
    });
    assert.equal(again, '', 'a second draft does nothing');
    assert.equal(await statusText(page), 'Every one of the 5 scenes already has prose.');
    assert.equal((await prompts(page)).length, 4, 'and asks the model nothing');

    // A chapter whose outline names a length shares it out between its scenes,
    // and a scene the writer has open shows the drafted prose at once.
    await page.evaluate(async () => {
        const app = window.__test.getApp();
        const made = await window.__test.seedChapter(app.currentProject.id, 'Sized chapter');
        await db.chapters.update(made.id, {
            fields: { 'Length and POV': '~1,200 words, close third, past tense' }, modified: new Date()
        });
        const one = await window.__test.seedScene(app.currentProject.id, made.id, 'Sized one');
        await window.__test.seedScene(app.currentProject.id, made.id, 'Sized two');
        await app.loadChapters();
        await app.loadScene(one.id);
        await app.openChapterSummary(made.id);
    });
    await page.waitForSelector('.summary-panel.open .sheet-fields');
    assert.equal(await page.locator(DRAFT).textContent(), 'Generate Chapter',
        'the button is named the same whatever it is about to write');
    await page.locator(DRAFT).click();
    await page.waitForFunction(() =>
        /^Wrote \d+ scenes? in /.test(window.__test.getApp().chapterDraftStatus));
    assert.equal(await statusText(page), 'Wrote 2 scenes in "Sized chapter"');
    // The draft writes into the chapter's own text and leaves the scene it wrote
    // as a scene: nothing walks the editor through the chapter as it is written.
    assert.equal(await page.evaluate(() => window.__test.getApp().currentScene), null,
        'the draft puts the scene that was open down');
    assert.equal(await page.locator('.editor-textarea').count(), 0,
        'so the scene\'s editor does not take the chapter\'s place');
    assert.equal(await page.locator('.chapter-text').inputValue(), 'Prose for Sized one.\n\nProse for Sized two.',
        'and the chapter\'s own text holds the whole of what the draft wrote');
    const sizedAsked = (await prompts(page)).slice(4);
    assert.equal(sizedAsked.length, 2);
    assert.ok(!sizedAsked[0].includes('THE CHAPTER SO FAR:'),
        'the chapter\'s first scene has nothing before it to keep the thread of');
    assert.ok(sizedAsked[1].includes('THE CHAPTER SO FAR:\nProse for Sized one.'),
        'and the second has the first');
    assert.deepEqual((await calls(page)).slice(4).map(call => call.maxTokens), [1200, 1200],
        'the room asked for follows the scene length');

    // A draft that is stopped keeps what it already wrote and nothing more.
    const stopped = await page.evaluate(async () => {
        const app = window.__test.getApp();
        const made = await window.__test.seedChapter(app.currentProject.id, 'Stopped chapter');
        const one = await window.__test.seedScene(app.currentProject.id, made.id, 'Stopped one');
        await window.__test.seedScene(app.currentProject.id, made.id, 'Stopped two');
        await app.loadChapters();
        await app.loadScene(one.id);
        await app.openChapterSummary(made.id);
        window.__hang = true;
        return made.id;
    });
    await page.waitForSelector('.summary-panel.open .sheet-fields');
    await page.locator(DRAFT).click();
    await page.waitForFunction(() => window.__test.getApp().chapterDraftBusy === true);
    await page.waitForFunction(() => (document.querySelector('.chapter-draft-status')?.textContent || '')
        .startsWith('Writing'));
    assert.equal(await page.locator(CANCEL).isVisible(), true, 'Cancel is offered while a draft runs');
    assert.equal(await page.locator('.chapter-scene-strip-row.writing').count(), 1,
        'and the strip marks the scene being written');
    await page.locator(CANCEL).click();
    await page.waitForFunction(() => window.__test.getApp().chapterDraftBusy === false);
    assert.equal(await statusText(page), 'Draft cancelled');
    assert.deepEqual((await scenesOf(page, project.id, stopped)).map(scene => scene.text), ['', ''],
        'a cancelled scene keeps no half-written prose');
    assert.equal(await page.locator('.chapter-scene-strip-row.writing').count(), 0,
        'the scene is no longer being written');
    assert.equal(await page.locator(CANCEL).isVisible(), false, 'and Cancel goes away again');
    assert.equal(await page.locator(DRAFT).isDisabled(), false, 'the button is ready to try again');

    // The chapter comes together in one place: as each scene lands, the chapter's
    // own text takes it, so the box fills scene by scene in one window rather than
    // being overwritten scene by scene or left empty until the last one.
    const filling = await page.evaluate(async () => {
        const app = window.__test.getApp();
        const made = await window.__test.seedChapter(app.currentProject.id, 'Filling chapter');
        const one = await window.__test.seedScene(app.currentProject.id, made.id, 'Fill one');
        const two = await window.__test.seedScene(app.currentProject.id, made.id, 'Fill two');
        await db.scenes.update(one.id, { summary: 'The kettle boils' });
        await db.scenes.update(two.id, { summary: 'The door opens' });
        await app.loadChapters();
        await app.loadScene(one.id);
        await app.openChapterSummary(made.id);
        window.__hang = false;
        window.__gate = true;
        return made.id;
    });
    await page.waitForSelector('.summary-panel.open .sheet-fields');
    const chapterBox = () => page.locator('.chapter-text').inputValue();
    // The chapter box holds what the chapter is at that moment, and the draft is
    // held at the gate waiting for its next scene.
    const waitForBoxAtGate = value => page.waitForFunction(wanted =>
        (document.querySelector('.chapter-text') || {}).value === wanted
        && typeof window.__release === 'function', value);
    const waitForBox = value => page.waitForFunction(wanted =>
        (document.querySelector('.chapter-text') || {}).value === wanted, value);
    await page.locator(DRAFT).click();
    await page.waitForFunction(() => typeof window.__release === 'function');
    assert.equal(await chapterBox(), '', 'the chapter box is empty before the first scene lands');
    await page.evaluate(() => window.__release());
    await waitForBoxAtGate('Prose for The kettle boils.');
    assert.equal(await chapterBox(), 'Prose for The kettle boils.',
        'the chapter box takes the first scene as soon as it lands');
    await page.evaluate(() => window.__release());
    await page.waitForFunction(() => window.__test.getApp().chapterDraftBusy === false);
    await waitForBox('Prose for The kettle boils.\n\nProse for The door opens.');
    assert.equal(await chapterBox(), 'Prose for The kettle boils.\n\nProse for The door opens.',
        'and each scene after it joins the one before, so the chapter is written in order');
    assert.equal(await page.evaluate(async id => (await db.chapters.get(id)).text, filling),
        'Prose for The kettle boils.\n\nProse for The door opens.',
        'the growing chapter is saved as it goes, so a draft stopped partway keeps what it wrote');
    await page.evaluate(() => { window.__gate = false; });

    // The scenes the strip is showing as stopped short: which rows carry the mark,
    // read whatever the pane around them is doing.
    const shortMarks = () => page.evaluate(() => [...document.querySelectorAll('.chapter-scene-strip-row')]
        .filter(row => {
            const mark = row.querySelector('.chapter-scene-strip-short');
            return mark && getComputedStyle(mark).display !== 'none';
        })
        .map(row => row.querySelector('.chapter-scene-strip-name').value));

    // What the marked row says on its own line: how the writer is told why the
    // scene stopped short.
    const stripShortText = () => page.evaluate(() => {
        const row = [...document.querySelectorAll('.chapter-scene-strip-row')].find(item => {
            const mark = item.querySelector('.chapter-scene-strip-short');
            return mark && getComputedStyle(mark).display !== 'none';
        });
        return row ? row.querySelector('.chapter-scene-strip-short').textContent.trim() : '';
    });

    // A scene that runs out of the room it was given is written again right there
    // with twice as much, rather than being left half written for the writer to
    // notice and set going again. A scene the model cuts every time ends that
    // ladder: the app stops after three tries, keeps what the last of them wrote,
    // marks the scene, and says which one it is and what would fix it.
    const cut = await page.evaluate(async () => {
        const app = window.__test.getApp();
        const made = await window.__test.seedChapter(app.currentProject.id, 'Cut chapter');
        await window.__test.seedScene(app.currentProject.id, made.id, 'Cut one');
        await window.__test.seedScene(app.currentProject.id, made.id, 'Whole two');
        await app.loadChapters();
        await app.openChapterSummary(made.id);
        window.__cut = 'Cut one';
        window.__cutWhy = 'room';
        window.__cutOnce = false;
        return made.id;
    });
    await page.waitForSelector('.summary-panel.open .sheet-fields');
    const cutBefore = (await calls(page)).length;
    await page.locator(DRAFT).click();
    await page.waitForFunction(() => window.__test.getApp().chapterDraftBusy === false &&
        /^Wrote \d+ scenes? in /.test(window.__test.getApp().chapterDraftStatus));
    assert.equal(await statusText(page), 'Wrote 2 scenes in "Cut chapter": 1 scene written again ' +
        'with more room, and 1 stopped short of the end (Cut one, which ran out of the room it ' +
        'was given). Give each scene more room under the Draft button, then Generate Chapter ' +
        'again to write them.',
        'the app says what it did about the room, which scene is unfinished, why, and what would fix it');
    // The ladder: the room the dial gives the scene, then twice it, then twice that
    // again. The scene after it is written in the dial's room, since nothing about
    // it ran out.
    assert.deepEqual((await calls(page)).slice(cutBefore).map(call => call.maxTokens),
        [1000, 2000, 4000, 1000],
        'the scene that ran out is written again with twice the room each time, and only it');
    assert.equal((await prompts(page)).slice(cutBefore).length, 4,
        'each try is a prompt of its own rather than the same answer read twice');
    assert.equal((await prompts(page)).slice(cutBefore).every(user => user.includes(appSize)), true,
        'and every try asks for the same length: a scene written again in a bigger room is the same ' +
        'scene given room to finish in, not a longer scene');
    assert.deepEqual((await scenesOf(page, project.id, cut)).map(scene => [scene.text, scene.stoppedShort]), [
        ['Prose for Cut one.', true],
        ['Prose for Whole two.', false]
    ], 'the cut scene keeps what the last try wrote and carries the mark, and the whole one does not');
    assert.deepEqual((await scenesOf(page, project.id, cut)).map(scene => scene.stoppedWhy),
        ['room', ''], 'and the reason it stopped is kept on the scene itself');
    assert.deepEqual(await shortMarks(), ['Cut one'], 'and the strip says which scene stopped short');
    assert.equal(await stripShortText(page), 'stopped short: out of room',
        'and why it stopped: this one is the writer\'s to give more room to');
    assert.equal(await page.locator(DRAFT).isDisabled(), false,
        'the button can run again, because the chapter is not finished');
    assert.equal(await page.locator(HINT).textContent(), '', 'and says nothing beside it');

    // The next run writes the scene that stopped short and leaves the whole one
    // alone. This time the room the app gives it is enough: the first try is cut
    // and the second, given twice the room, is a whole scene, so the mark goes and
    // the writer is told the app gave it more rather than being left wondering.
    const askedBefore = (await prompts(page)).length;
    await page.evaluate(() => {
        window.__cutOnce = true;
        window.__cutCount = 0;
    });
    await page.evaluate(async id => window.__test.getApp().openChapterSummary(id), cut);
    await page.waitForSelector('.summary-panel.open .sheet-fields');
    await page.locator(DRAFT).click();
    await page.waitForFunction(() => window.__test.getApp().chapterDraftBusy === false &&
        /^Wrote \d+ scenes? in /.test(window.__test.getApp().chapterDraftStatus));
    assert.equal(await statusText(page), 'Wrote 1 scene in "Cut chapter": 1 scene written again with more room.',
        'the scene that ran out is written again rather than left to the writer');
    const rewritten = (await prompts(page)).slice(askedBefore);
    assert.equal(rewritten.length, 2, 'only the scene that stopped short is written again');
    assert.ok(rewritten[0].includes('\nScene Instructions: Cut one\n'));
    assert.ok(rewritten[1].includes('\nScene Instructions: Cut one\n'),
        'the second try asks for the same beat, with more room');
    assert.deepEqual((await calls(page)).slice(-2).map(call => call.maxTokens), [1000, 2000],
        'and the room it is given the second time is twice the first');
    assert.deepEqual((await scenesOf(page, project.id, cut)).map(scene => scene.stoppedShort), [false, false],
        'and the mark is off once the scene is whole');
    assert.deepEqual(await shortMarks(), [], 'so the strip stops saying it');
    assert.equal(await page.locator(DRAFT).isDisabled(), true, 'now the chapter is done');
    assert.equal(await page.locator(HINT).textContent(), 'Every one of the 2 scenes already has prose');

    // The writer's own save is what makes a marked scene theirs: once they have
    // been in it, the draft leaves it alone rather than writing over their work.
    await page.evaluate(async ({ projectId, chapterId }) => {
        const app = window.__test.getApp();
        const scenes = await db.scenes.where('projectId').equals(projectId).toArray();
        const one = scenes.filter(scene => scene.chapterId === chapterId)
            .sort((a, b) => (a.order || 0) - (b.order || 0))[0];
        await db.scenes.update(one.id, { stoppedShort: true });
        await app.loadChapters();
        await app.loadScene(one.id);
        app.currentScene.content = 'Typed by hand.';
        await app.saveScene();
        await app.openChapterSummary(chapterId);
    }, { projectId: project.id, chapterId: cut });
    await page.waitForFunction(() => document.querySelector('.summary-panel .chapter-draft-button')?.disabled === true);
    assert.equal((await scenesOf(page, project.id, cut))[0].stoppedShort, false,
        'saving the scene through the app takes the mark off it');
    assert.equal((await scenesOf(page, project.id, cut))[0].text, 'Typed by hand.',
        'and what the writer typed is what the scene holds');
    assert.deepEqual(await shortMarks(), []);
    assert.equal(await page.locator(HINT).textContent(), 'Every one of the 2 scenes already has prose');

    // Why a scene stopped short is the writer's to tell apart, since only one of
    // the two reasons is theirs to fix: a scene that ran out of its room wants more
    // room, which the dial beside the Draft button gives it, and one whose answer
    // was cut off wants the draft run again. The dial is the outline's own share of
    // the chapter, or more of it, and it moves nothing else.
    const roomy = await page.evaluate(async () => {
        const app = window.__test.getApp();
        const made = await window.__test.seedChapter(app.currentProject.id, 'Roomy chapter');
        await window.__test.seedScene(app.currentProject.id, made.id, 'Roomy one');
        await window.__test.seedScene(app.currentProject.id, made.id, 'Roomy two');
        await db.chapters.update(made.id, {
            fields: { 'Length and POV': 'Length and POV reminder: ~2,000 words, close third, past tense' },
            modified: new Date(), updatedAt: Date.now()
        });
        await app.loadChapters();
        await app.openChapterSummary(made.id);
        app.setChapterSceneRoom(1);
        window.__cut = 'Roomy two';
        window.__cutWhy = 'stream';
        window.__cutOnce = false;
        return made.id;
    });
    await page.waitForSelector('.summary-panel.open .sheet-fields');
    const ROOM = '.summary-panel .chapter-draft-room';
    assert.deepEqual(await page.locator(`${ROOM} option`).allTextContents(), [
        '1,000 words (the outline\'s share)',
        '1,500 words (1.5× the outline\'s share)',
        '2,000 words (2× the outline\'s share)',
        '3,000 words (3× the outline\'s share)'
    ], 'the dial offers the chapter\'s own length reminder, divided between its scenes, and more of it');
    assert.match(await page.locator(ROOM).getAttribute('title'),
        /about 1,000 words, the share the chapter's length reminder gives it/,
        'and says what that room comes to');

    const roomyBefore = (await calls(page)).length;
    await page.locator(`${ROOM} select`).selectOption('2');
    assert.equal(await page.evaluate(() => window.__test.getApp().chapterSceneRoom), 2,
        'the dial is the app\'s setting rather than only the control\'s');
    assert.equal(await page.evaluate(() => localStorage.getItem('writingway:chapterRoom')), '2',
        'and it is kept for this browser');
    await page.locator(DRAFT).click();
    await page.waitForFunction(() => window.__test.getApp().chapterDraftBusy === false &&
        /^Wrote \d+ scenes? in /.test(window.__test.getApp().chapterDraftStatus));
    assert.deepEqual((await calls(page)).slice(roomyBefore).map(call => call.maxTokens), [4000, 4000],
        'every scene of the draft is given twice the room the outline\'s share comes to');
    assert.equal((await prompts(page)).slice(roomyBefore).every(user => user.includes(
        'Length: about 1,000 words, this scene\'s share of the 2,000 the chapter is planned for.')), true,
        'while the length every scene is asked for is still the outline\'s share: the dial moves the ' +
        'room, so a draft given more of it writes the chapter its outline asked for rather than a ' +
        'longer one');
    assert.equal(await statusText(page), 'Wrote 2 scenes in "Roomy chapter": 1 stopped short of the ' +
        'end (Roomy two, which was cut off before its end). Generate Chapter again to write them.',
        'and a stream cut off by a clock is not blamed on the room the writer set');
    assert.deepEqual((await scenesOf(page, project.id, roomy))
        .map(scene => [scene.stoppedShort, scene.stoppedWhy]),
    [[false, ''], [true, 'stream']], 'the reason it stopped is kept with the mark');
    assert.equal(await stripShortText(page), 'stopped short',
        'and a cut-off answer is not said to have run out of room');
    await page.evaluate(() => {
        const app = window.__test.getApp();
        window.__cut = null;
        window.__cutWhy = 'room';
        app.setChapterSceneRoom(1);
    });

    // When there is no more room to give — the app's own ceiling on a single answer
    // is what the scene ran out of — the writer is told that rather than being sent
    // to a dial that has nothing left to hand the scene.
    const top = await page.evaluate(async () => {
        const app = window.__test.getApp();
        const made = await window.__test.seedChapter(app.currentProject.id, 'Top chapter');
        await window.__test.seedScene(app.currentProject.id, made.id, 'Top one');
        await window.__test.seedScene(app.currentProject.id, made.id, 'Top two');
        await db.chapters.update(made.id, {
            fields: { 'Length and POV': '~4,000 words, close third, past tense' },
            modified: new Date(), updatedAt: Date.now()
        });
        await app.loadChapters();
        await app.openChapterSummary(made.id);
        window.__cut = 'Top one';
        window.__cutWhy = 'room';
        return made.id;
    });
    await page.waitForSelector('.summary-panel.open .sheet-fields');
    const topBefore = (await calls(page)).length;
    await page.locator(DRAFT).click();
    await page.waitForFunction(() => window.__test.getApp().chapterDraftBusy === false &&
        /^Wrote \d+ scenes? in /.test(window.__test.getApp().chapterDraftStatus));
    assert.deepEqual((await calls(page)).slice(topBefore).map(call => call.maxTokens), [4000, 8000, 4000],
        'a room with no more to give is written again at the ceiling, and not for a third try');
    assert.equal(await statusText(page), 'Wrote 2 scenes in "Top chapter": 1 scene written again ' +
        'with more room, and 1 stopped short of the end (Top one, which ran out of the room it ' +
        'was given). A scene cannot be given more room than that: give the chapter a longer ' +
        'length, or finish the scene by hand.',
        'and a scene the app has given everything to is not sent back to the dial for more');
    assert.deepEqual((await scenesOf(page, project.id, top)).map(scene => [scene.stoppedShort, scene.stoppedWhy]),
        [[true, 'room'], [false, '']]);
    await page.evaluate(() => { window.__cut = null; });

    // A step that thinks shares one budget between its thinking and its answer, so a
    // model can spend the whole room it was given reasoning and come back with
    // nothing written at all. That is the room the app gave the scene rather than
    // anything the writer did, and the room is the app's to give, so the scene is
    // written again in the next of them — the same ladder a scene that stopped short
    // of its end walks — rather than the chapter being lost to it. The writer is told
    // the app gave it more, and hears nothing about the provider's Max Length, which
    // is a dial this draft never asked with.
    const thought = await page.evaluate(async () => {
        const app = window.__test.getApp();
        const made = await window.__test.seedChapter(app.currentProject.id, 'Thought chapter');
        await window.__test.seedScene(app.currentProject.id, made.id, 'Thought one');
        await window.__test.seedScene(app.currentProject.id, made.id, 'Thought two');
        await app.loadChapters();
        await app.openChapterSummary(made.id);
        window.__nothing = 'Thought one';
        window.__nothingOnce = true;
        return made.id;
    });
    await page.waitForSelector('.summary-panel.open .sheet-fields');
    const thoughtBefore = (await calls(page)).length;
    await page.locator(DRAFT).click();
    await page.waitForFunction(() => window.__test.getApp().chapterDraftBusy === false &&
        /^Wrote \d+ scenes? in /.test(window.__test.getApp().chapterDraftStatus));
    assert.deepEqual((await calls(page)).slice(thoughtBefore).map(call => call.maxTokens), [1000, 2000, 1000],
        'the scene the model thought the room away on is written again with twice the room, and only it');
    assert.equal(await statusText(page), 'Wrote 2 scenes in "Thought chapter": 1 scene written again ' +
        'with more room.', 'and the writer is told the app gave it more rather than that the draft failed');
    assert.deepEqual((await scenesOf(page, project.id, thought)).map(scene => [scene.text, scene.stoppedShort]),
        [['Prose for Thought one.', false], ['Prose for Thought two.', false]],
        'the scene written again holds the answer that came, and carries no mark');

    // A model that spends every room the app has for a scene thinking in it writes
    // nothing for that scene at all. There is nothing left to hand it, so the draft
    // stops there rather than spending the rest of the chapter on the same answer, and
    // the writer is told which scene it is and the two things that would give it more
    // room: the dial beside the Draft button, and the length the chapter's own reminder
    // asks for. What the draft wrote before it is kept.
    const spent = await page.evaluate(async () => {
        const app = window.__test.getApp();
        const made = await window.__test.seedChapter(app.currentProject.id, 'Spent chapter');
        await window.__test.seedScene(app.currentProject.id, made.id, 'Spent one');
        await window.__test.seedScene(app.currentProject.id, made.id, 'Spent two');
        await app.loadChapters();
        await app.openChapterSummary(made.id);
        window.__nothing = 'Spent one';
        window.__nothingOnce = false;
        return made.id;
    });
    await page.waitForSelector('.summary-panel.open .sheet-fields');
    const spentBefore = (await calls(page)).length;
    await page.locator(DRAFT).click();
    await page.waitForFunction(() => window.__test.getApp().chapterDraftBusy === false &&
        /^The model ran out of the room/.test(window.__test.getApp().chapterDraftStatus));
    assert.deepEqual((await calls(page)).slice(spentBefore).map(call => call.maxTokens), [1000, 2000, 4000],
        'every room the app has for a scene is tried, and no more');
    assert.equal(await statusText(page),
        'The model ran out of the room it was given before it wrote anything for "Spent one": the app ' +
        'gave it every room it has for a scene, the last of them 2,000 words\' worth. Give each scene ' +
        'more room under the Draft button, or give the chapter a longer length.',
        'and the writer is told which scene it could not write, and what would give it more room');
    assert.deepEqual((await scenesOf(page, project.id, spent)).map(scene => [scene.title, scene.text]),
        [['Spent one', ''], ['Spent two', '']],
        'the scene the model could not write is left empty, and the one after it was never asked for');
    assert.equal(await page.locator(DRAFT).isDisabled(), false, 'and the button can run again');
    await page.evaluate(() => { window.__nothing = null; });

    console.log('Chapter draft: the plan, the length every scene is asked for, the prompts, the ' +
        'scene-by-scene write, the facts each scene settles and the writer corrects, the chapter ' +
        'filling as it goes, the room a scene that runs out of its own is written again in, the scene ' +
        'a stream cut short, and the scene a model thought the whole room away passed.');
});
