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
    assert.equal(await page.locator(BUTTON).getAttribute('title'), 'Add a beat to the chapter outline first');
    assert.equal(await page.locator('.summary-panel .sheet-field-actions .sheet-field-hint').textContent(),
        'Add a beat to the chapter outline first');

    console.log('Chapter scenes: the outline on the chapter, Create scenes, and the editable rows passed.');
});
