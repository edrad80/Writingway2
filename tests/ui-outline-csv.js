// The chapter outline sheet through the Outline page: the export, the import that
// turns every beat into a scene, the outline's own rows, and the chapter outline
// fields in the summary panel.
const assert = require('node:assert/strict');
const { readFileSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { run, openProject } = require('./browser-fixture');

const MENU = '.action-menu';
const PANEL = '#compendium-panel';
const NOTICE = '.outline-notice span';
const FILE_INPUT = '#outlineCsvInput';

// Chapter 1 of Meridian_Clearing_Outline, as the Sudowrite sheet holds it.
const CHAPTER_ONE = 'Goal and obstacle: Clara wants to know who is betting on a man\'s death and stop ' +
    'the payout if it is real; obstacle: the bet looks legitimate and the system will pay it ' +
    'automatically. (Constraint: Open on the bet in the first line. Weave in her job, her debt and her ' +
    'timing obsession through what she does, never through explanation. The Panic Button is one casual ' +
    'line.)\n' +
    '\n' +
    'Beats: Open on the bet, already live: twelve linked accounts have put a huge sum on energy minister ' +
    'Aris Thorne dying tonight, and Clara is staring at it at 23:43; she traces the accounts, writes ' +
    '23:43 on the back of her hand and ignores a text about Leo\'s treatment deposit; Winston Adeyemi ' +
    'leans in with a crossword clue and she answers in one line; she opens an old rulebook to check how ' +
    'the site settles bets and finds a throwaway line about a \'Panic Button\' built for regulators and ' +
    'never used; at 23:50 the generator test drops the lights for four seconds and she times it without ' +
    'comment; at 00:10 the automatic judge declares Thorne dead, citing a statement stamped 00:09; she ' +
    'checks the news and there is nothing.\n' +
    '\n' +
    'Information released: Clara\'s skill and her debt, the bet, the Panic Button and the four-second ' +
    'power test.\n' +
    '\n' +
    'What Clara believes at the end: Someone arranged for Thorne to be declared dead before anyone ' +
    'knew he was.\n' +
    '\n' +
    'Closing image or hook: The headlines are empty. She writes 00:10 under 23:43 and underlines both.\n' +
    '\n' +
    'Length and POV reminder: ~3,500 words, close third, past tense, only scenes Clara is in.';

const CHAPTER_TWO = 'Goal and obstacle: Leo wants one ordinary evening with Clara before pre-op; ' +
    'obstacle: his own body, and a night orderly who is not what he seems. (Constraint: Make Leo funny ' +
    'and observant first and ill second.)\n' +
    '\n' +
    'Beats: Open on the smell of peppermint in the corridor at 23:15; Leo maps St. Jude in his head as ' +
    'he used to map buildings\n' +
    '\n' +
    'What Leo believes at the end: Pike is not here for the patients; he is here for Clara.\n' +
    '\n' +
    'Length and POV reminder: ~3,500 words, close third, past tense, only scenes Leo is in.';

const BEATS_ONE = CHAPTER_ONE.split('Beats: ')[1].split('\n\n')[0].split('; ');

const cell = value => '"' + String(value).replace(/"/g, '""') + '"';
const sheet = rows => ['Name,Summary', ...rows.map(row => row.map(cell).join(','))].join('\r\n') + '\r\n';

const noticeText = async page => (await page.locator(NOTICE).textContent()).trim();

async function waitForNotice(page, wanted) {
    try {
        await page.waitForFunction(({ sel, text }) => (document.querySelector(sel)?.textContent || '').includes(text),
            { sel: NOTICE, text: wanted });
    } catch (e) {
        throw new Error(`the notice never read ${JSON.stringify(wanted)}; it reads ` +
            `${JSON.stringify(await noticeText(page).catch(() => '<none>'))}`);
    }
    return noticeText(page);
}

const mainMenu = page => page.locator(MENU, { hasText: 'Back to Projects' });

// The Main Menu is a plain toggle; it has no Escape handler, so a menu left open
// has to be closed with its own button before it can be opened again.
async function openMainMenu(page) {
    const menu = mainMenu(page);
    if (await menu.isVisible()) {
        await page.locator('button[title="Main Menu"]').click();
        await menu.waitFor({ state: 'hidden' });
    }
    await page.locator('button[title="Main Menu"]').click();
    await menu.waitFor({ state: 'visible' });
    return menu;
}

// The Outline page is the page that keeps the sheet: it is the only place the
// outline is imported and exported now, so both go through it, and it is closed
// again before the test reads the editor.
async function openOutlinePage(page) {
    await page.evaluate(async () => {
        const app = window.__test.getApp();
        app.showCodexPanel = false;
        await app.openCompendium('outline');
    });
    await page.waitForFunction(() => window.__test.getApp().codexPanelMode === 'outline');
}

async function closeOutlinePage(page) {
    await page.evaluate(() => window.CompendiumManager.closeCompendium(window.__test.getApp()));
    await page.waitForFunction(() => !window.__test.getApp().showCodexPanel);
}

async function exportOutline(page) {
    await openOutlinePage(page);
    const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.locator(`${PANEL} button:text-is("Export Outline")`).click()
    ]);
    const file = { name: download.suggestedFilename(), text: readFileSync(await download.path(), 'utf8') };
    await closeOutlinePage(page);
    return file;
}

