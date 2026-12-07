/**
 * Motion layer - short, subtle UI transitions built on GSAP.
 *
 * The interface is driven by declarative Alpine bindings (x-show, x-if, :class), so
 * instead of sprinkling animation calls through every component this module watches what
 * those bindings change and animates on top of the final state:
 *
 *   - inserted nodes:   modals (x-if) and newly rendered list rows
 *   - class flips:      .slide-panel-right.open (side panels), the error tone on a status
 *                       line, and the highlight flashed over prose the chapter just wrote
 *   - style flips:      x-show elements becoming visible (a step's status line, expandable
 *                       containers such as .chapter-scenes)
 *
 * The layer is optional by design. It stays inert when GSAP is missing, when the user asked
 * for reduced motion (prefers-reduced-motion: reduce) or when it is turned off at runtime with
 * window.Motion.setEnabled(false); in every one of those cases the app keeps its original CSS
 * behaviour. While it is active it puts `motion-gsap` on <html>, which hands the panel and
 * loading-screen transitions over to GSAP (see src/styles.css).
 */
(function () {
    'use strict';

    const PANEL_SELECTOR = '.slide-panel-right';
    const PANEL_PART_SELECTOR = '.slide-panel-header, .slide-panel-body';
    const MODAL_SELECTOR = '.modal-overlay, .modal-backdrop';
    const DIALOG_SELECTOR = '.modal, .modal-content';
    const ROW_SELECTORS = ['.chapter-item', '.scene-item', '.comp-entry'];
    const LIST_ROW_SELECTOR = ROW_SELECTORS.join(', ');
    const DIRECT_ROW_SELECTOR = ROW_SELECTORS.map(selector => `:scope > ${selector}`).join(', ');
    // A status line the app shows when a step starts or finishes: the scenes being
    // planned in the editor strip, and the same in the chapter panel. An error on
    // one of them arrives with a slide of its own.
    const PREVIEW_SELECTOR = '.chapter-scene-plan, .sheet-field-status';
    const ERROR_SELECTOR = '.chapter-scene-plan.scene-plan-error, .sheet-field-status.story-status-error';
    const EDITOR_CLASS = 'editor-textarea';
    const HIGHLIGHT_CLASS = 'has-generated-text';

    const ACTIVE_CLASS = 'motion-gsap';
    const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

    // Subtle and quick: no tween runs longer than a quarter of a second.
    const PANEL_IN = { duration: 0.24, ease: 'power3.out' };
    const PANEL_OUT = { duration: 0.2, ease: 'power2.in' };
    const PANEL_PARTS = { duration: 0.2, ease: 'power2.out', stagger: 0.04 };
    const PANEL_PARTS_OFFSET = 6;
    const MODAL_FADE = { duration: 0.16, ease: 'power2.out' };
    const DIALOG_IN = { duration: 0.2, ease: 'power2.out', offset: 10, scale: 0.98 };
    const ROW_IN = { duration: 0.18, ease: 'power2.out', offset: 6, step: 0.03, budget: 0.24 };
    const PREVIEW_IN = { duration: 0.18, ease: 'power2.out', offset: 4 };
    const ERROR_IN = { duration: 0.25, ease: 'power2.out', offset: 6 };
    const HIGHLIGHT_IN = { duration: 0.5, ease: 'power2.out' };

    // Tracks the state we last animated from, so unrelated attribute churn never replays a tween.
    let panelStates;
    let visibleStates;
    let revealStates;
    let highlightStates;
    let errorStates;
    let animatedRows;
    // How many rows of each kind the document last showed in a settled state. It is only as
    // fresh as the last quiet frame, so it is read as a lower bound: a list that just appeared
    // while the layer was busy still counts as appearing (see processRecords).
    let rowsOnScreen = [];

    const forgetStates = () => {
        panelStates = new WeakMap();
        visibleStates = new WeakMap();
        revealStates = new WeakMap();
        highlightStates = new WeakMap();
        errorStates = new WeakMap();
        animatedRows = new WeakSet();
    };
    forgetStates();

    let active = false;
    let switchedOff = false;

    const lib = () => (window.gsap && typeof window.gsap.to === 'function' ? window.gsap : null);

    const prefersReducedMotion = () => {
        try {
            return !!(window.matchMedia && window.matchMedia(REDUCED_MOTION_QUERY).matches);
        } catch (error) {
            return false;
        }
    };

    const isVisible = el => {
        if (!el.getClientRects().length) return false;
        const style = window.getComputedStyle(el);
        return style.display !== 'none' && style.visibility !== 'hidden';
    };

    /* ------------------------------------------------------------------ panels */

    const panelIn = el => {
        const g = lib();
        g.killTweensOf(el);
        g.fromTo(el, { xPercent: 100 }, {
            xPercent: 0,
            duration: PANEL_IN.duration,
            ease: PANEL_IN.ease,
            onComplete: () => g.set(el, { clearProps: 'transform' })
        });

        // The header and body trail the panel slightly so the panel reads as a single motion.
        const parts = el.querySelectorAll(PANEL_PART_SELECTOR);
        if (parts.length) {
            g.from(parts, {
                opacity: 0,
                y: PANEL_PARTS_OFFSET,
                duration: PANEL_PARTS.duration,
                ease: PANEL_PARTS.ease,
                stagger: PANEL_PARTS.stagger,
                clearProps: 'transform,opacity'
            });
        }
    };

    const panelOut = el => {
        const g = lib();
        g.killTweensOf(el);
        g.to(el, {
            xPercent: 100,
            duration: PANEL_OUT.duration,
            ease: PANEL_OUT.ease,
            onComplete: () => g.set(el, { clearProps: 'transform' })
        });
    };

    const syncPanel = el => {
        const open = el.classList.contains('open');
        const previous = panelStates.get(el);
        if (previous === open) return;
        panelStates.set(el, open);
        if (open) {
            panelIn(el);
        } else if (previous === true) {
            panelOut(el);
        }
    };

    /* ------------------------------------------------------------------ overlays */

    const modalIn = el => {
        const g = lib();
        g.fromTo(el, { opacity: 0 }, {
            opacity: 1,
            duration: MODAL_FADE.duration,
            ease: MODAL_FADE.ease,
            clearProps: 'opacity'
        });

        const dialog = el.querySelector(DIALOG_SELECTOR);
        if (dialog) {
            g.from(dialog, {
                opacity: 0,
                y: DIALOG_IN.offset,
                scale: DIALOG_IN.scale,
                duration: DIALOG_IN.duration,
                ease: DIALOG_IN.ease,
                clearProps: 'transform,opacity'
            });
        }
    };

    const previewIn = el => {
        lib().from(el, {
            opacity: 0,
            y: PREVIEW_IN.offset,
            duration: PREVIEW_IN.duration,
            ease: PREVIEW_IN.ease,
            clearProps: 'transform,opacity'
        });
    };

    const errorIn = el => {
        lib().fromTo(el, { opacity: 0, x: -ERROR_IN.offset }, {
            opacity: 1,
            x: 0,
            duration: ERROR_IN.duration,
            ease: ERROR_IN.ease,
            clearProps: 'transform,opacity'
        });
    };

    const highlightIn = el => {
        lib().fromTo(el, { boxShadow: '0 0 0 3px rgba(74, 158, 255, 0.45)' }, {
            boxShadow: '0 0 0 0 rgba(74, 158, 255, 0)',
            duration: HIGHLIGHT_IN.duration,
            ease: HIGHLIGHT_IN.ease,
            clearProps: 'boxShadow'
        });
    };

    /* ------------------------------------------------------------------ list rows */

    // Rows of each kind that the document is showing right now.
    const countRows = () => ROW_SELECTORS.map(selector => document.querySelectorAll(selector).length);

    let rowsDirty = false;
    let rowCountScheduled = false;

    // These counts are only taken on a frame that saw no mutations at all, so they describe a
    // settled list: never the half-rendered state Alpine passes through while it rebuilds a list
    // across several steps. A list that is animated on and off without ever going quiet - a run
    // of entrances with no gap - keeps this stale, which is why it is a lower bound rather than
    // the only answer (see how `appearing` is decided in processRecords).
    const scheduleRowCount = () => {
        rowsDirty = true;
        if (rowCountScheduled) return;
        rowCountScheduled = true;
        const check = () => {
            if (rowsDirty) {
                // More mutations landed since the last check, so the DOM is still moving.
                rowsDirty = false;
                requestAnimationFrame(check);
                return;
            }
            rowCountScheduled = false;
            rowsOnScreen = countRows();
        };
        requestAnimationFrame(check);
    };

    // List rows carry `transition: all` for their hover states. Left in place, that transition
    // re-interpolates every value GSAP writes and then keeps easing after the tween is done, so
    // it is suspended for the length of the entrance and handed back afterwards. The counter
    // keeps the suspension in place when a second entrance starts before the first one is
    // interrupted.
    const suspensions = new WeakMap();

    const suspendTransitions = targets => {
        targets.forEach(el => {
            suspensions.set(el, (suspensions.get(el) || 0) + 1);
            el.style.transition = 'none';
        });
        return () => targets.forEach(el => {
            const remaining = (suspensions.get(el) || 1) - 1;
            if (remaining > 0) {
                suspensions.set(el, remaining);
                return;
            }
            suspensions.delete(el);
            el.style.removeProperty('transition');
        });
    };

    const staggerRows = (rows, { force = false, appearing = true } = {}) => {
        const g = lib();
        const visible = Array.from(rows).filter(isVisible);
        if (!g || !visible.length) return;
        // A list that is only being re-rendered while it is already on screen (adding one scene
        // rebuilds every row of that chapter) must not replay the entrance, or all of its rows
        // flash. Only a list that was empty before this batch counts as appearing.
        if (!force && !appearing) return;
        const step = Math.min(ROW_IN.step, ROW_IN.budget / visible.length);
        const restoreTransitions = suspendTransitions(visible);
        g.from(visible, {
            opacity: 0,
            y: ROW_IN.offset,
            duration: ROW_IN.duration,
            ease: ROW_IN.ease,
            stagger: step,
            overwrite: 'auto',
            clearProps: 'transform,opacity',
            onComplete: restoreTransitions,
            onInterrupt: restoreTransitions
        });
    };

    // Moving an existing row (x-for sorting or filtering) shows up as the same node being
    // re-inserted. That is a move rather than an entrance, so the node is remembered and its
    // second appearance is ignored.
    const collectRow = (el, bucket) => {
        if (animatedRows.has(el)) return;
        animatedRows.add(el);
        const parent = el.parentElement;
        if (!parent) return;
        if (!bucket.has(parent)) bucket.set(parent, []);
        bucket.get(parent).push(el);
    };

    const collectAdded = (node, bucket) => {
        if (node.nodeType !== 1) return;
        if (node.matches(MODAL_SELECTOR)) {
            modalIn(node);
            return;
        }
        if (node.matches(LIST_ROW_SELECTOR)) collectRow(node, bucket);
        node.querySelectorAll(LIST_ROW_SELECTOR).forEach(row => collectRow(row, bucket));
    };

    /* ------------------------------------------------------------------ mutation handling */

    // True on the flip from hidden (or never seen) to visible. Used for elements that are
    // animated every time they appear: modals, the generation preview and the error notice.
    const appeared = el => {
        const visible = isVisible(el);
        const previous = visibleStates.get(el);
        visibleStates.set(el, visible);
        return visible && previous !== true;
    };

    // Stricter variant for "a container just revealed its rows": the element has to have been
    // seen hidden first, and it has to have held rows while it was hidden - a container that was
    // hidden while empty is one the app has just built, which Alpine passes through on the way to
    // re-rendering a list that is already on screen.
    const revealedFromHidden = el => {
        const visible = isVisible(el);
        const rows = el.querySelectorAll(DIRECT_ROW_SELECTOR).length;
        const previous = revealStates.get(el);
        revealStates.set(el, { visible, rows });
        return visible && !!previous && previous.visible === false && previous.rows > 0;
    };

    const syncHighlight = el => {
        const on = el.classList.contains(HIGHLIGHT_CLASS);
        const previous = highlightStates.get(el);
        if (previous === on) return;
        highlightStates.set(el, on);
        if (on) highlightIn(el);
    };

    // True on the flip into the error tone. A step's status line keeps the same node
    // from start to finish, so the error is a class on it rather than a second
    // element; it is also what an error line carries the moment it first appears.
    const syncError = el => {
        const on = el.matches(ERROR_SELECTOR);
        const previous = errorStates.get(el);
        if (previous === on) return false;
        errorStates.set(el, on);
        return on;
    };

    const handleAttribute = (record, filled) => {
        const el = record.target;
        if (record.attributeName === 'class') {
            if (el.matches(PANEL_SELECTOR)) syncPanel(el);
            else if (el.classList.contains(EDITOR_CLASS)) syncHighlight(el);
            else if (syncError(el)) errorIn(el);
            return;
        }

        if (el.matches(MODAL_SELECTOR)) {
            if (appeared(el)) modalIn(el);
        } else if (el.matches(PREVIEW_SELECTOR)) {
            if (appeared(el)) {
                if (syncError(el)) errorIn(el);
                else if (!el.matches(ERROR_SELECTOR)) previewIn(el);
            }
        } else {
            const revealed = revealedFromHidden(el);
            // A container that just received rows inside it is being re-rendered, not opened.
            if (revealed && !filled.has(el)) {
                const rows = el.querySelectorAll(DIRECT_ROW_SELECTOR);
                if (rows.length) staggerRows(rows, { force: true });
            }
        }
    };

    const processRecords = records => {
        const addedRows = new Map();
        const attributeRecords = [];
        records.forEach(record => {
            if (record.type === 'childList') {
                record.addedNodes.forEach(node => collectAdded(node, addedRows));
            } else if (record.attributeName) {
                attributeRecords.push(record);
            }
        });
        // Attribute records are handled once the whole batch has been read, so a container that
        // received fresh rows in the same batch is not mistaken for a list the reader opened.
        attributeRecords.forEach(record => handleAttribute(record, addedRows));
        addedRows.forEach(rows => {
            const kind = ROW_SELECTORS.findIndex(selector => rows[0].matches(selector));
            if (kind === -1) {
                staggerRows(rows, { appearing: true });
                return;
            }
            // Whether this list had rows of its kind on screen before the batch. The settled
            // count is the answer when the layer has seen a quiet frame; when it has not - a run
            // of entrances with no gap between them - that count is stale, and the rows of this
            // kind that are already rendered and are not part of this batch are the floor.
            const rendered = document.querySelectorAll(ROW_SELECTORS[kind]).length - rows.length;
            const present = Math.max(rowsOnScreen[kind] || 0, rendered);
            staggerRows(rows, { appearing: !present });
        });
    };

    /* ------------------------------------------------------------------ lifecycle */

    const applyState = () => {
        const wasActive = active;
        active = !switchedOff && !!lib() && !prefersReducedMotion();
        // While the layer is off nothing observes the DOM, so any state we kept would be stale
        // by the time it comes back.
        if (wasActive && !active) forgetStates();
        document.documentElement.classList.toggle(ACTIVE_CLASS, active);
        return active;
    };

    const observe = () => {
        if (!window.MutationObserver || !document.body) return;
        new MutationObserver(records => {
            if (!active) return;
            scheduleRowCount();
            try {
                processRecords(records);
            } catch (error) {
                console.warn('Motion update skipped:', error);
            }
        }).observe(document.body, {
            subtree: true,
            childList: true,
            attributes: true,
            attributeFilter: ['class', 'style']
        });
    };

    const watchReducedMotion = () => {
        if (!window.matchMedia) return;
        const query = window.matchMedia(REDUCED_MOTION_QUERY);
        const onChange = () => applyState();
        if (typeof query.addEventListener === 'function') query.addEventListener('change', onChange);
        else if (typeof query.addListener === 'function') query.addListener(onChange);
    };

    window.Motion = {
        isEnabled: () => active,
        setEnabled: on => {
            switchedOff = !on;
            return applyState();
        },
        // Returns false when the caller should fall back to its own fade.
        hideLoadingScreen: el => {
            const g = lib();
            if (!el || !active || !g) return false;
            g.to(el, {
                opacity: 0,
                duration: 0.3,
                ease: 'power2.out',
                onComplete: () => { el.style.display = 'none'; }
            });
            return true;
        }
    };

    watchReducedMotion();
    applyState();
    observe();
})();
