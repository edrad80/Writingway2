// The chapter's own outline: the beats it carries, the Create scenes button that
// makes them into scenes, and the scene rows above the editor that can be edited
// and saved.
const assert = require('node:assert/strict');
const { run, openProject } = require('./browser-fixture');

const BEATS = ['Open on the bell ringing', 'She counts the accounts twice', 'The tide turns at midnight'];
const NOTICE = '.outline-notice span';
const STRIP = '.chapter-scene-strip';
const BUTTON = '.summary-panel .sheet-field-actions .btn';

// Answer the next confirmation ourselves, so the test can read it.
const answerConfirm = (page, choice = true) => page.evaluate(choice => {
    window.__confirmMessage = '';
    window.confirm = message => { window.__confirmMessage = message; return choice; };
}, choice);

const confirmMessage = page => page.evaluate(() => window.__confirmMessage);

const noticeText = async page => (await page.locator(NOTICE).textContent()).trim();

async function waitForNotice(page, wanted) {
    try {
        await page.waitForFunction(({ sel, text }) => (document.querySelector(sel)?.textContent || '').includes(text),
            { sel: NOTICE, text: wanted });
    } catch (e) {
        throw new Error(`the outline line never said ${JSON.stringify(wanted)}; it says ` +
            JSON.stringify(await noticeText(page).catch(() => '<none>')));
    }
    return noticeText(page);
}

// The chapter's scenes, as the database holds them, in order.
const scenesOf = (page, projectId, chapterId) => page.evaluate(async ({ projectId, chapterId }) => {
    const scenes = await db.scenes.where('projectId').equals(projectId).toArray();
    return scenes.filter(scene => scene.chapterId === chapterId)
        .sort((one, other) => (one.order || 0) - (other.order || 0))
        .map(scene => ({
            title: scene.title, beat: scene.summary || '', order: scene.order,
            pov: scene.pov, tense: scene.tense
        }));
}, { projectId, chapterId });

const chapterFields = (page, chapterId) =>
    page.evaluate(async id => (await db.chapters.get(id)).fields || {}, chapterId);

// The scene rows above the editor, as the writer sees them.
const stripRows = page => page.evaluate(() => [...document.querySelectorAll('.chapter-scene-strip-row')].map(row => ({
    title: row.querySelector('.chapter-scene-strip-name').value,
    beat: row.querySelector('.chapter-scene-strip-beat').value,
    words: row.querySelector('.chapter-scene-strip-words').textContent.trim(),
    active: row.classList.contains('active')
})));

const beatsField = page => page.locator('.summary-panel .sheet-field-row', { hasText: 'Beats' }).locator('textarea');

async function openChapter(page, chapterId) {
    await page.evaluate(async id => window.__test.getApp().openChapterSummary(id), chapterId);
    await page.waitForSelector('.summary-panel.open .sheet-fields');
}

