// The chapter workspace: the scenes above the editor that Generate scenes plans
// from the story bible, the rows that edit and save each scene's title and beat,
// the chapter's own text under them, and the panel that holds the same chapter.
const assert = require('node:assert/strict');
const { run, openProject } = require('./browser-fixture');

const STRIP = '.chapter-scene-strip';
const MAKE = '.chapter-scene-strip .chapter-scenes-make';
const PLAN_STATUS = '.chapter-scene-strip .chapter-scene-plan';
const PANEL = '.summary-panel';
const PANEL_MAKE = `${PANEL} .chapter-scenes-button`;
const NOTICE = '.outline-notice span';

// Answer the next confirmation ourselves, so the test can read it.
const answerConfirm = (page, choice = true) => page.evaluate(choice => {
    window.__confirmMessage = '';
    window.confirm = message => { window.__confirmMessage = message; return choice; };
}, choice);

const confirmMessage = page => page.evaluate(() => window.__confirmMessage);
const noticeText = async page => (await page.locator(NOTICE).textContent()).trim();

// Replace the model with the scenes named here, keeping every prompt it was asked.
const stubPlanner = (page, scenes) => page.evaluate(answer => {
    window.__prompts = [];
    window.Generation.streamGeneration = async (prompt, emit) => {
        const messages = Array.isArray(prompt) ? prompt : prompt.messages;
        window.__prompts.push(messages.find(message => message.role === 'user').content);
        emit(JSON.stringify({ scenes: answer }));
        return { text: JSON.stringify({ scenes: answer }) };
    };
}, scenes);

const prompts = page => page.evaluate(() => window.__prompts.map(user => user));

// The chapter's scenes as the database holds them, in order.
const scenesOf = (page, projectId, chapterId) => page.evaluate(async ({ projectId, chapterId }) => {
    const scenes = await db.scenes.where('projectId').equals(projectId).toArray();
    return scenes.filter(scene => scene.chapterId === chapterId)
        .sort((one, other) => (one.order || 0) - (other.order || 0))
        .map(scene => ({
            id: scene.id, title: scene.title, beat: scene.summary || '', order: scene.order,
            words: scene.wordCount || 0
        }));
}, { projectId, chapterId });

const chapterFields = (page, chapterId) =>
    page.evaluate(async id => (await db.chapters.get(id)).fields || {}, chapterId);

// The scene rows above the editor, as the writer sees them.
const stripRows = page => page.evaluate(() => [...document.querySelectorAll('.chapter-scene-strip-row')].map(row => ({
    title: row.querySelector('.chapter-scene-strip-name').value,
    beat: row.querySelector('.chapter-scene-strip-beat').value,
    active: row.classList.contains('active')
})));

// The scene rows in the chapter panel, as the writer sees them.
const panelRows = page => page.evaluate(() => [...document.querySelectorAll('.chapter-scene-row')].map(row => ({
    title: row.querySelector('.chapter-scene-title').value,
    beat: row.querySelector('.chapter-scene-beat').value
})));

// What the writer can actually see of the strip: every row the plan holds with its
// height, how many sit whole inside the part of the strip that shows them, and
// whether the head that names the chapter and the button that writes it are where
// they belong. A row counts as reachable when it can be scrolled to whole, clear
// of the button.
const stripGeometry = page => page.evaluate(() => {
    const strip = document.querySelector('.chapter-scene-strip');
    const body = document.querySelector('.chapter-scene-strip-body');
    const bar = document.querySelector('.chapter-draft-bar');
    const box = strip.getBoundingClientRect();
    const view = body.getBoundingClientRect();
    const barBox = bar.getBoundingClientRect();
    const inside = (element, frame) => {
        const rect = element.getBoundingClientRect();
        return rect.height > 0 && rect.top >= frame.top - 1 && rect.bottom <= frame.bottom + 1 &&
            rect.left >= frame.left - 1 && rect.right <= frame.right + 1;
    };
    const sceneRows = [...document.querySelectorAll('.chapter-scene-strip-row')];
    const rowsSeen = sceneRows.filter(row => inside(row, view)).length;
    const reachable = sceneRows.every(row => {
        row.scrollIntoView({ block: 'nearest' });
        return inside(row, view) && row.getBoundingClientRect().bottom <= barBox.top + 1;
    });
    return {
        scenes: sceneRows.length,
        rowHeights: sceneRows.map(row => Math.round(row.getBoundingClientRect().height)),
        rowsSeen,
        rowsReachable: reachable,
        bodyScrolls: body.scrollHeight > body.clientHeight + 1,
        bodyOverflow: getComputedStyle(body).overflowY,
        headInStrip: inside(document.querySelector('.chapter-scene-strip-head'), box),
        makeInStrip: inside(document.querySelector('.chapter-draft-make'), box),
        barBelowScenes: barBox.top >= view.bottom - 1
    };
});

