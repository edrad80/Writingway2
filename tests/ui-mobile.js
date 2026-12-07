const assert = require('node:assert/strict');
const { run, openProject } = require('./browser-fixture');

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 800 };

const box = (page, selector) => page.evaluate(sel => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    return {
        left: Math.round(rect.left),
        right: Math.round(rect.right),
        top: Math.round(rect.top),
        width: Math.round(rect.width),
        bottom: Math.round(rect.bottom)
    };
}, selector);

const sidewaysScroll = page => page.evaluate(() => document.documentElement.scrollWidth);

// The drawer slides, so wait for it to settle before measuring where it landed.
async function waitForDrawer(page, open) {
    await page.waitForFunction(isOpen => {
        const rect = document.querySelector('.sidebar').getBoundingClientRect();
        return isOpen ? rect.left >= -1 : rect.right <= 1;
    }, open);
    return box(page, '.sidebar');
}

run(async page => {
    await page.setViewportSize(PHONE);
    await openProject(page);

    // The desktop grid used to squeeze the writing area to a sliver on a phone.
    assert.equal(await sidewaysScroll(page), PHONE.width, 'the phone layout should not scroll sideways');
    const sidebar = await box(page, '.sidebar');
    assert.ok(sidebar.right <= 1, `the sidebar should start off-canvas, saw right=${sidebar.right}`);
    const editor = await box(page, '.editor-textarea');
    assert.ok(editor.width >= 300, `the editor should use the screen, saw width=${editor.width}`);

    // Opening a project resets the drawer, so it never greets the next session open.
    await page.evaluate(async () => {
        const app = window.__test.getApp();
        app.mobileSidebarOpen = true;
        await app.openProject(app.currentProject.id);
    });
    assert.ok((await waitForDrawer(page, false)).right <= 1, 'opening a project should close the drawer');

    // The scene list opens from the phone-only toggle and closes on a scene tap.
    const toggle = await box(page, '.editor-header .mobile-only');
    assert.ok(toggle.width > 0, 'the mobile scene toggle should be visible on a phone');
    await page.click('.editor-header .mobile-only');
    const opened = await waitForDrawer(page, true);
    assert.ok(Math.abs(opened.left) <= 1, `the drawer should slide in over the editor, saw left=${opened.left}`);
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.sidebar-backdrop')).display), 'block',
        'a backdrop should cover the editor while the drawer is open');
    await page.click('.scene-item');
    await page.waitForFunction(() => document.querySelector('.app-container').className === 'app-container');
    assert.ok((await waitForDrawer(page, false)).right <= 1, 'choosing a scene should close the drawer');

    // The chapter above the prose takes a share of the phone's height, and its
    // scenes are what scroll inside it: the rows keep their height, and the head
    // and the button that writes the chapter keep their place.
    const strip = await box(page, '.chapter-scene-strip');
    assert.ok(strip.bottom <= PHONE.height + 1, `the chapter strip should stay on screen, saw bottom=${strip.bottom}`);
    assert.equal(await page.evaluate(
        () => getComputedStyle(document.querySelector('.chapter-scene-strip-body')).overflowY), 'auto',
        'the strip should scroll the scenes it holds rather than clipping them');
    assert.ok(await page.evaluate(() => {
        const rows = document.querySelector('.chapter-scene-strip-rows');
        return rows.scrollHeight <= rows.clientHeight + 1 && rows.clientHeight > 0;
    }), 'and the scene rows should keep their height instead of collapsing');
    assert.ok(await page.evaluate(() => {
        const stripBox = document.querySelector('.chapter-scene-strip').getBoundingClientRect();
        return [...document.querySelectorAll('.chapter-scene-strip-head, .chapter-draft-bar')].every(element => {
            const rect = element.getBoundingClientRect();
            return rect.height > 0 && rect.top >= stripBox.top - 1 && rect.bottom <= stripBox.bottom + 1;
        });
    }), 'with the chapter\'s name and the button that writes it still inside the strip');
    // The chapter's own text takes the room the strip leaves, below it, while no
    // scene is open: it fits the phone, has room to write in, and the scene's
    // editor is not on the page beside it.
    await page.click('.editor-header .mobile-only');
    await waitForDrawer(page, true);
    await page.click('.chapter-item .chapter-open');
    await page.waitForFunction(() => document.querySelector('.app-container').className === 'app-container');
    assert.equal(await page.evaluate(() => window.__test.getApp().currentScene), null,
        'opening a chapter from the drawer opens it with no scene');
    const chapterText = await box(page, '.chapter-text');
    assert.ok(chapterText.left >= -1 && chapterText.right <= PHONE.width + 1,
        `the chapter's text should fit the phone, saw ${JSON.stringify(chapterText)}`);
    assert.ok(chapterText.top >= (await box(page, '.chapter-scene-strip')).bottom - 1,
        'and it should sit below the strip, where a scene\'s editor goes');
    assert.ok(chapterText.bottom <= PHONE.height + 1 && chapterText.width >= 300,
        `with room to write in, saw ${JSON.stringify(chapterText)}`);
    assert.equal(await box(page, '.editor-textarea'), null,
        'and the scene\'s editor is not on the page with it');
    assert.ok((await waitForDrawer(page, false)).right <= 1, 'opening a chapter should close the drawer');

    // The carousel arrows sat outside the card, off the screen, on anything under ~1000px.
    await page.evaluate(async () => {
        const app = window.__test.getApp();
        await window.__test.seedProject('Second manuscript');
        await app.loadProjects();
        app.showProjectsView = true;
    });
    await page.waitForSelector('.project-carousel-btn');
    const arrows = await page.evaluate(() => [...document.querySelectorAll('.project-carousel-btn')].map(button => {
        const rect = button.getBoundingClientRect();
        return { left: Math.round(rect.left), right: Math.round(rect.right) };
    }));
    assert.equal(arrows.length, 2, 'the carousel should offer both arrows');
    for (const arrow of arrows) {
        assert.ok(arrow.left >= 0 && arrow.right <= PHONE.width, `arrow should be on screen, saw ${JSON.stringify(arrow)}`);
    }
    assert.equal(await sidewaysScroll(page), PHONE.width, 'the project library should not scroll sideways');

    // The cast page fills the window; on a phone it stacks, and the character
    // sheet fields stay inside the page.
    await page.evaluate(async () => {
        const app = window.__test.getApp();
        await window.__test.seedCompendium(app.currentProject.id, [{
            category: 'characters', title: 'Clara Vance', fields: { Personality: 'Guarded and precise' }
        }]);
        await app.openCompendium('cast');
    });
    await page.waitForSelector('#compendium-panel.open');
    await page.click('#compendium-panel .comp-category:visible');
    await page.click('#compendium-panel .comp-entry-title:visible');
    await page.waitForSelector('#compendium-panel .sheet-fields');
    const panel = await box(page, '#compendium-panel');
    const list = await box(page, '#compendium-panel .compendium-list');
    const field = await box(page, '#compendium-panel .sheet-field-input');
    assert.ok(panel.width <= PHONE.width, `the compendium should fit the screen, saw width=${panel.width}`);
    assert.ok(list.width > panel.width * 0.6,
        `the list should take the panel width instead of a 40% column, saw ${list.width} of ${panel.width}`);
    assert.ok(field.top >= list.bottom - 1, 'the editor should stack under the list');
    assert.ok(field.left >= panel.left && field.right <= panel.right + 1,
        `the sheet fields should stay inside the panel, saw ${JSON.stringify(field)}`);
    assert.equal(await sidewaysScroll(page), PHONE.width, 'the compendium should not scroll sideways');
    await page.evaluate(() => window.__test.getApp().closeCompendium());

    // Desktop keeps the docked sidebar, the roomier editor and its own padding.
    // A scene is opened again, since the chapter was left open on its own text.
    await page.setViewportSize(DESKTOP);
    await page.evaluate(async () => {
        const app = window.__test.getApp();
        app.showProjectsView = false;
        const scene = (app.chapters[0].scenes || [])[0];
        if (scene) await app.loadScene(scene.id);
    });
    await page.waitForSelector('.editor-textarea');
    const desktopSidebar = await box(page, '.sidebar');
    assert.equal(desktopSidebar.left, 0, 'the sidebar should be docked on desktop');
    assert.equal(desktopSidebar.width, 300, 'the sidebar should keep its desktop column width');
    assert.ok((await box(page, '.editor-textarea')).width > 900, 'the editor should keep its desktop width');
    assert.equal(await page.evaluate(
        () => getComputedStyle(document.querySelector('.editor-header .mobile-only')).display), 'none',
        'the phone-only controls should be hidden on desktop');
    assert.equal(await page.evaluate(
        () => getComputedStyle(document.querySelector('.editor-textarea')).padding), '50px 60px',
        'the desktop editor padding should be unchanged');
});