run(async page => {
    const { project, chapter, first } = await openProject(page);
    await page.evaluate(async id => window.__test.getApp().loadScene(id), first.id);
    await page.waitForFunction(id => window.__test.getApp().currentScene?.id === id, first.id);

    // The chapter's scenes are shown above the prose, and they are editable.
    await page.waitForSelector(STRIP);
    assert.deepEqual(await stripRows(page), [
        { title: 'First scene', beat: '', words: '0 words', active: true },
        { title: 'Second scene', beat: '', words: '0 words', active: false }
    ], 'the chapter lists its scenes above the editor, with the beats they play');

    // The chapter's outline is in the summary panel, seeded from its scenes.
    await openChapter(page, chapter.id);
    assert.deepEqual(await page.locator('.summary-panel .sheet-field-name').allTextContents(), ['Beats', 'Scenes']);
    assert.equal(await beatsField(page).inputValue(), 'First scene\nSecond scene',
        'a chapter that only has scenes gets its beats from them');
    assert.equal(await page.locator(BUTTON).textContent(), 'Update 2 scenes');
    assert.equal(await page.locator(BUTTON).isDisabled(), false);

    // The beats become the chapter's scenes, one each.
    await answerConfirm(page);
    await beatsField(page).fill(BEATS.join('\n'));
    assert.equal(await page.locator(BUTTON).textContent(), 'Create 3 scenes',
        'the button says what it is about to make');
    await page.locator(BUTTON).click();
    assert.equal(await waitForNotice(page, 'Created 3 scenes'), 'Created 3 scenes for "First chapter" (3 new)');
    assert.equal(await confirmMessage(page), 'Create the scenes for "First chapter"? (3 new)');

    const written = await scenesOf(page, project.id, chapter.id);
    assert.deepEqual(written.map(scene => [scene.title, scene.beat]), [
        // The chapter's own scenes play no beat of the new outline, so they stay as they are.
        ['First scene', ''],
        ['Second scene', ''],
        ['Open on the bell ringing', 'Open on the bell ringing'],
        ['She counts the accounts twice', 'She counts the accounts twice'],
        ['The tide turns at midnight', 'The tide turns at midnight']
    ], 'one scene per beat, after the scenes the chapter already had');
    assert.deepEqual(written.map(scene => scene.order), [0, 1, 2, 3, 4]);
    assert.deepEqual([written[2].pov, written[2].tense], ['3rd person limited', 'past'],
        'a chapter with no POV reminder uses the app defaults');

    // The chapter keeps the outline it was built from.
    const fields = await chapterFields(page, chapter.id);
    assert.equal(fields.Beats, BEATS.join('\n'), 'the beats it was given');
    assert.equal(fields.Scenes, written.map(scene => scene.title).join('\n'), 'and the scenes it holds');
    assert.equal(await page.locator(BUTTON).textContent(), 'Update 3 scenes',
        'a second press would update them rather than add them again');

    // The new scenes are in the strip, and the prose of the open scene is untouched.
    await page.waitForFunction(count => document.querySelectorAll('.chapter-scene-strip-row').length === count, 5);
    assert.deepEqual((await stripRows(page)).map(row => row.title),
        ['First scene', 'Second scene', ...BEATS]);
    assert.equal(await page.locator('.editor-textarea').inputValue(), 'Manuscript.');

    // A title and a beat edited in the strip are saved onto the scene.
    const third = page.locator('.chapter-scene-strip-row').nth(2);
    await third.locator('.chapter-scene-strip-name').fill('The bell rings twice');
    await third.locator('.chapter-scene-strip-name').blur();
    await page.waitForFunction(() => window.__test.getApp().sceneStripStatus === 'Saved');
    const fourth = page.locator('.chapter-scene-strip-row').nth(3);
    await fourth.locator('.chapter-scene-strip-beat').fill('She counts them twice, then a third time.');
    await fourth.locator('.chapter-scene-strip-beat').blur();
    await page.waitForFunction(() => window.__test.getApp().sceneStripStatus === 'Saved');
    const edited = await scenesOf(page, project.id, chapter.id);
    assert.equal(edited[2].title, 'The bell rings twice', 'the new title is saved');
    assert.equal(edited[3].beat, 'She counts them twice, then a third time.', 'and the new beat');
    assert.equal(await page.locator('.chapter-scene-strip-status').textContent(), 'Saved');
    assert.equal((await chapterFields(page, chapter.id)).Beats,
        [BEATS[0], 'She counts them twice, then a third time.', BEATS[2]].join('\n'),
        'the beat line in the chapter outline follows the scene');

    // Changing the beats again makes the new ones and updates the rest.
    await openChapter(page, chapter.id);
    await answerConfirm(page);
    await beatsField(page).fill([BEATS[0], BEATS[1], 'The tide turns at midnight, and the bell rings',
        'She walks home in the dark'].join('\n'));
    assert.equal(await page.locator(BUTTON).textContent(), 'Create 2 scenes, update 2');
    await page.locator(BUTTON).click();
    assert.equal(await waitForNotice(page, 'Made 4 scenes'),
        'Made 4 scenes for "First chapter" (2 new, 2 updated)');
    const after = await scenesOf(page, project.id, chapter.id);
    assert.deepEqual(after.map(scene => [scene.title, scene.beat]), [
        ['First scene', ''],
        ['Second scene', ''],
        // Renamed by hand, so it is found by the beat it plays and keeps its name.
        ['The bell rings twice', BEATS[0]],
        // Its beat was edited by hand, and the outline's own wording wins.
        ['She counts the accounts twice', BEATS[1]],
        ['The tide turns at midnight', 'The tide turns at midnight'],
        ['The tide turns at midnight, and the bell rings', 'The tide turns at midnight, and the bell rings'],
        ['She walks home in the dark', 'She walks home in the dark']
    ], 'the beats land on the scenes that carry them, and new beats are added after them');

    // Declining the confirmation leaves the chapter alone.
    await answerConfirm(page, false);
    await beatsField(page).fill('Only this beat');
    await page.locator(BUTTON).click();
    assert.equal(await waitForNotice(page, 'Nothing was added'), 'Nothing was added');
    assert.equal((await scenesOf(page, project.id, chapter.id)).length, 7);

    // A chapter with no beats says what the button is waiting for.
    await page.evaluate(() => { delete window.confirm; }); // the fixture accepts dialogs again
    const empty = await page.evaluate(async () => {
        const created = await window.__test.seedChapter(window.__test.getApp().currentProject.id, 'Empty chapter');
        return created.id;
    });
    await page.evaluate(async id => { await window.__test.getApp().loadChapters(); await window.__test.getApp().openChapterSummary(id); },
        empty);
    await page.waitForSelector('.summary-panel.open .sheet-fields');
    assert.equal(await beatsField(page).inputValue(), '', 'a new chapter starts with no beats');
    assert.equal(await page.locator(BUTTON).isDisabled(), true);
    assert.equal(await page.locator(BUTTON).getAttribute('title'), "Add the chapter's beats to its outline first");
    assert.equal(await page.locator('.summary-panel .sheet-field-actions .sheet-field-hint').textContent(),
        "Add the chapter's beats to its outline first");

    // Two chapters of its own, so the last cases disturb nothing above.
    const seeded = await page.evaluate(async () => {
        const app = window.__test.getApp();
        const one = await window.__test.seedChapter(app.currentProject.id, 'Beats chapter');
        const two = await window.__test.seedChapter(app.currentProject.id, 'Outline chapter');
        await app.loadChapters();
        return { one: one.id, two: two.id };
    });
    const beatsChapterId = seeded.one;
    const outlineChapterId = seeded.two;

    // A run is done once the button is free and the rows it wrote are there to be
    // read: a read can arrive before the write just made in the same breath.
    async function settle() {
        await page.waitForFunction(() => window.__test.getApp().chapterScenesBusy === false);
        await page.waitForTimeout(400);
    }

    // A beat added to a chapter whose Scenes list is as long as its outline: the
    // beats name the scenes, so the added beat is a scene of its own rather than a
    // rewrite of one the chapter already holds.
    await answerConfirm(page);
    await openChapter(page, beatsChapterId);
    await beatsField(page).fill('Beat one\nBeat two');
    await page.locator(BUTTON).click();
    await settle();
    assert.equal(await noticeText(page), 'Created 2 scenes for "Beats chapter" (2 new)');
    assert.equal((await chapterFields(page, beatsChapterId)).Scenes, 'Beat one\nBeat two',
        'the Scenes field lists the two scenes the chapter holds');

    // The second beat is rewritten where the writer works, in the row above the editor.
    const secondBeat = await page.evaluate(async id => {
        const scenes = await db.scenes.where('projectId').equals(window.__test.getApp().currentProject.id).toArray();
        const held = scenes.filter(scene => scene.chapterId === id).sort((one, other) => (one.order || 0) - (other.order || 0));
        await window.__test.getApp().loadScene(held[1].id);
        return held[1].id;
    }, beatsChapterId);
    await page.waitForFunction(id => window.__test.getApp().currentScene?.id === id, secondBeat);
    const beatCell = page.locator('.chapter-scene-strip-row').nth(1);
    await beatCell.locator('.chapter-scene-strip-beat').fill('Beat two, edited');
    await beatCell.locator('.chapter-scene-strip-beat').blur();
    await page.waitForFunction(() => window.__test.getApp().sceneStripStatus === 'Saved');

    await openChapter(page, beatsChapterId);
    await answerConfirm(page);
    await beatsField(page).fill('Beat two, edited\nBeat two');
    assert.equal(await page.locator(BUTTON).textContent(), 'Create 1 scene, update 1',
        'the beat it already holds updates its scene, and the other is new');
    await page.locator(BUTTON).click();
    await settle();
    assert.equal(await noticeText(page), 'Made 2 scenes for "Beats chapter" (1 new, 1 updated)');
    assert.deepEqual((await scenesOf(page, project.id, beatsChapterId)).map(scene => [scene.title, scene.beat]), [
        ['Beat one', 'Beat one'],
        ['Beat two', 'Beat two, edited'],
        ['Beat two', 'Beat two']
    ], 'the rewritten beat keeps its scene, and two beats never land on one scene');

    // The Scenes field is the chapter's record of the scenes it holds, not a name
    // for each beat: an outline rewritten from scratch makes scenes of its own.
    await answerConfirm(page);
    await openChapter(page, outlineChapterId);
    await beatsField(page).fill('First beat\nSecond beat');
    await page.locator(BUTTON).click();
    await settle();
    assert.equal(await noticeText(page), 'Created 2 scenes for "Outline chapter" (2 new)');
    await answerConfirm(page);
    await beatsField(page).fill('A fresh beat\nAnother fresh beat');
    assert.equal(await page.locator(BUTTON).textContent(), 'Create 2 scenes');
    await page.locator(BUTTON).click();
    await settle();
    assert.equal(await noticeText(page), 'Created 2 scenes for "Outline chapter" (2 new)');
    assert.deepEqual((await scenesOf(page, project.id, outlineChapterId)).map(scene => [scene.title, scene.beat]), [
        ['First beat', 'First beat'],
        ['Second beat', 'Second beat'],
        ['A fresh beat', 'A fresh beat'],
        ['Another fresh beat', 'Another fresh beat']
    ], 'the beats it held keep their summaries, and the rewrite lands as scenes of its own');

    // The scenes the outline made are read back and corrected in the panel itself,
    // before any prose is written: an edited title and beat are saved onto the
    // scene, and the beat they replaced follows in the chapter's own outline.
    const corrected = await page.evaluate(async () => {
        const app = window.__test.getApp();
        const made = await window.__test.seedChapter(app.currentProject.id, 'Corrected chapter');
        await app.loadChapters();
        await app.openChapterSummary(made.id);
        return made.id;
    });
    await page.waitForSelector('.summary-panel .chapter-scenes-button');
    await answerConfirm(page);
    await beatsField(page).fill('The bell rings\nShe counts the accounts');
    await page.locator('.summary-panel .chapter-scenes-button').click();
    await settle();
    await page.waitForFunction(() => document.querySelectorAll('.chapter-scene-row').length === 2);

    const panelRows = () => page.evaluate(() => [...document.querySelectorAll('.chapter-scene-row')].map(row => ({
        title: row.querySelector('.chapter-scene-title').value,
        beat: row.querySelector('.chapter-scene-beat').value
    })));
    assert.deepEqual(await panelRows(), [
        { title: 'The bell rings', beat: 'The bell rings' },
        { title: 'She counts the accounts', beat: 'She counts the accounts' }
    ], 'the scenes the outline made are listed in the panel, each with its title and its beat');

    const firstRow = page.locator('.chapter-scene-row').first();
    await firstRow.locator('.chapter-scene-title').fill('The bell rings twice');
    await firstRow.locator('.chapter-scene-beat').fill('She opens the door and the bell rings twice.');
    await firstRow.locator('.chapter-scene-beat').blur();
    // Leaving the title to reach the beat saves the title on its own, so wait for
    // the save that carries both corrections, as the database holds it.
    await page.waitForFunction(async chapterId => {
        const app = window.__test.getApp();
        const scenes = await db.scenes.where('projectId').equals(app.currentProject.id).toArray();
        const row = scenes.find(scene => scene.chapterId === chapterId && scene.title === 'The bell rings twice');
        return !!row && row.summary === 'She opens the door and the bell rings twice.';
    }, corrected);
    assert.deepEqual((await scenesOf(page, project.id, corrected)).map(scene => [scene.title, scene.beat]), [
        ['The bell rings twice', 'She opens the door and the bell rings twice.'],
        ['She counts the accounts', 'She counts the accounts']
    ], 'both corrections are saved onto the scene');
    assert.deepEqual((await panelRows()).map(row => row.title),
        ['The bell rings twice', 'She counts the accounts'],
        'and the panel shows them');
    assert.equal((await chapterFields(page, corrected)).Beats,
        ['She opens the door and the bell rings twice.', 'She counts the accounts'].join('\n'),
        'the beat the outline gave follows the correction, so a later press keeps it');

    // The same chapter is worked above the prose: its scenes are listed there, a
    // beat added to its own outline becomes a scene from that row of controls, any
    // row can drop its scene, and the chapter draft waits under the rows. The
    // panel is closed to reach it, as the writer would work.
    await page.evaluate(() => { window.__test.getApp().showSummaryPanel = false; });
    await page.waitForTimeout(400);
    const sceneIds = await page.evaluate(async ({ projectId, chapterId }) => {
        const scenes = await db.scenes.where('projectId').equals(projectId).toArray();
        return scenes.filter(scene => scene.chapterId === chapterId)
            .sort((one, other) => (one.order || 0) - (other.order || 0)).map(scene => scene.id);
    }, { projectId: project.id, chapterId: corrected });
    await page.evaluate(id => window.__test.getApp().loadScene(id), sceneIds[0]);
    await page.waitForFunction(id => window.__test.getApp().currentScene?.id === id, sceneIds[0]);

    const bar = page.locator(STRIP);
    assert.equal((await bar.locator('.chapter-scene-strip-title').textContent()).trim(), 'Corrected chapter',
        'the chapter named above the editor is the one the open scene belongs to');
    assert.equal((await bar.locator('.chapter-scene-strip-count').textContent()).trim(), '2 scenes');
    assert.equal(await bar.locator('.chapter-scenes-make').textContent(), 'Update 2 scenes',
        'and the outline it holds is what Create scenes would use from here');
    assert.match(await bar.locator('.chapter-draft-make').getAttribute('title'), /story bible/,
        'the chapter draft says the story bible rides with every scene it writes');
    assert.equal(await page.locator('.summary-panel .chapter-scene-remove').count(),
        await page.locator('.summary-panel .chapter-scene-row').count(),
        'and every scene row in the chapter panel carries the same Delete control');

    // A beat added to the chapter's own outline is a scene, made from here.
    await page.evaluate(async id => {
        const chapter = await db.chapters.get(id);
        const beats = ((chapter.fields || {}).Beats || '') + '\nThe harbour at dawn';
        await db.chapters.update(id, { fields: { ...(chapter.fields || {}), Beats: beats } });
        await window.__test.getApp().loadChapters();
    }, corrected);
    assert.equal(await bar.locator('.chapter-scenes-make').textContent(), 'Create 1 scene, update 2',
        'the button names the scene the new beat makes and the two it reaches again');
    await bar.locator('.chapter-scenes-make').click();
    await page.waitForFunction(count => document.querySelectorAll('.chapter-scene-strip-row').length === count, 3);
    assert.deepEqual((await scenesOf(page, project.id, corrected)).map(scene => scene.title),
        ['The bell rings twice', 'She counts the accounts', 'The harbour at dawn'],
        'the beat the chapter outline was given became a scene above the prose');

    // A row drops its scene, and its prose, after asking about it by name.
    await page.evaluate(() => {
        window.__confirmMessage = '';
        window.confirm = message => { window.__confirmMessage = message; return true; };
    });
    await bar.locator('.chapter-scene-strip-row').last().locator('.chapter-scene-strip-remove').click();
    await page.waitForFunction(count => document.querySelectorAll('.chapter-scene-strip-row').length === count, 2);
    assert.match(await confirmMessage(page), /Delete "The harbour at dawn"/,
        'the row asks about the scene by name before dropping it');
    assert.deepEqual((await scenesOf(page, project.id, corrected)).map(scene => scene.title),
        ['The bell rings twice', 'She counts the accounts'],
        'and the scene is gone from the chapter');

    console.log('Chapter scenes: the outline on the chapter, Create scenes above the prose, ' +
        'the editable rows and a row that drops its scene passed.');
});