async function openChapter(page, chapterId) {
    await page.evaluate(async id => window.__test.getApp().openChapterSummary(id), chapterId);
    await page.waitForSelector(`${PANEL}.open .sheet-fields`);
}

// A run is over once the button is free and the rows it wrote are in the document.
async function settle(page, rows) {
    await page.waitForFunction(() => window.__test.getApp().chapterScenesBusy === false);
    if (rows !== undefined) {
        await page.waitForFunction(count =>
            document.querySelectorAll('.chapter-scene-strip-row').length === count, rows);
    }
}

run(async page => {
    const { project, chapter, first } = await openProject(page);
    await page.evaluate(async id => window.__test.getApp().loadScene(id), first.id);
    await page.waitForFunction(id => window.__test.getApp().currentScene?.id === id, first.id);

    // The chapter is shown above the prose: its scenes, the chapter's own text,
    // and the button that plans them.
    await page.waitForSelector(STRIP);
    assert.deepEqual(await stripRows(page), [
        { title: 'First scene', beat: '', active: true },
        { title: 'Second scene', beat: '', active: false }
    ], 'the chapter lists its scenes above the editor');
    assert.equal((await page.locator(`${STRIP} .chapter-scene-strip-count`).textContent()).trim(), '2 scenes');
    assert.equal(await page.locator(MAKE).textContent(), 'Generate scenes again',
        'a chapter with scenes offers to plan them again');
    assert.match(await page.locator(MAKE).getAttribute('title'),
        /planned from the story bible/, 'and says where the scenes come from');

    // The chapter's own text has a box of its own, in place of the scene's editor:
    // the chapter's name in the sidebar opens the chapter, the scene's prose leaves
    // the page with the scene, and the chapter is what the writer reads and edits.
    await page.locator('.chapter-item .chapter-open').first().click();
    await page.waitForSelector('.chapter-text-pane .chapter-text');
    assert.equal(await page.evaluate(() => window.__test.getApp().currentScene), null,
        'opening a chapter puts the scene down');
    assert.equal(await page.locator('.editor-textarea').count(), 0,
        'so the prose it holds is not on the page twice');
    assert.equal(await page.locator('.chapter-text-pane .chapter-text-label').textContent(),
        "The chapter's text");
    await page.locator('.chapter-text-pane .chapter-text').fill('First scene\n\nSecond scene, as one chapter.');
    await page.locator('.chapter-text-pane .chapter-text').blur();
    await page.waitForFunction(async id => (await db.chapters.get(id)).text ===
        'First scene\n\nSecond scene, as one chapter.', chapter.id);
    assert.equal(await page.evaluate(async id => (await db.chapters.get(id)).text, chapter.id),
        'First scene\n\nSecond scene, as one chapter.');

    // A scene opens again from the sidebar, and its editor takes the place of the
    // chapter's text.
    await page.evaluate(async id => window.__test.getApp().loadScene(id), first.id);
    await page.waitForSelector('.editor-textarea');
    assert.equal(await page.locator('.chapter-text-pane').count(), 0,
        'and the chapter\'s text gives way to the scene it holds');

    // A title and a beat edited in a row are saved onto the scene.
    const second = page.locator('.chapter-scene-strip-row').nth(1);
    await second.locator('.chapter-scene-strip-name').fill('The harbour at dawn');
    await second.locator('.chapter-scene-strip-name').blur();
    await page.waitForFunction(() => window.__test.getApp().sceneStripStatus === 'Saved');
    await second.locator('.chapter-scene-strip-beat').fill('She counts the accounts twice.');
    await second.locator('.chapter-scene-strip-beat').blur();
    await page.waitForFunction(() => window.__test.getApp().sceneStripStatus === 'Saved');
    assert.deepEqual((await scenesOf(page, project.id, chapter.id)).map(scene => [scene.title, scene.beat]), [
        ['First scene', ''],
        ['The harbour at dawn', 'She counts the accounts twice.']
    ], 'both corrections are saved onto the scene');
    assert.deepEqual((await stripRows(page)).map(row => [row.title, row.beat]), [
        ['First scene', ''],
        ['The harbour at dawn', 'She counts the accounts twice.']
    ], 'and the rows above the editor show what was saved');

    // Generate scenes: the model reads the story bible, the chapter's own plan and
    // the chapter before it, and decides how many scenes the chapter needs.
    await page.evaluate(async ({ projectId, chapterId }) => {
        await db.compendium.add({
            id: 'mira-vance-plan', projectId, category: 'characters', title: 'Mira Vance',
            summary: 'A harbour pilot who cannot swim.', body: '', fields: {}, tags: [], order: 0
        });
        await db.chapters.update(chapterId, {
            fields: { 'Goal and obstacle': 'She wants the accounts to balance.' },
            modified: new Date(), updatedAt: Date.now()
        });
        await window.__test.getApp().loadChapters();
    }, { projectId: project.id, chapterId: chapter.id });
    await page.waitForTimeout(200);

    await stubPlanner(page, [
        { title: 'The bell rings', beat: 'She counts the accounts twice.' },
        { title: 'The tide turns', beat: 'The water rises over the steps.' }
    ]);
    await answerConfirm(page);
    await page.locator(MAKE).click();
    await settle(page, 2);
    // The scene the editor was in was one of the scenes replaced, so no row is the
    // open one now: the plan is the writer's to read before the prose is written.
    assert.deepEqual(await stripRows(page), [
        { title: 'The bell rings', beat: 'She counts the accounts twice.', active: false },
        { title: 'The tide turns', beat: 'The water rises over the steps.', active: false }
    ], 'the scenes the model planned are the chapter\'s scenes, in order');
    assert.equal((await page.locator(PLAN_STATUS).textContent()).trim(),
        'Planned 2 scenes for "First chapter"');
    assert.equal(await page.evaluate(() => window.__test.getApp().scenePlanTone), 'success');
    assert.equal(await noticeText(page), 'Planned 2 scenes for "First chapter"',
        'and the panel reports the same');

    const asked = (await prompts(page))[0];
    assert.ok(asked.includes('CAST:\n- Mira Vance — A harbour pilot who cannot swim.'),
        'the plan is made from the story bible');
    assert.ok(asked.includes('THE CHAPTER\'S PLAN:'), 'and the chapter\'s own plan');
    assert.ok(asked.includes('Goal and obstacle: She wants the accounts to balance.'));
    assert.ok(asked.includes('Break "First chapter" into the scenes it is written as.'),
        'and the ask says which chapter');
    assert.ok(!asked.includes('Mira Vance counts'), 'the chapter is not one scene per beat');

    const planned = await scenesOf(page, project.id, chapter.id);
    assert.deepEqual(planned.map(scene => [scene.title, scene.beat, scene.order]), [
        ['The bell rings', 'She counts the accounts twice.', 0],
        ['The tide turns', 'The water rises over the steps.', 1]
    ], 'and the scenes land on the chapter in order, each with the beat it plays');
    const fields = await chapterFields(page, chapter.id);
    assert.equal(fields.Beats, 'She counts the accounts twice.\nThe water rises over the steps.',
        'the beats go back onto the chapter\'s outline');
    assert.equal(fields.Scenes, 'The bell rings\nThe tide turns', 'and the titles with them');

    // Planning them again replaces the plan, and says what goes with it.
    const prose = planned[0].id;
    await page.evaluate(async id => {
        const app = window.__test.getApp();
        await db.content.update(id, { text: 'She counted them twice.', wordCount: 4 });
        await db.scenes.update(id, { wordCount: 4, modified: new Date() });
        await app.loadChapters();
    }, prose);
    await page.waitForTimeout(200);

    await stubPlanner(page, [{ title: 'One turn', beat: 'Only one thing changes.' }]);
    await answerConfirm(page);
    await page.locator(MAKE).click();
    await settle(page, 1);
    assert.match(await confirmMessage(page), /Replace the 2 scenes of "First chapter"/,
        'the button asks before replacing the plan');
    assert.match(await confirmMessage(page), /The 4 words written in them go too/);
    assert.deepEqual((await scenesOf(page, project.id, chapter.id)).map(scene => scene.title),
        ['One turn'], 'and the scenes it held are replaced rather than doubled');
    assert.equal(await page.evaluate(id => db.content.get(id).then(row => row === undefined), prose), true,
        'the prose written in them goes with them');

    // A row drops its own scene, and its prose, after asking about it by name.
    await answerConfirm(page);
    await page.locator('.chapter-scene-strip-row .chapter-scene-strip-remove').click();
    await page.waitForFunction(() => document.querySelectorAll('.chapter-scene-strip-row').length === 0);
    assert.match(await confirmMessage(page), /Delete "One turn"/,
        'the row asks about the scene by name before dropping it');
    assert.deepEqual(await scenesOf(page, project.id, chapter.id), [],
        'and the scene is gone from the chapter');
    assert.ok(await page.locator('.chapter-empty').isVisible(),
        'a chapter with no scenes says how to give it some');

    // A new chapter opens its own workspace, with the way to plan its scenes in
    // reach: the strip, and no scene to write yet.
    await page.evaluate(async () => {
        const app = window.__test.getApp();
        app.newChapterName = 'A second chapter';
        await app.createChapter();
    });
    await page.waitForFunction(() => window.__test.getApp().openChapter()?.title === 'A second chapter');
    assert.equal((await page.locator(`${STRIP} .chapter-scene-strip-title`).textContent()).trim(),
        'A second chapter', 'the strip follows the chapter just made');
    assert.equal(await page.locator(MAKE).textContent(), 'Generate scenes',
        'with nothing to replace, so it plans from scratch');
    assert.equal(await page.locator('.editor-textarea').count(), 0,
        'and a chapter with no scenes has no prose yet');

    // The chapter panel holds the same chapter: the outline it was given, the
    // scenes planned from it, and the draft that writes them.
    const made = await page.evaluate(async () => {
        const app = window.__test.getApp();
        const chapters = await db.chapters.where('projectId').equals(app.currentProject.id).toArray();
        return chapters.find(row => row.title === 'A second chapter').id;
    });
    await openChapter(page, made);
    assert.equal(await page.locator(PANEL_MAKE).textContent(), 'Generate scenes',
        'the panel offers the same plan');
    assert.equal(await page.locator(`${PANEL} .sheet-field-actions .chapter-step-number`).textContent(), '1');
    assert.equal(await page.locator(`${PANEL} .panel-section-hint`, { hasText: 'No scenes yet' }).isVisible(), true,
        'and says how to give the chapter its scenes');
    assert.equal(await page.locator(`${PANEL} .chapter-step-number`).last().textContent(), '3',
        'the chapter\'s text is the third step of the panel\'s work');
    assert.match(await page.locator(`${PANEL} .chapter-draft-button`).getAttribute('title'),
        /no scenes yet/, 'and the draft says what it is waiting for');

    await stubPlanner(page, [
        { title: 'The bell rings', beat: 'She counts the accounts twice.' },
        { title: 'The tide turns', beat: 'The water rises over the steps.' }
    ]);
    await answerConfirm(page);
    await page.locator(PANEL_MAKE).click();
    await page.waitForFunction(() =>
        (document.querySelector('.summary-panel .scene-plan-status')?.textContent || '').trim() ===
            'Planned 2 scenes for "A second chapter"');
    assert.equal(await page.locator('.chapter-scene-row').count(), 2);
    assert.deepEqual(await panelRows(page), [
        { title: 'The bell rings', beat: 'She counts the accounts twice.' },
        { title: 'The tide turns', beat: 'The water rises over the steps.' }
    ], 'the scenes planned from the panel are listed there, each with its title and beat');
    assert.equal((await page.locator(`${PANEL} .sheet-field-status.scene-plan-status`).textContent()).trim(),
        'Planned 2 scenes for "A second chapter"');
    assert.equal(await page.locator(`${PANEL} .panel-section-hint`, { hasText: 'No scenes yet' }).isVisible(), false,
        'and the chapter no longer needs telling how to get them');

    // A beat corrected in the panel is saved onto the scene, and follows onto the
    // chapter's outline so a later plan does not put the old wording back.
    const row = page.locator('.chapter-scene-row').first();
    await row.locator('.chapter-scene-beat').fill('She counts them twice, then a third time.');
    await row.locator('.chapter-scene-beat').blur();
    await page.waitForFunction(async id => {
        const scenes = await db.scenes.where('projectId').equals(window.__test.getApp().currentProject.id).toArray();
        const one = scenes.find(scene => scene.chapterId === id && scene.title === 'The bell rings');
        return !!one && one.summary === 'She counts them twice, then a third time.';
    }, made);
    // The correction is carried onto the chapter after the scene is saved, so the
    // outline is waited on rather than read the moment the scene lands.
    await page.waitForFunction(async id => {
        const chapter = await db.chapters.get(id);
        return String(((chapter || {}).fields || {}).Beats || '') ===
            'She counts them twice, then a third time.\nThe water rises over the steps.';
    }, made);
    assert.equal((await chapterFields(page, made)).Beats,
        'She counts them twice, then a third time.\nThe water rises over the steps.',
        'the chapter\'s outline follows the correction');

    // A chapter of six scenes used to come out of the strip as a single sliver:
    // the rows were squeezed to nothing and the chapter's text kept the room. Every
    // scene the writer asked for, and the button that writes them into a chapter,
    // has to be readable in the window they work in.
    await page.evaluate(() => { window.__test.getApp().showSummaryPanel = false; });
    await page.waitForFunction(() => !document.querySelector('.summary-panel').classList.contains('open'));
    await page.setViewportSize({ width: 1280, height: 720 });
    await stubPlanner(page, [
        { title: 'The bell rings', beat: 'She counts the accounts twice.' },
        { title: 'The tide turns', beat: 'The water rises over the steps.' },
        { title: 'The ledger burns', beat: 'The harbour office loses its books.' },
        { title: 'A quiet crossing', beat: 'Nobody follows her out to the shelf.' },
        { title: 'The pilot\'s fee', beat: 'She is paid in a coin she cannot spend.' },
        { title: 'The last marker', beat: 'The channel closes behind her.' }
    ]);
    await answerConfirm(page);
    await page.evaluate(() => window.__test.getApp().generateChapterScenes('editor'));
    await page.waitForFunction(() => window.__test.getApp().chapterScenesBusy === false &&
        document.querySelectorAll('.chapter-scene-strip-row').length === 6);
    await page.waitForTimeout(200);

    const strip = await stripGeometry(page);
    assert.equal(strip.scenes, 6, 'six planned scenes are six rows in the strip');
    assert.ok(strip.rowHeights.every(height => height >= 30),
        `every row keeps its own height, saw ${JSON.stringify(strip.rowHeights)}`);
    assert.equal(strip.bodyOverflow, 'auto', 'the scenes and the chapter\'s text are what scroll');
    assert.equal(strip.rowsSeen, 6,
        `all six scenes are in view at 1280x720 without scrolling, saw ${strip.rowsSeen} of 6`);
    assert.equal(strip.headInStrip, true, 'the chapter\'s name and Generate scenes keep their place');
    assert.equal(strip.makeInStrip, true, 'and so does the button that writes the chapter from them');
    assert.equal(strip.barBelowScenes, true, 'below the scenes rather than over them');

    // A short window cannot hold six scenes and the chapter's own text at once. The
    // scenes keep their height, the part holding them scrolls, and the button stays
    // where it is: every scene is still one scroll away, and none is ever covered.
    await page.setViewportSize({ width: 900, height: 500 });
    await page.waitForTimeout(200);
    const short = await stripGeometry(page);
    assert.equal(short.scenes, 6, 'a short window still holds all six rows');
    assert.ok(short.rowHeights.every(height => height >= 30),
        `with their height rather than as slivers, saw ${JSON.stringify(short.rowHeights)}`);
    assert.ok(short.rowsSeen < 6, `and shows fewer of them at once, saw ${short.rowsSeen} of 6`);
    assert.equal(short.bodyScrolls, true, 'which is what the body scrolls for');
    assert.equal(short.rowsReachable, true, 'every scene can be scrolled to whole, clear of the button');
    assert.equal(short.makeInStrip, true, 'while the button that writes the chapter stays in the strip');
    assert.equal(short.barBelowScenes, true, 'and never covers a scene');

    // The button that writes the chapter says the work and nothing else, and a
    // button that can run has nothing to explain beside it.
    const draftMake = `${STRIP} .chapter-draft-make`;
    assert.equal(await page.locator(draftMake).textContent(), 'Generate Chapter');
    assert.equal(await page.locator(draftMake).isDisabled(), false);
    assert.equal(await page.locator(`${STRIP} .chapter-draft-hint`).textContent(), '');
    assert.equal(await page.locator(`${STRIP} .chapter-draft-hint`).isVisible(), false);

    console.log('Chapter scenes: planning from the bible, the editable rows, the chapter\'s text ' +
        'and a row that drops its scene, and a chapter of six scenes the strip shows whole and ' +
        'scrolls, passed.');
});
