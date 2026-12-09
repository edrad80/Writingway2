/**
 * Editor Module
 * Handles text editing functionality including selection, rewriting, special characters, and auto-replacement
 */

(function () {
    const rewrites = new WeakMap();

    // The named rewrite styles offered in the modal, and the instruction an empty
    // custom one falls back to. Both are the app's own wording, so they live in
    // src/modules/instructions.js with the rest of it; they are read when they are
    // asked for, so the two files can load in either order.
    const presetList = () => (window.Instructions || {}).REWRITE_PRESETS || [];
    const defaultInstruction = () => (window.Instructions || {}).REWRITE_DEFAULT || '';

    // A note from the draft feedback panel carries the instruction its rewrite is
    // asked for in, and the modal's own instruction box is where it goes so the
    // writer reads and can change it. What the writer's own choice was is held aside
    // for as long as that modal is open: a note is a one-off, and the next selection
    // rewrite starts from the writer's own style, saved prompt and instruction
    // rather than from the note's words.
    function holdRewriteChoice(app) {
        if (app.rewriteHeldChoice) return;
        app.rewriteHeldChoice = {
            presetId: app.rewritePresetId,
            instruction: app.rewriteCustomInstruction,
            savedPromptId: app.selectedRewritePromptId
        };
    }

    function releaseRewriteChoice(app) {
        const held = app.rewriteHeldChoice;
        if (!held) return;
        app.rewritePresetId = held.presetId;
        app.rewriteCustomInstruction = held.instruction;
        app.selectedRewritePromptId = held.savedPromptId;
        app.rewriteHeldChoice = null;
    }

    // Roughly how many tokens a whole passage needs: the model answers near the
    // length of the original, so the app-wide setting (about a paragraph) would
    // cut a longer selection short. Four tokens per word leaves room to spare.
    const REWRITE_TOKEN_CEILING = 8000;
    function rewriteTokenRoom(text) {
        const words = String(text || '').trim().split(/\s+/).filter(Boolean).length;
        return Math.min(REWRITE_TOKEN_CEILING, Math.max(300, words * 4));
    }

    // The story bible as a rewrite carries it: the cast, the world and the plan of
    // the chapter the passage sits in. A rewrite has to keep the names and facts
    // the story has settled, so it goes to the model with them. The block is built
    // by src/modules/story-bible.js, which reads the project's compendium.
    async function bibleFor(app) {
        if (!window.StoryBible || typeof window.StoryBible.promptText !== 'function') return '';
        try {
            return await window.StoryBible.promptText(app);
        } catch (error) {
            return '';
        }
    }

    // The facts the passage's chapter has already settled: its times, days, counts
    // and distances. A rewrite has to keep to them as much as the story bible does,
    // and a passage rewritten without them is where a number that is already on the
    // page is easiest to lose. The block is built by src/modules/settled-facts.js.
    function factsFor(app) {
        try {
            return window.SettledFacts && typeof window.SettledFacts.factsOf === 'function'
                ? window.SettledFacts.factsOf(app)
                : '';
        } catch (error) {
            return '';
        }
    }

    // A word-level diff of what the model changed, so the author can read the
    // rewrite before accepting it. Each token is a word with the whitespace that
    // follows it, so the passage can be rebuilt exactly as it was.
    const DIFF_TOKEN_LIMIT = 800;
    function tokenizeForDiff(text) {
        return (String(text === undefined || text === null ? '' : text).match(/\S+\s*/g) || [])
            .map(token => ({ word: token.trim(), text: token }));
    }

    /**
     * The runs that turn the original text into the rewritten one.
     * @param {string} original
     * @param {string} rewritten
     * @returns {Array<{type: string, text: string}>|null} - 'same', 'add' and
     *  'del' runs, or null when a side is too long to diff
     */
    function diffWords(original, rewritten) {
        const from = tokenizeForDiff(original);
        const to = tokenizeForDiff(rewritten);
        if (!from.length && !to.length) return [];
        if (from.length > DIFF_TOKEN_LIMIT || to.length > DIFF_TOKEN_LIMIT) return null;

        // Longest common subsequence, read back as a walk from the start.
        const width = to.length + 1;
        const lengths = new Int32Array((from.length + 1) * width);
        for (let i = from.length - 1; i >= 0; i--) {
            for (let j = to.length - 1; j >= 0; j--) {
                lengths[i * width + j] = from[i].word === to[j].word
                    ? lengths[(i + 1) * width + j + 1] + 1
                    : Math.max(lengths[(i + 1) * width + j], lengths[i * width + j + 1]);
            }
        }

        const runs = [];
        const push = (type, text) => {
            const last = runs[runs.length - 1];
            if (last && last.type === type) last.text += text;
            else runs.push({ type, text });
        };
        let i = 0;
        let j = 0;
        while (i < from.length && j < to.length) {
            if (from[i].word === to[j].word) {
                push('same', from[i].text);
                i++;
                j++;
            } else if (lengths[(i + 1) * width + j] >= lengths[i * width + j + 1]) {
                push('del', from[i].text);
                i++;
            } else {
                push('add', to[j].text);
                j++;
            }
        }
        while (i < from.length) push('del', from[i++].text);
        while (j < to.length) push('add', to[j++].text);
        return runs;
    }

    /**
     * The instruction the modal is asking for: a saved prompt wins over the
     * style, and an empty custom instruction falls back to the default.
     * @param {Object} app - Alpine app instance
     * @returns {string}
     */
    function resolveRewriteInstruction(app) {
        const saved = (app?.prompts || []).find(p => p.id === app.selectedRewritePromptId);
        const savedText = String(saved?.content || '').trim();
        if (savedText) return savedText;
        if (app?.rewritePresetId === 'custom') {
            return String(app.rewriteCustomInstruction || '').trim() || defaultInstruction();
        }
        const preset = presetList().find(p => p.id === app?.rewritePresetId);
        return preset ? preset.instruction : defaultInstruction();
    }

    const Editor = {
        /**
         * Count words in text (strips HTML tags)
         * @param {string} text - Text to count words in
         * @returns {number} Word count
         */
        countWords(text) {
            if (!text) return 0;
            // Strip HTML tags for word counting
            const plainText = text.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ');
            return plainText.trim().split(/\s+/).filter(word => word.length > 0).length;
        },

        /**
         * Insert special character at cursor position in editor
         * @param {Object} app - Alpine app instance
         * @param {string} char - Character to insert
         */
        insertSpecialChar(app, char) {
            if (!app.currentScene) return;
            const textarea = document.querySelector('.editor-textarea');
            if (!textarea) return;

            const start = textarea.selectionStart;
            const end = textarea.selectionEnd;
            const text = app.currentScene.content || '';

            app.currentScene.content = text.substring(0, start) + char + text.substring(end);
            app.showSpecialChars = false;
            app.onEditorChange();

            app.$nextTick(() => {
                textarea.focus();
                const newPos = start + char.length;
                textarea.setSelectionRange(newPos, newPos);
            });
        },

        /**
         * Handle auto-replacement of -- to em dash
         * @param {Object} app - Alpine app instance
         * @param {Event} event - Input event
         */
        handleAutoReplace(app, event) {
            if (!app.currentScene || !app.currentScene.content) return;

            const textarea = event.target;
            const cursorPos = textarea.selectionStart;
            const text = app.currentScene.content;

            // Check if we just typed a second hyphen
            if (text.substring(cursorPos - 2, cursorPos) === '--') {
                // Replace -- with em dash
                app.currentScene.content = text.substring(0, cursorPos - 2) + '—' + text.substring(cursorPos);

                app.$nextTick(() => {
                    const newPos = cursorPos - 1; // Move cursor after the em dash
                    textarea.setSelectionRange(newPos, newPos);
                });
            }
        },

        /**
         * Compute selection coordinates inside a textarea by mirroring styles into a hidden div
         * @param {HTMLTextAreaElement} textarea - The textarea element
         * @param {number} selectionIndex - Selection position
         * @returns {Object|null} Coordinates {left, top, height, right} or null
         */
        getTextareaSelectionCoords(textarea, selectionIndex) {
            try {
                const rect = textarea.getBoundingClientRect();

                // Don't show button if textarea is not visible
                if (rect.width === 0 || rect.height === 0) {
                    return null;
                }

                // Create mirror div placed at the textarea's position
                const div = document.createElement('div');
                const style = window.getComputedStyle(textarea);
                // Copy relevant textarea styles
                div.style.position = 'absolute';
                div.style.visibility = 'hidden';
                div.style.whiteSpace = 'pre-wrap';
                div.style.wordWrap = 'break-word';
                div.style.overflow = 'hidden';
                div.style.boxSizing = 'border-box';
                div.style.width = rect.width + 'px';
                div.style.left = rect.left + window.scrollX + 'px';
                div.style.top = rect.top + window.scrollY + 'px';
                div.style.font = style.font || `${style.fontSize} ${style.fontFamily}`;
                div.style.fontSize = style.fontSize;
                div.style.lineHeight = style.lineHeight;
                div.style.padding = style.padding;
                div.style.border = style.border;
                div.style.letterSpacing = style.letterSpacing;
                div.style.whiteSpace = 'pre-wrap';

                const text = textarea.value.substring(0, selectionIndex);
                // Replace trailing spaces with nbsp so measurement matches
                const safe = text.replace(/\n$/g, '\n\u200b');
                div.textContent = safe;

                const span = document.createElement('span');
                span.textContent = textarea.value.substring(selectionIndex, selectionIndex + 1) || '\u200b';
                div.appendChild(span);

                document.body.appendChild(div);
                const spanRect = span.getBoundingClientRect();
                const coords = { left: spanRect.left, top: spanRect.top, height: spanRect.height, right: spanRect.right };
                document.body.removeChild(div);

                return coords;
            } catch (e) {
                return null;
            }
        },

        /**
         * Handle clicks on the floating Rewrite button: open modal with selected text
         * @param {Object} app - Alpine app instance
         */
        async handleRewriteButtonClick(app) {
            try {
                // For textarea, use stored selection indices
                const editor = document.querySelector('.editor-textarea');
                if (editor && editor.tagName === 'TEXTAREA') {
                    app.rewriteOriginalText = app.selectedTextForRewrite || '';
                    // Keep the selection indices for later replacement
                } else {
                    // Fallback for contenteditable (if ever used)
                    const selection = window.getSelection();
                    if (selection && selection.rangeCount > 0) {
                        app.rewriteSelectionRange = selection.getRangeAt(0).cloneRange();
                        app.rewriteOriginalText = selection.toString();
                    } else {
                        app.rewriteOriginalText = app.selectedTextForRewrite || '';
                        app.rewriteSelectionRange = null;
                    }
                }
                await this.openRewrite(app);
            } catch (e) {
                console.error('handleRewriteButtonClick error', e);
            }
        },

        /**
         * Open the rewrite modal on a passage: the words the writer selected, or a
         * passage the app found for them, which is how a note from the draft feedback
         * panel is answered (see DraftFeedback.fix in src/modules/draft-feedback.js).
         * The caller sets the passage and, when it has one, what to ask for.
         * @param {Object} app - Alpine app instance
         * @param {{ instruction?: string }} [options] - The note's own instruction,
         *  which stands in the modal's instruction box until the writer changes it
         * @returns {Promise<boolean>} - Whether the modal opened
         */
        async openRewrite(app, options = {}) {
            if (!app || !app.currentScene || !String(app.rewriteOriginalText || '').trim()) return false;
            const note = String((options || {}).instruction || '').trim();
            if (note) {
                holdRewriteChoice(app);
                // A saved prompt wins over the style and the instruction box, so the
                // note's instruction is what is asked for rather than what the writer
                // last picked. Both are given back when the modal closes.
                app.selectedRewritePromptId = null;
                app.rewritePresetId = 'custom';
                app.rewriteCustomInstruction = note;
            } else {
                releaseRewriteChoice(app);
            }
            app.rewriteScene = app.currentScene;
            app.rewriteSourceContent = app.currentScene.content;
            app.rewriteOutput = '';
            app.rewriteDiff = null;
            app.showRewriteDiff = false;
            app.rewritePromptPreview = '';
            app.showRewritePromptPreview = false;
            app.rewriteInProgress = false;
            // The passage is read with the story: the rewrite has to keep the
            // names and facts the story has settled, serve the plan of the
            // chapter it sits in, and keep the times, days and counts that
            // chapter's own prose has already given. It is read before the modal
            // opens, so the prompt behind the "Prompt" button is the one that
            // will be sent. See src/modules/story-bible.js and
            // src/modules/settled-facts.js.
            app.rewriteBibleText = await bibleFor(app);
            app.rewriteFactsText = factsFor(app);
            app.showRewriteModal = true;
            app.showRewriteBtn = false;
            // Have the exact prompt ready behind the "Prompt" button.
            this.buildRewritePrompt(app);
            return true;
        },

        /**
         * Build the prompt for rewriting selected text. The story bible leads it:
         * the passage is rewritten in the story's own terms, and the instruction
         * and the passage follow it. The facts the chapter has settled follow the
         * bible, so the passage keeps the hours and counts already on the page.
         * @param {Object} app - Alpine app instance
         * @returns {string} The rewrite prompt
         */
        buildRewritePrompt(app) {
            try {
                const bible = String(app.rewriteBibleText || '').trim();
                const facts = String(app.rewriteFactsText || '').trim();
                const prompt = (bible ? `${bible}\n\n` : '') + (facts ? `${facts}\n\n` : '') +
                    resolveRewriteInstruction(app) +
                    '\n\nORIGINAL TEXT:\n' + app.rewriteOriginalText + '\n\nREWRITTEN TEXT:';
                app.rewritePromptPreview = prompt;
                return prompt;
            } catch (e) {
                console.error('buildRewritePrompt error', e);
                return 'Rewrite the following text:\n\n' + app.rewriteOriginalText;
            }
        },

        /**
         * Perform the rewrite operation using AI
         * @param {Object} app - Alpine app instance
         */
        async performRewrite(app) {
            if (!app.rewriteOriginalText || app.rewriteInProgress || app.currentScene !== app.rewriteScene) return;
            const key = app.instanceKey || app;
            const controller = new AbortController();
            rewrites.set(key, controller);
            app.rewriteOutput = '';
            app.rewriteDiff = null;
            app.showRewriteDiff = false;
            app.rewriteInProgress = true;
            try {
                const result = await window.Generation.streamGeneration(this.buildRewritePrompt(app), token => {
                    controller.signal.throwIfAborted();
                    if (app.currentScene !== app.rewriteScene) controller.abort();
                    controller.signal.throwIfAborted();
                    app.rewriteOutput += token;
                }, app, {
                    signal: controller.signal,
                    task: 'writing',
                    // A whole passage needs more room than the app-wide setting.
                    maxTokens: rewriteTokenRoom(app.rewriteOriginalText)
                });
                if (!controller.signal.aborted) {
                    app.rewriteDiff = diffWords(app.rewriteOriginalText, app.rewriteOutput);
                    if (['length', 'MAX_TOKENS'].includes(result?.finishReason)) {
                        alert('The response reached Max Length and may be incomplete.');
                    }
                }
            } catch (error) {
                if (!controller.signal.aborted) {
                    app.rewriteOutput = '';
                    alert('Rewrite failed: ' + error.message);
                }
            } finally {
                if (rewrites.get(key) === controller) {
                    rewrites.delete(key);
                    app.rewriteInProgress = false;
                }
            }
        },

        /**
         * Accept the rewritten text and replace the original
         * @param {Object} app - Alpine app instance
         */
        async acceptRewrite(app) {
            try {
                if (!app.currentScene || !app.rewriteOutput || app.rewriteInProgress) return;
                if (app.currentScene !== app.rewriteScene || app.currentScene.content !== app.rewriteSourceContent) {
                    alert('The scene changed. Select the passage again to start a new rewrite.');
                    return;
                }

                const editor = document.querySelector('.editor-textarea');
                if (editor && editor.tagName === 'TEXTAREA') {
                    // Replace text in textarea using stored selection indices
                    if (app.rewriteTextareaStart !== null && app.rewriteTextareaEnd !== null) {
                        const from = app.rewriteTextareaStart;
                        const before = app.currentScene.content.substring(0, from);
                        const after = app.currentScene.content.substring(app.rewriteTextareaEnd);
                        const accepted = app.rewriteOutput;
                        app.currentScene.content = before + accepted + after;

                        // Save the scene
                        await app.saveScene();

                        // Leave the accepted words selected, so the author sees
                        // what landed and can keep editing from there.
                        const to = from + accepted.length;
                        const showAccepted = () => {
                            const area = document.querySelector('.editor-textarea');
                            if (!area || area.tagName !== 'TEXTAREA') return;
                            if (app.currentScene.content.substring(from, to) !== accepted) return;
                            area.focus();
                            area.setSelectionRange(from, to);
                        };
                        if (typeof app.$nextTick === 'function') app.$nextTick(showAccepted);
                        else setTimeout(showAccepted, 0);
                    }
                } else if (app.rewriteSelectionRange) {
                    // Fallback for contenteditable (if ever used)
                    const contentEditor = document.querySelector('.editor-textarea[contenteditable="true"]');
                    if (contentEditor) {
                        // Delete the selected content and insert the new text
                        app.rewriteSelectionRange.deleteContents();
                        const textNode = document.createTextNode(app.rewriteOutput);
                        app.rewriteSelectionRange.insertNode(textNode);

                        // Trigger the input event to save the change
                        const event = new Event('input', { bubbles: true });
                        contentEditor.dispatchEvent(event);
                    }
                }

                app.showRewriteModal = false;
                app.rewriteOriginalText = '';
                app.rewriteOutput = '';
                app.rewriteDiff = null;
                app.rewritePromptPreview = '';
                app.showRewritePromptPreview = false;
                app.rewriteScene = null;
                app.rewriteSourceContent = null;
                app.rewriteSelectionRange = null;
                app.rewriteTextareaStart = null;
                app.rewriteTextareaEnd = null;
                releaseRewriteChoice(app);
            } catch (e) {
                console.error('acceptRewrite error', e);
            }
        },

        /**
         * Retry the rewrite operation
         * @param {Object} app - Alpine app instance
         */
        retryRewrite(app) {
            app.rewriteOutput = '';
            app.rewriteDiff = null;
            this.performRewrite(app);
        },

        /**
         * Discard the rewrite and close the modal
         * @param {Object} app - Alpine app instance
         */
        discardRewrite(app) {
            const key = app.instanceKey || app;
            rewrites.get(key)?.abort();
            rewrites.delete(key);
            app.rewriteInProgress = false;
            app.rewriteScene = null;
            app.rewriteSourceContent = null;
            app.rewriteSelectionRange = null;
            app.showRewriteModal = false;
            app.showRewritePromptPreview = false;
            app.selectedRewritePromptId = null;
            app.rewriteOriginalText = '';
            app.rewriteOutput = '';
            app.rewriteDiff = null;
            app.rewritePromptPreview = '';
            app.rewriteTextareaStart = null;
            app.rewriteTextareaEnd = null;
            releaseRewriteChoice(app);
        }
    };

    // Expose the named styles and the diff for callers and tests. The wording is
    // read from src/modules/instructions.js each time it is asked for.
    Object.defineProperty(Editor, 'REWRITE_PRESETS', { get: presetList, enumerable: true });
    Object.defineProperty(Editor, 'REWRITE_DEFAULT_INSTRUCTION', {
        get: defaultInstruction, enumerable: true
    });
    Editor.rewriteTokenRoom = rewriteTokenRoom;
    Editor.diffWords = diffWords;
    Editor.resolveRewriteInstruction = resolveRewriteInstruction;

    // Expose globally for Alpine.js
    window.Editor = Editor;
})();
