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

const BEATS = ['Open on the bell ringing', 'She counts the accounts twice', 'The tide turns at midnight'];

const statusText = async page => (await page.locator(STATUS).textContent()).trim();

// Replace the AI with prose named after the beat it was given, and keep every
// prompt and call the draft makes. A call made while window.__hang is set waits
// for the abort instead of answering, so a draft can be cancelled mid-scene. A
// call made while window.__gate is set waits for window.__release, so what the
// chapter box holds between two scenes can be read.
const stubDraft = page => page.evaluate(() => {
    window.__prompts = [];
    window.__calls = [];
    window.__hang = false;
    window.__gate = false;
    window.__release = null;
    window.Generation.streamGeneration = async (prompt, emit, app, options = {}) => {
        const user = prompt.messages.find(message => message.role === 'user').content;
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
        const answer = `Prose for ${beat}.`;
        for (const piece of answer.match(/[\s\S]{1,16}/g) || []) {
            options.signal?.throwIfAborted();
            emit(piece);
        }
        return { text: answer };
    };
});

const prompts = page => page.evaluate(() => window.__prompts.map(user => user));
const calls = page => page.evaluate(() => window.__calls.map(call => call));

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
            words: (content && content.wordCount) || 0, text: (content && content.text) || ''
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

    // What the app asked for: one prompt per scene written, in order, each a
    // scene's worth, each carrying the chapter written so far.
    const asked = await prompts(page);
    assert.equal(asked.length, 4, 'one prompt per scene written');
    for (const user of asked) {
        assert.ok(user.includes('\n\nWrite about 500 words:'), 'a scene\'s worth of prose was asked for');
        assert.ok(user.includes('THE CHAPTER SO FAR:'), 'with the chapter written so far');
        assert.ok(user.includes('CAST:\n- Mira Vance — A harbour pilot who cannot swim.'),
            'and the bible: the cast on file rides with every scene the draft writes');
        assert.ok(user.includes('THE CHAPTER BEING WRITTEN ("First chapter")'),
            'along with the chapter\'s own plan');
        assert.ok(user.includes('Beats: Open on the bell ringing; She counts the accounts twice; ' +
            'The tide turns at midnight'), 'which the outline gave it');
        assert.ok(user.includes('HOW TO WRITE THIS PASSAGE:'), 'and the rules for writing the passage');
        assert.match(user, /This is scene \d+ of 5 in "First chapter"\. The chapter is not finished after this scene/,
            'each scene is told where it sits in the chapter, and that the chapter goes on');
        assert.ok(user.includes('The scene has no prose in it yet: open it.'),
            'a scene with nothing in it is opened rather than continued');
    }
    assert.ok(asked[0].includes('This is scene 2 of 5 in "First chapter".'),
        'the first scene written is the second of the chapter\'s five');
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
    for (const user of sizedAsked) {
        assert.ok(user.includes('\n\nWrite about 600 words:'), 'each scene gets half the chapter\'s length');
    }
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

    console.log('Chapter draft: the plan, the prompts, the scene-by-scene write and the ' +
        'chapter filling as it goes passed.');
});
