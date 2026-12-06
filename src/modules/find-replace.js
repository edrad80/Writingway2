// Find and replace inside the open scene.
//
// The search runs over the scene's text, never over the project, and it is a
// literal search: what is typed is what is looked for, with optional case
// matching and whole-word matching. The replacements are written through
// app.saveScene(), so a replace lands in the database like any other edit.
//
// The matching itself is pure and lives here so it can be tested without a
// browser; the small remainder walks the editor's selection from match to match.
(function () {
    const optionText = value => String(value === undefined || value === null ? '' : value);

    /**
     * A literal string with the characters a regular expression would read.
     * @param {string} value
     * @returns {string}
     */
    function escapeRegExp(value) {
        return optionText(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }

    /**
     * The expression the find bar is looking with, or null when there is nothing
     * to look for.
     * @param {Object} [options] - query, matchCase, wholeWord
     * @returns {RegExp|null}
     */
    function matcher(options) {
        const query = optionText(options && options.query);
        if (!query) return null;
        let source = escapeRegExp(query);
        if (options && options.wholeWord) {
            // Only a query that starts or ends on a word character has a word
            // boundary to hold on to.
            if (/^\w/.test(query)) source = `\\b${source}`;
            if (/\w$/.test(query)) source = `${source}\\b`;
        }
        return new RegExp(source, options && options.matchCase ? 'g' : 'gi');
    }

    /**
     * Where every match sits in the text.
     * @param {string} text
     * @param {Object} [options] - query, matchCase, wholeWord
     * @returns {Array<{start: number, end: number}>}
     */
    function findMatches(text, options) {
        const source = optionText(text);
        const regex = matcher(options);
        if (!source || !regex) return [];
        const matches = [];
        let match;
        while ((match = regex.exec(source)) !== null) {
            matches.push({ start: match.index, end: match.index + match[0].length });
            // A search is a literal string, so it never matches nothing; the
            // guard only keeps a zero-length match from looping forever.
            if (!match[0].length) regex.lastIndex++;
        }
        return matches;
    }

    /**
     * Replace every match.
     * @returns {{text: string, count: number}}
     */
    function replaceAll(text, options, replacement) {
        const source = optionText(text);
        const value = optionText(replacement);
        const matches = findMatches(source, options);
        if (!matches.length) return { text: source, count: 0 };
        let result = '';
        let cursor = 0;
        for (const match of matches) {
            result += source.slice(cursor, match.start) + value;
            cursor = match.end;
        }
        return { text: result + source.slice(cursor), count: matches.length };
    }

    /**
     * Replace the first match at or after an index, wrapping to the start when
     * there is none after it.
     * @param {number} [fromIndex]
     * @returns {{text: string, start: number, end: number, count: number}|null}
     *  the new text, where the replacement now sits, and how many matches it
     *  started from, or null when there was no match to replace
     */
    function replaceOne(text, options, replacement, fromIndex) {
        const source = optionText(text);
        const value = optionText(replacement);
        const matches = findMatches(source, options);
        if (!matches.length) return null;
        const from = Number.isFinite(fromIndex) ? fromIndex : 0;
        const target = matches.find(match => match.start >= from) || matches[0];
        return {
            text: source.slice(0, target.start) + value + source.slice(target.end),
            start: target.start,
            end: target.start + value.length,
            count: matches.length
        };
    }

    const FindReplace = {
        escapeRegExp,
        matcher,
        findMatches,
        replaceAll,
        replaceOne,

        /** The find bar's settings for the open scene. */
        options(app) {
            return {
                query: app && app.findQuery,
                matchCase: !!(app && app.findMatchCase),
                wholeWord: !!(app && app.findWholeWord)
            };
        },

        /** Every match in the open scene. */
        matches(app) {
            return findMatches(app && app.currentScene ? app.currentScene.content : '', this.options(app));
        },

        /** The caret's place in the open scene, for a replace that steps forward. */
        caret(app) {
            const editor = document.querySelector('.editor-textarea');
            if (editor && editor.tagName === 'TEXTAREA' && Number.isFinite(editor.selectionStart)) {
                return editor.selectionStart;
            }
            return (app && app.currentScene ? optionText(app.currentScene.content).length : 0);
        },

        /** Say how many matches there are, without moving the caret. */
        count(app) {
            const total = this.matches(app).length;
            app.findActiveIndex = -1;
            app.findNotice = total ? `${total} ${total === 1 ? 'match' : 'matches'}` : 'No matches';
            return total;
        },

        /** Show or hide the find bar. */
        toggle(app) {
            app.showFindReplace = !app.showFindReplace;
            if (!app.showFindReplace) {
                app.findActiveIndex = -1;
                app.findNotice = '';
                return;
            }
            // Seed the search with the selection, the way an editor does.
            const editor = document.querySelector('.editor-textarea');
            if (editor && editor.tagName === 'TEXTAREA' && editor.selectionStart !== editor.selectionEnd) {
                const selected = editor.value.substring(editor.selectionStart, editor.selectionEnd);
                if (selected && !/[\n\r\t]/.test(selected)) app.findQuery = selected;
            }
            this.count(app);
            const focusQuery = () => document.getElementById('findQueryInput')?.focus();
            if (typeof app.$nextTick === 'function') app.$nextTick(focusQuery);
            else setTimeout(focusQuery, 0);
        },

        /** Select a match in the editor. */
        reveal(app, match) {
            const editor = document.querySelector('.editor-textarea');
            if (!editor || editor.tagName !== 'TEXTAREA') return;
            app.showRewriteBtn = false;
            editor.focus();
            editor.setSelectionRange(match.start, match.end);
        },

        /**
         * Move to the next match, or the previous one with a negative step.
         * @param {Object} app - Alpine app instance
         * @param {number} step - 1 for the next match, -1 for the previous
         * @returns {number} - How many matches there are
         */
        step(app, step) {
            const matches = this.matches(app);
            if (!matches.length) {
                app.findActiveIndex = -1;
                app.findNotice = 'No matches';
                return 0;
            }
            const total = matches.length;
            const current = Number.isInteger(app.findActiveIndex) ? app.findActiveIndex : -1;
            const next = current < 0
                ? (step > 0 ? 0 : total - 1)
                : ((current + step) % total + total) % total;
            app.findActiveIndex = next;
            app.findNotice = `${next + 1} of ${total}`;
            this.reveal(app, matches[next]);
            return total;
        },

        /**
         * Put new text in the open scene. The bar reports what it did before the
         * scene is saved, so the writer sees the result at once; the save follows.
         */
        setContent(app, text) {
            if (!app || !app.currentScene) return false;
            app.currentScene.content = text;
            return true;
        },

        /** Replace the match at the caret (or the one after it). */
        async replaceCurrent(app) {
            if (!app || !app.currentScene) return;
            const result = replaceOne(app.currentScene.content, this.options(app),
                app.findReplaceText, this.caret(app));
            if (!result) {
                app.findActiveIndex = -1;
                app.findNotice = 'No matches';
                return;
            }
            this.setContent(app, result.text);
            const matches = this.matches(app);
            const following = matches.findIndex(match => match.start >= result.end);
            app.findActiveIndex = following;
            if (following === -1) {
                app.findNotice = 'Replaced 1, no more matches';
            } else {
                app.findNotice = `Replaced 1, ${following + 1} of ${matches.length}`;
                this.reveal(app, matches[following]);
            }
            await app.saveScene();
        },

        /** Replace every match in the open scene. */
        async replaceAllMatches(app) {
            if (!app || !app.currentScene) return;
            const result = replaceAll(app.currentScene.content, this.options(app), app.findReplaceText);
            if (!result.count) {
                app.findActiveIndex = -1;
                app.findNotice = 'No matches';
                return;
            }
            this.setContent(app, result.text);
            app.findActiveIndex = -1;
            app.findNotice = `Replaced ${result.count} ${result.count === 1 ? 'match' : 'matches'}`;
            await app.saveScene();
        }
    };

    window.FindReplace = FindReplace;

    // Expose test helpers
    window.__test = window.__test || {};
    window.__test.FindReplace = FindReplace;
})();