const parseRows = (page, text) => page.evaluate(value => window.CsvFormat.parseCsv(value).rows, text);

// Collect the wording of the import confirmation instead of accepting it blindly.
async function importOutline(page, file, accept = true) {
    await openOutlinePage(page);
    await page.evaluate(choice => {
        window.__confirmMessage = '';
        window.confirm = message => { window.__confirmMessage = message; return choice; };
    }, accept);
    await page.locator(FILE_INPUT).setInputFiles(file);
    await closeOutlinePage(page);
}

const confirmMessage = page => page.evaluate(() => window.__confirmMessage);

const outlineFile = (name, rows) => {
    const path = join(tmpdir(), name);
    writeFileSync(path, sheet(rows), 'utf8');
    return path;
};

const writeCsv = (name, text) => {
    const path = join(tmpdir(), name);
    writeFileSync(path, text, 'utf8');
    return path;
};

// The chapters of the project, in order, with their scenes in order.
const chaptersAndScenes = projectId => `(async () => {
    const projectId = ${JSON.stringify(projectId)};
    const chapters = await db.chapters.where('projectId').equals(projectId).toArray();
    const scenes = await db.scenes.where('projectId').equals(projectId).toArray();
    chapters.sort((a, b) => (a.order || 0) - (b.order || 0));
    return chapters.map(chapter => ({
        title: chapter.title,
        order: chapter.order,
        fields: chapter.fields || {},
        scenes: scenes.filter(scene => scene.chapterId === chapter.id)
            .sort((a, b) => (a.order || 0) - (b.order || 0))
            .map(scene => ({ title: scene.title, order: scene.order, summary: scene.summary || '',
                pov: scene.pov, tense: scene.tense, povCharacter: scene.povCharacter }))
    }));
})()`;

const chapterIdByTitle = (page, title) => page.evaluate(async wanted => {
    const chapters = await db.chapters.where('projectId').equals(window.__test.getApp().currentProject.id).toArray();
    return (chapters.find(chapter => chapter.title === wanted) || {}).id;
}, title);

