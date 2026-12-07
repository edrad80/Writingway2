// A chapter linked to a row of the project's outline: the Chapter Options dialog
// picks the row, the row gives the chapter its plan, and a later outline import
// follows the link rather than the chapter's title.
const assert = require('node:assert/strict');
const { writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { run, openProject } = require('./browser-fixture');

const FILE_INPUT = '#outlineCsvInput';
const CHOICE = '#chapterOutlineChoice';
const MODAL = `.modal-overlay:has(${CHOICE})`;
const LINK_GO = '.chapter-outline-link-go';
const HINT = '.chapter-outline-link .chapter-outline-hint:not(.chapter-outline-done)';
const DONE = '.chapter-outline-done';
const NOTICE = '.outline-notice span';

const BEATS = ['Open on the bet, already live', 'She traces the accounts', 'The lights drop for four seconds'];
const REMINDER = '~3,500 words, close third, past tense, only scenes Clara is in.';
const ROW_NAME = 'Chapter 1: Twelve Accounts';
const ROW_ID = 'orow-chapter-1-twelve-accounts';
const SUMMARY = `Beats: ${BEATS.join('; ')}\n\nLength and POV reminder: ${REMINDER}`;

const cell = value => '"' + String(value).replace(/"/g, '""') + '"';
const sheet = rows => ['Name,Summary', ...rows.map(row => row.map(cell).join(','))].join('\r\n') + '\r\n';

const outlineFile = (name, rows) => {
    const path = join(tmpdir(), name);
    writeFileSync(path, sheet(rows), 'utf8');
    return path;
};

// The import and the delete both ask before they write; answer them here rather
// than through a dialog.
const answerYes = page => page.evaluate(() => { window.confirm = () => true; });
const importOutline = (page, file) => page.locator(FILE_INPUT).setInputFiles(file);

// An import says what it did when it is done, which is the signal that its writes
// have landed: the chapter's scenes arrive over the wire, scene by scene.
async function waitForImport(page, said) {
    const notice = page.locator(NOTICE);
    try {
        await page.waitForFunction(({ sel, text }) => (document.querySelector(sel)?.textContent || '').includes(text),
            { sel: NOTICE, text: said });
    } catch (error) {
        const read = await notice.textContent().catch(() => '<none>');
        throw new Error(`the import never said ${JSON.stringify(said)}; the line reads ${JSON.stringify(read)}`,
            { cause: error });
    }
    return (await notice.textContent()).trim();
}

const projectOutline = page => page.evaluate(() => window.__test.getApp().currentProject.outline || []);
const chapterOf = (page, id) => page.evaluate(async wanted => await db.chapters.get(wanted), id);
const chapterIdByTitle = (page, title) => page.evaluate(async wanted => {
    const chapters = await db.chapters.where('projectId')
        .equals(window.__test.getApp().currentProject.id).toArray();
    return (chapters.find(chapter => chapter.title === wanted) || {}).id;
}, title);
const chapterTitles = (page, projectId) => page.evaluate(async id =>
    (await db.chapters.where('projectId').equals(id).toArray()).map(chapter => chapter.title), projectId);
const sceneTitles = (page, chapterId) => page.evaluate(async wanted => {
    const scenes = await db.scenes.where('chapterId').equals(wanted).toArray();
    return scenes.sort((a, b) => (a.order || 0) - (b.order || 0)).map(scene => scene.title);
}, chapterId);

// The Options dialog of the chapter named, as the writer opens it from the sidebar.
async function openChapterOptions(page, title) {
    // The dialog stays open after a link so its result can be read; close it before
    // the next chapter's.
    const open = page.locator(MODAL);
    if (await open.count()) {
        await open.locator('button:has-text("Cancel")').click();
        await open.waitFor({ state: 'hidden' });
    }
    // The scene rows sit inside the chapter's item, so the chapter's own Options
    // button is the one in its header.
    const item = page.locator('.chapter-item')
        .filter({ has: page.locator(`.chapter-open:text-is("${title}")`) });
    await item.locator('.chapter-header .menu-button').click();
    await page.waitForSelector(CHOICE);
}

const hintText = async page => (await page.locator(HINT).textContent()).trim();
const doneText = async page => (await page.locator(DONE).textContent()).trim();

// Link the chapter the dialog is open on to a row, and read what it said. The
// dialog answers after the write, so its line is the signal that it is done.
async function link(page, rowValue, wanted) {
    await page.locator(CHOICE).selectOption(rowValue);
    await page.locator(LINK_GO).click();
    try {
        await page.waitForFunction(({ sel, text }) => (document.querySelector(sel)?.textContent || '').includes(text),
            { sel: DONE, text: wanted });
    } catch (error) {
        throw new Error(`the link never said ${JSON.stringify(wanted)}; it says ` +
            `${JSON.stringify(await doneText(page))}`, { cause: error });
    }
    assert.equal(await doneText(page), wanted, 'the dialog says what the link did');
}

run(async page => {
    const { project, chapter } = await openProject(page);

    // An outline import leaves its rows on the project, so a chapter has something
    // to be linked to.
    await answerYes(page);
    await importOutline(page, outlineFile('linked-outline.csv', [[ROW_NAME, SUMMARY]]));
    assert.equal(await waitForImport(page, 'Imported 1 chapter'),
        'Imported 1 chapter (1 new, 0 updated) and 3 new scenes');

    const rows = await projectOutline(page);
    assert.equal(rows.length, 1, 'the outline the import was made of is kept on the project');
    assert.deepEqual(rows.map(row => [row.id, row.name]), [[ROW_ID, ROW_NAME]],
        'a row is named and given the id its name makes');
    assert.deepEqual(rows[0].beats, BEATS, 'and holds the beats it was written from');
    assert.match(rows[0].fields['Length and POV'], /close third/, 'and the sheet\'s own columns');
    assert.deepEqual(await page.evaluate(async id => (await db.projects.get(id)).outline.map(row => row.id), project.id),
        [ROW_ID], 'and the rows are saved, so they outlive the session');

    // The chapter the import made is not what this test is about: take it and its
    // scenes away, leaving the row the import left on the project.
    await page.evaluate(async ({ projectId, title }) => {
        const chapters = await db.chapters.where('projectId').equals(projectId).toArray();
        const made = chapters.find(item => item.title === title);
        const scenes = (await db.scenes.where('projectId').equals(projectId).toArray())
            .filter(scene => scene.chapterId === made.id).map(scene => scene.id);
        await db.scenes.bulkDelete(scenes);
        await db.content.bulkDelete(scenes);
        await db.chapters.delete(made.id);
        await window.__test.getApp().loadChapters();
    }, { projectId: project.id, title: ROW_NAME });
    assert.deepEqual((await projectOutline(page)).map(row => row.id), [ROW_ID],
        'the project keeps the outline\'s row though the chapter it made is gone');
    assert.equal((await chapterTitles(page, project.id)).length, 1, 'only the seeded chapter is left');

    // The chapter's Options dialog offers the outline's rows.
    await openChapterOptions(page, 'First chapter');
    assert.deepEqual(await page.locator(`${CHOICE} option`).allTextContents(),
        ['Not linked to the outline', ROW_NAME], 'the rows the project holds are the ones offered');
    assert.equal(await hintText(page),
        'Not linked to a row of the outline: this chapter\'s plan is its own',
        'and the dialog says where the chapter stands');

    // Linking a chapter that has scenes gives it the row's plan without losing them.
    await link(page, ROW_ID, `Linked to "${ROW_NAME}": the chapter's plan is that row of the outline`);
    const linked = await chapterOf(page, chapter.id);
    assert.equal(linked.outlineId, ROW_ID, 'the chapter keeps the row it belongs to');
    assert.equal(linked.outlineName, ROW_NAME);
    assert.match(linked.fields['Length and POV'], /close third/, 'the row gives the chapter its plan');
    assert.deepEqual(await sceneTitles(page, chapter.id), ['First scene', 'Second scene'],
        'and a chapter that has scenes keeps them rather than taking the row\'s beats');
    assert.equal(await hintText(page),
        `Linked to the outline's "${ROW_NAME}", whose 3 beats are its plan`,
        'and the dialog reads back the link');

    // A chapter with no scenes of its own takes the row's beats as its scenes.
    await page.evaluate(() => window.ChapterManager.createChapter(window.__test.getApp(), 'Empty chapter'));
    const empty = await chapterIdByTitle(page, 'Empty chapter');
    await openChapterOptions(page, 'Empty chapter');
    await link(page, ROW_ID, `Linked to "${ROW_NAME}": its 3 beats are now this chapter's scenes`);
    assert.deepEqual(await sceneTitles(page, empty), BEATS,
        'the row\'s beats are the chapter\'s scenes, titled by their lead');

    // Taking the link off leaves the chapter as it is.
    await link(page, '', '"Empty chapter" is not linked to the outline any more');
    assert.equal(await hintText(page),
        'Not linked to a row of the outline: this chapter\'s plan is its own');
    assert.equal((await chapterOf(page, empty)).outlineName, '', 'the link is off the chapter');
    assert.equal((await sceneTitles(page, empty)).length, 3, 'and its scenes stay where they are');

    // The rename a writer makes does not lose the link: the next import of the same
    // outline updates the chapter the row is linked to rather than adding one.
    await page.evaluate(async id => {
        await db.chapters.update(id, { title: 'Clara\'s chapter' });
        await window.__test.getApp().loadChapters();
    }, chapter.id);
    await answerYes(page);
    await importOutline(page, outlineFile('linked-outline-again.csv', [[ROW_NAME, SUMMARY]]));
    assert.equal(await waitForImport(page, '(0 new, 1 updated)'),
        'Imported 1 chapter (0 new, 1 updated) and 3 new scenes');
    assert.deepEqual((await chapterTitles(page, project.id)).sort(),
        ['Clara\'s chapter', 'Empty chapter'].sort(),
        'the linked chapter is the outline\'s chapter, whatever it has been renamed to');
    const renamed = await chapterOf(page, chapter.id);
    assert.equal(renamed.title, 'Clara\'s chapter', 'and the import does not put its old name back');
    assert.equal(renamed.outlineName, ROW_NAME, 'the chapter keeps the link');
    assert.match(renamed.fields['Length and POV'], /close third/, 'and takes the outline\'s plan again');
    assert.deepEqual(await sceneTitles(page, chapter.id), ['First scene', 'Second scene', ...BEATS],
        'the beats the chapter did not have are the scenes the import added');
    assert.equal((await sceneTitles(page, empty)).length, 3, 'the unlinked chapter is left alone');

    console.log('Chapter-to-outline linking, its plan and the import that follows it passed.');
});
