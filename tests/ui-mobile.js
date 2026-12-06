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

    // The beat panel sizes to its content here, so its buttons and status line stay visible.
    const beat = await box(page, '.beat-panel');
    assert.ok(beat.bottom <= PHONE.height + 1, `the beat panel should stay on screen, saw bottom=${beat.bottom}`);
    assert.ok(await page.evaluate(() => {
        const panel = document.querySelector('.beat-panel');
        return panel.scrollHeight <= panel.clientHeight + 1;
    }), 'the beat panel should not clip its controls');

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

    // Desktop keeps the docked sidebar, the roomier editor and its own padding.
    await page.setViewportSize(DESKTOP);
    await page.evaluate(() => { window.__test.getApp().showProjectsView = false; });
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