run(async page => {
    const { project, chapter } = await openProject(page);
    const file = outlineFile('meridian-outline.csv', [
        ['Chapter 1: Twelve Accounts', CHAPTER_ONE],
        ['Chapter 2: The Number on the Whiteboard', CHAPTER_TWO]
    ]);

    // The outline sheet lives on the Outline page now, import and export both,
    // and the Main Menu carries none of it.
    const menu = await openMainMenu(page);
    const entries = (await menu.locator('button').allTextContents()).map(text => text.replace(/\s+/g, ' ').trim());
    assert.ok(entries.some(text => text.includes('Outline')), `no outline entry, saw ${entries.join(' | ')}`);
    assert.ok(!entries.some(text => text.includes('(CSV)')),
        `the Main Menu should carry neither outline sheet entry, saw ${entries.join(' | ')}`);
    await page.locator('button[title="Main Menu"]').click();
    await menu.waitFor({ state: 'hidden' });

    await openOutlinePage(page);
    assert.equal(await page.locator(`${PANEL} button:text-is("Export Outline")`).count(), 1,
        'the Outline page exports the sheet');
    assert.equal(await page.locator(`${PANEL} button:text-is("Import Outline")`).count(), 1,
        'and imports it');
    assert.equal(await page.locator(FILE_INPUT).count(), 1, 'with the one input both share');
    await closeOutlinePage(page);

    // Exporting the seeded chapter describes its scenes in both sheet columns.
    const columns = await page.evaluate(() => window.OutlineCsv.COLUMNS);
    const first = await exportOutline(page);
    assert.equal(first.name, 'Test manuscript outline.csv');
    assert.deepEqual(first.text.split('\r\n')[0].split(','), columns, 'the header is the outline sheet');
    const exported = await parseRows(page, first.text);
    assert.equal(exported.length, 1);
    assert.equal(exported[0].Name, 'First chapter');
    assert.equal(exported[0].Scenes, 'First scene\nSecond scene');
    assert.equal(exported[0].Beats, 'First scene\nSecond scene',
        'a scene with no summary exports its title as the beat');
    assert.equal(exported[0].Summary, 'Beats: First scene; Second scene');
    assert.equal(await waitForNotice(page, 'Exported 1 chapter'), 'Exported 1 chapter (2 scenes)');

    // The line can be dismissed by hand.
    await page.locator('.outline-notice-close').click();
    assert.equal(await noticeText(page), '', 'the dismiss button clears the result line');

    // Importing a Sudowrite sheet files every beat as a scene of the chapter.
    await importOutline(page, file);
    assert.equal(await waitForNotice(page, 'Imported 2 chapters'),
        'Imported 2 chapters (2 new, 0 updated) and 9 new scenes');
    assert.equal(await confirmMessage(page),
        'Import 2 chapters from meridian-outline.csv? (2 new chapters, 9 new scenes)');

    const after = await page.evaluate(chaptersAndScenes(project.id));
    assert.deepEqual(after.map(item => item.title),
        ['First chapter', 'Chapter 1: Twelve Accounts', 'Chapter 2: The Number on the Whiteboard'],
        'the imported chapters join the ones the project already had');
    const [one, two] = after.slice(1);
    assert.equal(one.fields['POV Character'], 'Clara');
    assert.match(one.fields['Goal and obstacle'], /^Clara wants to know who is betting/);
    assert.match(one.fields.Constraint, /^Open on the bet in the first line\./);
    assert.equal(one.fields.Belief, 'Someone arranged for Thorne to be declared dead before anyone knew he was.');
    assert.equal(one.fields['Length and POV'], '~3,500 words, close third, past tense, only scenes Clara is in.');
    assert.equal(one.fields.Beats, undefined, 'the beats are scenes, not a chapter field');

    assert.equal(one.scenes.length, BEATS_ONE.length, 'one scene per beat');
    assert.equal(one.scenes[0].title, 'Open on the bet, already live', 'a beat is titled by its lead');
    assert.equal(one.scenes[one.scenes.length - 1].title, 'she checks the news and there is nothing.');
    assert.deepEqual(one.scenes.map(scene => scene.order), [0, 1, 2, 3, 4, 5, 6]);
    one.scenes.forEach((scene, index) => {
        const beat = BEATS_ONE[index];
        assert.equal(scene.summary, beat, `scene ${index} keeps its beat`);
        assert.ok(scene.title.length <= 61 && beat.startsWith(scene.title.replace(/…$/, '')),
            `scene ${index} is titled from its beat, saw ${scene.title}`);
    });
    assert.deepEqual([one.scenes[0].pov, one.scenes[0].tense, one.scenes[0].povCharacter],
        ['3rd person limited', 'past', 'Clara'], 'the POV reminder sets the new scenes');
    assert.equal(two.fields['POV Character'], 'Leo');
    assert.equal(two.scenes.length, 2);
    assert.deepEqual(two.scenes.map(scene => scene.title),
        ['Open on the smell of peppermint in the corridor at 23:15',
            'Leo maps St. Jude in his head as he used to map buildings']);
    assert.equal(two.scenes[0].povCharacter, 'Leo');

    // Every scene got a content record, so the editor opens on empty prose.
    const contents = await page.evaluate(async projectId => {
        const scenes = await db.scenes.where('projectId').equals(projectId).toArray();
        let found = 0;
        for (const scene of scenes) if (await db.content.get(scene.id)) found++;
        return found;
    }, project.id);
    assert.equal(contents, 11, 'the two seeded scenes and the nine imported ones all have content');

    // The open project picks the new chapters up.
    await page.waitForFunction(() => (window.__test.getApp().chapters || []).length === 3);
    assert.deepEqual(await page.evaluate(() => window.__test.getApp().chapters.map(c => [c.title, (c.scenes || []).length])),
        [['First chapter', 2], ['Chapter 1: Twelve Accounts', 7], ['Chapter 2: The Number on the Whiteboard', 2]]);

    // Importing the same sheet again updates in place: no duplicates, no loss.
    await importOutline(page, file);
    assert.equal(await waitForNotice(page, 'Imported 2 chapters (0 new, 2 updated)'),
        'Imported 2 chapters (0 new, 2 updated) and 0 new scenes, 9 scenes updated');
    assert.equal(await confirmMessage(page),
        'Import 2 chapters from meridian-outline.csv? (0 new chapters, 2 updating an existing chapter, 0 new scenes, 9 scenes updated)');
    const again = await page.evaluate(chaptersAndScenes(project.id));
    assert.equal(again.length, 3, 'no chapter is duplicated');
    assert.equal(again[1].scenes.length, BEATS_ONE.length, 'no scene is duplicated');
    assert.deepEqual(again[1].scenes.map(scene => scene.title), one.scenes.map(scene => scene.title));

    // The exported sheet carries the imported fields, beats and scene titles.
    const second = await exportOutline(page);
    assert.equal(await waitForNotice(page, 'Exported 3 chapters'), 'Exported 3 chapters (11 scenes)');
    const rows = await parseRows(page, second.text);
    const row = rows.find(item => item.Name === 'Chapter 1: Twelve Accounts');
    assert.equal(row['Goal and obstacle'], one.fields['Goal and obstacle']);
    assert.equal(row.Constraint, one.fields.Constraint);
    assert.equal(row['POV Character'], 'Clara');
    assert.deepEqual(row.Beats.split('\n'), BEATS_ONE, 'the beats come back out as they went in');
    assert.deepEqual(row.Scenes.split('\n'), one.scenes.map(scene => scene.title));
    assert.equal(row.Summary, CHAPTER_ONE, 'the outline block is rebuilt word for word');
    assert.equal(rows.find(item => item.Name === 'First chapter').Summary, 'Beats: First scene; Second scene');

    // An edited beat lands on the scene that already carries it, keeping its title.
    const edited = await page.evaluate(text => {
        const { parseCsv, toCsv } = window.CsvFormat;
        const { headers, rows: parsed } = parseCsv(text);
        const target = parsed.find(item => item.Name === 'Chapter 1: Twelve Accounts');
        target.Beats = target.Beats.replace('she checks the news and there is nothing.',
            'she checks the news and there is nothing at all.');
        return toCsv(parsed, headers);
    }, second.text);
    await importOutline(page, writeCsv('meridian-outline-edited.csv', edited));
    assert.equal(await waitForNotice(page, 'Imported 3 chapters'),
        'Imported 3 chapters (0 new, 3 updated) and 0 new scenes, 11 scenes updated');
    const afterEdit = await page.evaluate(chaptersAndScenes(project.id));
    assert.equal(afterEdit.length, 3, 'a sheet with one row leaves the other chapters alone');
    assert.equal(afterEdit[1].scenes.length, BEATS_ONE.length);
    assert.equal(afterEdit[1].scenes[6].summary, 'she checks the news and there is nothing at all.');
    assert.equal(afterEdit[1].scenes[6].title, one.scenes[6].title, 'the scene keeps the title it had');
    assert.equal(afterEdit[1].fields['POV Character'], 'Clara', 'the fields are updated too');
    assert.equal(afterEdit[2].fields['POV Character'], 'Leo', 'the other chapter is untouched');

    // Cancelling the confirmation changes nothing.
    const before = await page.evaluate(projectId =>
        db.chapters.where('projectId').equals(projectId).count(), project.id);
    await importOutline(page, file, false);
    assert.equal(await waitForNotice(page, 'Import cancelled'), 'Import cancelled');
    assert.equal(await page.evaluate(projectId =>
        db.chapters.where('projectId').equals(projectId).count(), project.id), before);

    // The chapter's outline is shown and editable in the summary panel: the
    // sheet's columns, with the beats it was written from and its scene titles.
    const chapterId = await chapterIdByTitle(page, 'Chapter 1: Twelve Accounts');
    await page.evaluate(async id => window.__test.getApp().openChapterSummary(id), chapterId);
    await page.waitForSelector('.summary-panel.open .sheet-fields');
    assert.deepEqual(await page.locator('.summary-panel .sheet-field-name').allTextContents(),
        ['Goal and obstacle', 'Constraint', 'Beats', 'Information released', 'Belief', 'Closing image or hook',
            'Length and POV', 'POV Character', 'Scenes']);
    const belief = page.locator('.summary-panel .sheet-field-row', { hasText: 'Belief' }).locator('textarea');
    assert.equal(await belief.inputValue(), one.fields.Belief);
    await belief.fill('Someone knew he would be dead at 00:09.');
    await page.locator('.summary-panel button:has-text("Save")').click();
    await page.waitForFunction(async id => ((await db.chapters.get(id)).fields || {}).Belief === 'Someone knew he would be dead at 00:09.',
        chapterId);
    const saved = await page.evaluate(async id => (await db.chapters.get(id)).fields, chapterId);
    assert.equal(saved.Belief, 'Someone knew he would be dead at 00:09.');
    assert.match(saved['Closing image or hook'], /^The headlines are empty/);
    assert.equal(saved['POV Character'], 'Clara');
    // The panel reads the beats back from the scenes, so the beat the edited
    // sheet landed on a scene is the one the chapter's outline shows.
    assert.equal(saved.Beats.split('\n')[6], 'she checks the news and there is nothing at all.',
        'the beat the sheet changed is the one the scene carries');
    assert.deepEqual(saved.Beats.split('\n'), afterEdit[1].scenes.map(scene => scene.summary),
        'the chapter keeps the beats its scenes came from');
    assert.deepEqual(saved.Scenes.split('\n'), one.scenes.map(scene => scene.title),
        'and the titles of the scenes it holds');

    // A chapter with no outline shows the beats its own scenes came from.
    await page.evaluate(async id => window.__test.getApp().openChapterSummary(id), chapter.id);
    await page.waitForFunction(() => window.__test.getApp().summaryTargetChapterId !== null);
    assert.deepEqual(await page.locator('.summary-panel .sheet-field-name').allTextContents(), ['Beats', 'Scenes']);
    assert.equal(await page.locator('.summary-panel .sheet-field-row', { hasText: 'Beats' })
        .locator('textarea').inputValue(), 'First scene\nSecond scene', 'its beats are its scenes');
    assert.equal(await page.locator('.summary-panel .chapter-scenes-button').textContent(),
        'Generate scenes again', 'and the chapter offers to plan its scenes from the bible again');

    console.log('Chapter outline export, beat-to-scene import and chapter outline fields passed.');
});
