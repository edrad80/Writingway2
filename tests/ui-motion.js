const assert = require('node:assert/strict');
const { run, openProject } = require('./browser-fixture');

const FRAMES = 10;

// Applies `setup` and then samples `expression` once per animation frame. Sampling the
// rendered value frame by frame is what separates an animated change from a snapped one.
async function sampleFrames(page, setup, expression, frames = FRAMES) {
    return page.evaluate(async ({ setup, expression, frames }) => {
        const app = window.__test.getApp();
        const values = [];
        // Test-owned snippets, not user input.
        new Function('app', setup)(app);
        await new Promise(resolve => {
            let count = 0;
            const tick = () => {
                values.push(new Function('app', `return ${expression}`)(app));
                if (++count < frames) requestAnimationFrame(tick);
                else resolve();
            };
            requestAnimationFrame(tick);
        });
        return values;
    }, { setup, expression, frames });
}

const intermediate = values => values.some(value => typeof value === 'number' && value > 0.01 && value < 0.99);

// Samples the row list as "<count>:<settled|animating>".
const ROW_STATE = "document.querySelectorAll('.scene-item').length + ':' + ([...document.querySelectorAll('.scene-item')].every(el => Number(getComputedStyle(el).opacity) === 1) ? 'settled' : 'animating')";
const rowsStayedSettled = frames => frames.length > 0
    && frames.every(frame => frame.endsWith(':settled'))
    && frames.some(frame => Number(frame.split(':')[0]) > 0);

// Every row has been handed back to CSS, so a staggered tween has fully finished.
const rowsAtRest = () => [...document.querySelectorAll('.scene-item')].every(el => !el.style.opacity && !el.style.transform);

run(async page => {
    // GSAP is vendored locally and no reduced-motion preference is set, so the layer is on.
    assert.equal(await page.evaluate(() => window.Motion.isEnabled()), true);
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains('motion-gsap')), true);

    // A side panel slides in over several frames instead of snapping to its final position.
    const panelFrames = await sampleFrames(page,
        'app.showSummaryPanel = true;',
        "getComputedStyle(document.querySelector('.slide-panel-right.summary-panel')).transform");
    assert.ok(new Set(panelFrames).size > 1, `panel should animate, saw ${panelFrames.join(' | ')}`);

    // Once the tween is done GSAP hands the panel back to CSS, so no inline transform is left.
    await page.waitForFunction(() => !document.querySelector('.slide-panel-right.summary-panel').style.transform);
    assert.ok(['none', 'matrix(1, 0, 0, 1, 0, 0)'].includes(await page.evaluate(
        () => getComputedStyle(document.querySelector('.slide-panel-right.summary-panel')).transform)),
        'panel should settle at its open position');
    await page.evaluate(() => { window.__test.getApp().showSummaryPanel = false; });

    // Modals are created by x-if, so the layer fades the new node in.
    const modalFrames = await sampleFrames(page,
        'app.showNewProjectModal = true;',
        `(() => {
            const el = [...document.querySelectorAll('.modal-overlay')].find(node => node.textContent.includes('New Project'));
            return el ? Number(getComputedStyle(el).opacity) : null;
        })()`);
    assert.ok(intermediate(modalFrames), `modal should fade in, saw ${modalFrames.join(', ')}`);
    await page.evaluate(() => { window.__test.getApp().showNewProjectModal = false; });

    await openProject(page);

    // Writing feedback: the streamed preview fades in as it starts.
    const previewFrames = await sampleFrames(page,
        "app.isGenerating = true; app.generationPreview = 'Partial text';",
        "Number(getComputedStyle(document.querySelector('.generation-preview')).opacity)");
    assert.ok(intermediate(previewFrames), `preview should fade in, saw ${previewFrames.join(', ')}`);
    await page.evaluate(() => {
        const app = window.__test.getApp();
        app.isGenerating = false;
        app.generationPreview = '';
    });

    // ...and a generation error arrives with a short slide instead of appearing flat.
    const errorFrames = await sampleFrames(page,
        "app.generationError = 'Generation failed';",
        "Number(getComputedStyle(document.querySelector('.generation-error')).opacity)");
    assert.ok(intermediate(errorFrames), `error notice should animate in, saw ${errorFrames.join(', ')}`);
    await page.evaluate(() => { window.__test.getApp().generationError = ''; });

    // Expanding a chapter reveals its scenes with a short stagger. The chapter is opened and
    // closed again first so the collapse is something the layer has actually observed.
    await page.evaluate(() => { window.__test.getApp().chapters[0].expanded = true; });
    await page.waitForFunction(() => document.querySelector('.chapter-scenes').getClientRects().length);
    await page.waitForFunction(rowsAtRest);
    await page.evaluate(() => { window.__test.getApp().chapters[0].expanded = false; });
    await page.waitForFunction(() => !document.querySelector('.chapter-scenes').getClientRects().length);
    const sceneFrames = await sampleFrames(page,
        'app.chapters[0].expanded = true;',
        "Number(getComputedStyle(document.querySelector('.chapter-scenes .scene-item')).opacity)");
    assert.ok(intermediate(sceneFrames), `scenes should stagger in, saw ${sceneFrames.join(', ')}`);

    // A list that is merely re-rendered keeps its rows: adding a scene must not replay the
    // entrance for the rows that were already on screen.
    await page.waitForFunction(rowsAtRest);
    const appendFrames = await sampleFrames(page,
        "app.showNewSceneModal = true; app.newSceneName = 'Third scene'; app.createScene();",
        ROW_STATE);
    assert.ok(rowsStayedSettled(appendFrames),
        `rows already on screen should stay visible, saw ${appendFrames.join(' | ')}`);

    // Reordering or filtering a list reuses the same rows, so it must not replay the entrance.
    await page.waitForFunction(rowsAtRest);
    const refilterFrames = await sampleFrames(page,
        "app.sceneSearchQuery = 'First';",
        ROW_STATE);
    assert.ok(rowsStayedSettled(refilterFrames),
        `existing rows should not re-animate, saw ${refilterFrames.join(' | ')}`);
    await page.evaluate(() => { window.__test.getApp().sceneSearchQuery = ''; });

    // Reduced motion turns the entire layer off and puts the CSS transitions back in charge.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.waitForFunction(() => window.Motion.isEnabled() === false);
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains('motion-gsap')), false);

    await page.evaluate(() => { window.__test.getApp().showSummaryPanel = false; });
    await page.waitForFunction(() => !document.querySelector('.slide-panel-right.summary-panel').classList.contains('open'));
    const reducedFrames = await sampleFrames(page,
        'app.showSummaryPanel = true;',
        "document.querySelector('.slide-panel-right.summary-panel').style.transform || ''");
    assert.deepEqual(reducedFrames.filter(Boolean), [],
        `no GSAP tween should run, saw ${reducedFrames.join(' | ')}`);
    await page.waitForFunction(() => {
        const panel = document.querySelector('.slide-panel-right.summary-panel');
        return panel.classList.contains('open') && getComputedStyle(panel).transform === 'matrix(1, 0, 0, 1, 0, 0)';
    });

    console.log('GSAP motion layer: panels, modals, list rows, generation feedback and reduced motion passed.');
});
