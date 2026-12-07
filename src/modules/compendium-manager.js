// Compendium Manager Module
// Handles all compendium-level operations: categories, entries, tags, images, ordering
(function () {
    // Result line shown in the compendium panel after a CSV import or export
    let csvNoticeTimer = null;

    function csvFileName(projectName, suffix) {
        const base = String(projectName || 'project').replace(/[\\/:*?"<>|]+/g, '-').trim() || 'project';
        return `${base} ${suffix}.csv`;
    }

    // The two sheets the panel can export. Resolved per call, because this module
    // loads before the CSV module it reads the column sets from.
    function sheetExports() {
        const csv = window.CompendiumCsv || {};
        return {
            characters: {
                categories: [csv.DEFAULT_CATEGORY || 'characters'],
                suffix: 'characters',
                singular: 'character',
                plural: 'characters',
                empty: 'No character entries to export yet'
            },
            world: {
                categories: csv.WORLD_CATEGORIES || ['places', 'items', 'lore'],
                suffix: 'worldbuilding',
                singular: 'worldbuilding entry',
                plural: 'worldbuilding entries',
                empty: 'No worldbuilding entries to export yet'
            }
        };
    }

    // Each Main Menu entry opens a page of its own: the story notes, the
    // characters, the worldbuilding and the outline. The characters and the
    // worldbuilding pages carry the entry lists; the notes and the outline are
    // the page alone.
    const PANEL_MODES = {
        story: {
            label: 'Story Bible',
            hash: '#story-bible',
            // The page itself is the notes. Notes an import filed as synopsis
            // entries are the writer's own, so the page lists them when the
            // project holds any and shows nothing but the notes when it does not.
            categories: ['synopsis'],
            what: 'The notes every prompt carries: the braindump, the synopsis, the genre and the style.'
        },
        // The mode key stays 'cast' from when the page was called the Cast; the
        // page itself, its address and the Main Menu entry all read Characters.
        cast: {
            label: 'Characters',
            hash: '#characters',
            categories: ['characters'],
            what: 'The people this story has settled, and what each of them wants.'
        },
        worldbuilding: {
            label: 'Worldbuilding',
            hash: '#worldbuilding',
            categories: ['places', 'items', 'lore'],
            what: 'Every place, item and piece of lore this story has settled.'
        },
        outline: {
            label: 'Outline',
            hash: '#outline',
            categories: [],
            what: 'The chapters of the book as the outline holds them. Every chapter\'s text is editable here.'
        }
    };

    // An unknown mode falls back to the story notes.
    function panelMode(mode) {
        return Object.prototype.hasOwnProperty.call(PANEL_MODES, mode) ? mode : 'story';
    }

    /**
     * The page address asks for, by its hash.
     * @param {string} [hash] - The address to read, the window's by default
     * @returns {string|null} - 'story', 'cast', 'worldbuilding', 'outline', or null
     */
    function pageModeFromAddress(hash) {
        const wanted = String(hash === undefined ? window.location.hash : hash || '').toLowerCase();
        if (!wanted) return null;
        return Object.keys(PANEL_MODES).find(key => PANEL_MODES[key].hash === wanted) || null;
    }

    const CompendiumManager = {
        /**
         * Check if the current compendium entry has unsaved changes
         * Compares current entry to the original snapshot
         * @param {Object} app - Alpine app instance
         * @returns {boolean} - True if entry has unsaved changes
         */
        isCompendiumDirty(app) {
            if (!app.currentCompEntry || !app.compendiumOriginalEntry) return false;
            const curr = app.currentCompEntry;
            const orig = app.compendiumOriginalEntry;
            // Compare editable fields
            if (curr.title !== orig.title) return true;
            if (curr.body !== orig.body) return true;
            if (curr.imageUrl !== orig.imageUrl) return true;
            if (Boolean(curr.alwaysInContext) !== Boolean(orig.alwaysInContext)) return true;
            // Compare the per-column sheet fields
            const currFields = curr.fields || {};
            const origFields = orig.fields || {};
            for (const name of new Set([...Object.keys(currFields), ...Object.keys(origFields)])) {
                if (String(currFields[name] || '') !== String(origFields[name] || '')) return true;
            }
            // Compare tags arrays
            const currTags = curr.tags || [];
            const origTags = orig.tags || [];
            if (currTags.length !== origTags.length) return true;
            for (let i = 0; i < currTags.length; i++) {
                if (currTags[i] !== origTags[i]) return true;
            }
            return false;
        },

        /**
         * Update the compendiumDirty flag based on current state
         * Called whenever editable fields change
         * @param {Object} app - Alpine app instance
         */
        updateCompendiumDirtyFlag(app) {
            app.compendiumDirty = this.isCompendiumDirty(app);
        },

        /**
         * Store a snapshot of the entry for dirty comparison
         * Called when loading/saving an entry
         * @param {Object} app - Alpine app instance
         */
        storeCompendiumOriginal(app) {
            if (app.currentCompEntry) {
                app.compendiumOriginalEntry = JSON.parse(JSON.stringify(app.currentCompEntry));
            } else {
                app.compendiumOriginalEntry = null;
            }
            app.compendiumDirty = false;
        },

        /**
         * Guard wrapper: checks for unsaved changes before executing an action
         * If dirty, shows confirmation modal and stores pending action
         * @param {Object} app - Alpine app instance
         * @param {Object} action - The pending action { type, ... }
         * @param {Function} proceed - Function to execute if not dirty or user confirms
         */
        guardCompendiumAction(app, action, proceed) {
            if (app.compendiumDirty) {
                app.pendingCompendiumAction = action;
                app.showCompendiumUnsavedModal = true;
            } else {
                proceed();
            }
        },

        /**
         * Execute the pending compendium action after save/discard
         * @param {Object} app - Alpine app instance
         */
        async executePendingCompendiumAction(app) {
            const action = app.pendingCompendiumAction;
            app.pendingCompendiumAction = null;
            app.showCompendiumUnsavedModal = false;

            if (!action) return;

            switch (action.type) {
                case 'select':
                    await this._doSelectCompendiumEntry(app, action.id);
                    break;
                case 'close':
                    this._doCloseCompendium(app);
                    break;
                case 'category':
                    await this._doLoadCompendiumCategory(app, action.category);
                    break;
                case 'create':
                    // For create, we need to actually create the entry
                    await this._doCreateCompendiumEntry(app, action.category);
                    break;
                case 'moveToCategory':
                    await this._doMoveCompendiumEntryToCategory(app, action.id, action.newCategory);
                    break;
                case 'panel':
                    await this._doOpenCompendium(app, action.mode);
                    break;
            }
        },

        /**
         * Handle "Save & leave" button in unsaved changes modal
         * @param {Object} app - Alpine app instance
         */
        async saveAndProceedCompendium(app) {
            await this.saveCompendiumEntry(app);
            await this.executePendingCompendiumAction(app);
        },

        /**
         * Handle "Leave without saving" button in unsaved changes modal
         * @param {Object} app - Alpine app instance
         */
        async discardAndProceedCompendium(app) {
            // Reset dirty flag without saving
            app.compendiumDirty = false;
            app.compendiumOriginalEntry = null;
            await this.executePendingCompendiumAction(app);
        },

        /**
         * Handle "Cancel" button in unsaved changes modal
         * @param {Object} app - Alpine app instance
         */
        cancelCompendiumAction(app) {
            app.pendingCompendiumAction = null;
            app.showCompendiumUnsavedModal = false;
        },

        /**
         * Close the page, with the unsaved changes guard
         * @param {Object} app - Alpine app instance
         * @param {boolean} [fromAddress] - True when the address has already moved
         *  on (Back, or the project closing), so it is left alone here
         */
        closeCompendium(app, fromAddress = false) {
            this.guardCompendiumAction(app, { type: 'close' }, () => {
                this._doCloseCompendium(app);
                if (!fromAddress) this.leavePageAddress(app);
            });
        },

        /**
         * Internal: Actually close the compendium panel
         * @param {Object} app - Alpine app instance
         */
        _doCloseCompendium(app) {
            app.showCodexPanel = false;
            app.currentCompEntry = null;
            app.compendiumOriginalEntry = null;
            app.compendiumDirty = false;
        },

        /**
         * The project is closing, so the page goes with it: the edit it was
         * holding goes too, as it did when the panel only covered half the window.
         * @param {Object} app - Alpine app instance
         */
        closePageForProject(app) {
            this._doCloseCompendium(app);
            this.leavePageAddress(app);
        },

        /**
         * Put the open page in the address, so it can be linked, reloaded, and
         * left again with Back. Moving between pages changes the page that is
         * already in the address rather than adding a second one to step back
         * through, so Back always leaves the page for the editor.
         * @param {Object} app - Alpine app instance
         * @param {string} mode - 'story', 'cast', 'worldbuilding' or 'outline'
         */
        showPageAddress(app, mode) {
            const wanted = (PANEL_MODES[mode] || {}).hash;
            if (!wanted || window.location.hash === wanted) return;
            if (pageModeFromAddress()) {
                window.history.replaceState({ codexPage: wanted }, '', wanted);
                return;
            }
            window.history.pushState({ codexPage: wanted }, '', wanted);
            app.codexPagePushed = true;
        },

        /**
         * Take the page back out of the address: step back when the app is the one
         * that put it there, and rewrite it when the writer linked straight to a
         * page, which has no address of its own behind it to step back to.
         * @param {Object} app - Alpine app instance
         */
        leavePageAddress(app) {
            const pushed = app.codexPagePushed === true;
            app.codexPagePushed = false;
            if (!pageModeFromAddress()) return;
            if (pushed) window.history.back();
            else window.history.replaceState(null, '', window.location.pathname + window.location.search);
        },

        pageModeFromAddress,

        /**
         * Open the compendium panel on one of its halves, or switch halves
         * @param {Object} app - Alpine app instance
         * @param {string} [mode] - 'characters' (default) or 'worldbuilding'
         */
        async openCompendium(app, mode) {
            const wanted = panelMode(mode || app.codexPanelMode);
            // Toggle behavior: the same half asked for again closes the panel
            if (app.showCodexPanel && wanted === app.codexPanelMode) {
                this.closeCompendium(app);
                return;
            }
            if (app.showCodexPanel) {
                // Switching halves leaves the entry the other half was editing,
                // so it goes through the same guard as closing the panel.
                this.guardCompendiumAction(app, { type: 'panel', mode: wanted },
                    () => this._doOpenCompendium(app, wanted));
                return;
            }
            await this._doOpenCompendium(app, wanted);
        },

        /**
         * The category the app used to call `notes` is now `synopsis`, so entries
         * filed before the rename are moved over the first time a project's panel
         * opens. Nothing else about them changes.
         * @param {Object} app - Alpine app instance
         * @returns {Promise<number>} - How many entries were moved
         */
        async migrateSynopsisCategory(app) {
            if (!app.currentProject) return 0;
            try {
                const legacy = await db.compendium
                    .where({ projectId: app.currentProject.id, category: 'notes' })
                    .toArray();
                for (const entry of legacy) {
                    await db.compendium.update(entry.id, {
                        category: 'synopsis',
                        modified: new Date(),
                        updatedAt: Date.now()
                    });
                }
                return legacy.length;
            } catch (e) {
                console.warn('Failed to move notes entries to synopsis:', e);
                return 0;
            }
        },

        /**
         * Internal: show the panel on one half and load that half
         * @param {Object} app - Alpine app instance
         * @param {string} mode - 'characters' or 'worldbuilding'
         */
        async _doOpenCompendium(app, mode) {
            const key = panelMode(mode);
            app.codexPanelMode = key;
            app.codexPanelLabel = PANEL_MODES[key].label;
            app.codexPanelWhat = PANEL_MODES[key].what;
            app.codexPanelCategories = PANEL_MODES[key].categories;
            app.showCodexPanel = true;
            // The page it is open on goes in the address, so Back leaves it.
            this.showPageAddress(app, key);
            // Entries filed under the old `notes` category follow the rename.
            await this.migrateSynopsisCategory(app);
            // The open entry belongs to the half it was opened from, and a search
            // from the other half must not filter this one.
            app.currentCompEntry = null;
            app.compendiumOriginalEntry = null;
            app.compendiumDirty = false;
            app.compendiumFieldNames = [];
            app.compendiumSaveStatus = '';
            app.compendiumSearchQuery = '';
            // Counts cover both halves; each list shows its own.
            await this.loadCompendiumCounts(app);
            // Load the entries of any category of this half that is expanded.
            for (const cat of app.openCompCategories) {
                if (PANEL_MODES[key].categories.includes(cat)) await this.refreshCategoryList(app, cat);
            }
            // The outline page shows the rows the project's outline holds, so it
            // reads them when the page opens (src/modules/outline-manager.js).
            if (key === 'outline' && window.OutlineManager && typeof window.OutlineManager.loadPage === 'function') {
                window.OutlineManager.loadPage(app);
            }
        },

        /**
         * Load entry counts for all categories
         * @param {Object} app - Alpine app instance
         */
        async loadCompendiumCounts(app) {
            try {
                const counts = {};
                for (const c of app.compendiumCategories) {
                    const list = await (window.Compendium ? window.Compendium.listByCategory(app.currentProject.id, c) : []);
                    counts[c] = list.length;
                }
                app.compendiumCounts = counts;
            } catch (e) {
                console.warn('Failed to load compendium counts:', e);
                app.compendiumCounts = {};
            }
        },

        /**
         * Toggle a category open/closed (supports multiple open categories)
         * With unsaved changes guard when closing a category that contains the current entry
         * @param {Object} app - Alpine app instance
         * @param {string} category - Category to toggle
         */
        async loadCompendiumCategory(app, category) {
            if (!app.currentProject) return;

            const idx = app.openCompCategories.indexOf(category);
            if (idx !== -1) {
                // Category is open, trying to close it
                // If the selected entry is in this category and has unsaved changes, guard it
                if (app.currentCompEntry && app.currentCompEntry.category === category) {
                    this.guardCompendiumAction(app, { type: 'category', category }, async () => {
                        await this._doLoadCompendiumCategory(app, category);
                    });
                } else {
                    await this._doLoadCompendiumCategory(app, category);
                }
                return;
            }

            // Open the category (no guard needed)
            app.openCompCategories.push(category);
            await this.refreshCategoryList(app, category);
            await this.loadCompendiumCounts(app);
        },

        /**
         * Internal: Actually toggle category (close path)
         * @param {Object} app - Alpine app instance
         * @param {string} category - Category to close
         */
        async _doLoadCompendiumCategory(app, category) {
            const idx = app.openCompCategories.indexOf(category);
            if (idx !== -1) {
                app.openCompCategories.splice(idx, 1);
                delete app.compendiumLists[category];
                // Clear selection if the selected entry was in this category
                if (app.currentCompEntry && app.currentCompEntry.category === category) {
                    app.currentCompEntry = null;
                    app.compendiumOriginalEntry = null;
                    app.compendiumDirty = false;
                }
                try { await this.loadCompendiumCounts(app); } catch (e) { /* ignore */ }
            }
        },

        /**
         * Refresh entries for a specific category without toggling
         * @param {Object} app - Alpine app instance
         * @param {string} category - Category to refresh
         */
        async refreshCategoryList(app, category) {
            if (!app.currentProject || !category) return;
            try {
                if (window.Compendium && typeof window.Compendium.listByCategory === 'function') {
                    app.compendiumLists[category] = await window.Compendium.listByCategory(app.currentProject.id, category) || [];
                } else {
                    app.compendiumLists[category] = [];
                }
            } catch (e) {
                console.error('Failed to refresh compendium category:', e);
                app.compendiumLists[category] = [];
            }
        },

        /**
         * Create a new compendium entry (with unsaved changes guard)
         * @param {Object} app - Alpine app instance
         * @param {string} category - Category for new entry
         */
        async createCompendiumEntry(app, category) {
            if (!app.currentProject) return;

            // Falls back to the first category of the half that is on screen.
            const cat = category
                || (app.codexPanelCategories && app.codexPanelCategories[0])
                || app.compendiumCategories[0];

            this.guardCompendiumAction(app, { type: 'create', category: cat }, async () => {
                await this._doCreateCompendiumEntry(app, cat);
            });
        },

        /**
         * Internal: Actually create a new compendium entry
         * @param {Object} app - Alpine app instance
         * @param {string} category - Category for new entry
         */
        async _doCreateCompendiumEntry(app, category) {
            try {
                // A place, item or lore entry starts with the role its sheet uses,
                // so the editor opens with that role's columns rather than all of them.
                const fields = window.CompendiumCsv ? window.CompendiumCsv.defaultFieldsFor(category) : {};
                const entry = await window.Compendium.createEntry(app.currentProject.id, { category, title: 'New Entry', body: '', fields });
                // Ensure category is open
                if (!app.openCompCategories.includes(category)) {
                    app.openCompCategories.push(category);
                }
                await this.refreshCategoryList(app, category);
                await this.loadCompendiumCounts(app);
                // Directly select without guard since we've already passed the guard
                await this._doSelectCompendiumEntry(app, entry.id);
            } catch (e) {
                console.error('Failed to create compendium entry:', e);
            }
        },

        /**
         * Select and load a compendium entry (with unsaved changes guard)
         * @param {Object} app - Alpine app instance
         * @param {string} id - Entry ID to select
         */
        async selectCompendiumEntry(app, id) {
            // Don't guard if selecting the same entry
            if (app.currentCompEntry && app.currentCompEntry.id === id) return;

            this.guardCompendiumAction(app, { type: 'select', id }, async () => {
                await this._doSelectCompendiumEntry(app, id);
            });
        },

        /**
         * Internal: Actually select and load a compendium entry
         * @param {Object} app - Alpine app instance
         * @param {string} id - Entry ID to select
         */
        async _doSelectCompendiumEntry(app, id) {
            try {
                const e = await window.Compendium.getEntry(id);
                app.currentCompEntry = e || null;
                if (app.currentCompEntry && !app.currentCompEntry.fields) app.currentCompEntry.fields = {};
                app.compendiumFieldNames = (window.CompendiumCsv && app.currentCompEntry)
                    ? window.CompendiumCsv.editableFieldNames(app.currentCompEntry)
                    : [];
                // Store snapshot for dirty comparison
                this.storeCompendiumOriginal(app);
            } catch (err) {
                console.error('Failed to load compendium entry:', err);
            }
        },

        /**
         * Save the current compendium entry
         * @param {Object} app - Alpine app instance
         */
        async saveCompendiumEntry(app) {
            if (!app.currentCompEntry || !app.currentCompEntry.id) return;
            try {
                app.compendiumSaveStatus = 'Saving...';
                const entryCategory = app.currentCompEntry.category;
                const updates = {
                    title: app.currentCompEntry.title || '',
                    body: app.currentCompEntry.body || '',
                    tags: JSON.parse(JSON.stringify(app.currentCompEntry.tags || [])),
                    fields: JSON.parse(JSON.stringify(app.currentCompEntry.fields || {})),
                    imageUrl: app.currentCompEntry.imageUrl || null,
                    alwaysInContext: app.currentCompEntry.alwaysInContext || false
                };
                await window.Compendium.updateEntry(app.currentCompEntry.id, updates);
                // Refresh only the entry's category without toggling
                await this.refreshCategoryList(app, entryCategory);
                await this.loadCompendiumCounts(app);
                // Reset dirty state after successful save
                this.storeCompendiumOriginal(app);
                app.compendiumSaveStatus = 'Saved';
                setTimeout(() => { app.compendiumSaveStatus = ''; }, 2000);
            } catch (e) {
                console.error('Failed to save compendium entry:', e);
                app.compendiumSaveStatus = 'Error';
                setTimeout(() => { app.compendiumSaveStatus = ''; }, 3000);
            }
        },

        /**
         * Add a tag to the current compendium entry
         * @param {Object} app - Alpine app instance
         */
        addCompTag(app) {
            if (!app.currentCompEntry) return;
            const tag = (app.newCompTag || '').trim();
            if (!tag) return;
            app.currentCompEntry.tags = app.currentCompEntry.tags || [];
            if (!app.currentCompEntry.tags.includes(tag)) {
                app.currentCompEntry.tags.push(tag);
                this.updateCompendiumDirtyFlag(app);
            }
            app.newCompTag = '';
        },

        /**
         * Remove a tag from the current compendium entry
         * @param {Object} app - Alpine app instance
         * @param {number} index - Index of tag to remove
         */
        removeCompTag(app, index) {
            if (!app.currentCompEntry || !app.currentCompEntry.tags) return;
            app.currentCompEntry.tags.splice(index, 1);
            this.updateCompendiumDirtyFlag(app);
        },

        /**
         * Set image from file input or drag-drop
         * @param {Object} app - Alpine app instance
         * @param {Event|File} e - File input event, drop event, or File object
         */
        setCompImageFromFile(app, e) {
            // Accept events from input change or drop events. Also accept a direct File.
            let file = null;
            try {
                if (e && e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) {
                    file = e.dataTransfer.files[0];
                } else if (e && e.target && e.target.files && e.target.files[0]) {
                    file = e.target.files[0];
                } else if (e instanceof File) {
                    file = e;
                }
            } catch (err) { file = null; }
            if (!file) return;

            const self = this;
            const reader = new FileReader();
            reader.onload = (ev) => {
                try {
                    app.currentCompEntry.imageUrl = ev.target.result;
                    self.updateCompendiumDirtyFlag(app);
                } catch (err) { }
            };
            reader.readAsDataURL(file);
            // clear input if present
            try { if (e && e.target) e.target.value = null; } catch (err) { }
        },

        /**
         * Confirm and remove image from current entry
         * @param {Object} app - Alpine app instance
         */
        confirmRemoveCompImage(app) {
            if (!app.currentCompEntry || !app.currentCompEntry.imageUrl) return;
            if (confirm('Remove this image from the entry?')) {
                app.currentCompEntry.imageUrl = null;
                this.updateCompendiumDirtyFlag(app);
            }
        },

        /**
         * Delete a compendium entry
         * @param {Object} app - Alpine app instance
         * @param {string} id - Entry ID to delete
         */
        async deleteCompendiumEntry(app, id) {
            if (!id) return;
            if (!confirm('Delete this compendium entry?')) return;
            try {
                // Get the entry's category before deleting
                const entry = await window.Compendium.getEntry(id);
                const entryCategory = entry ? entry.category : null;
                await window.Compendium.deleteEntry(id);
                app.currentCompEntry = null;
                // Refresh only the entry's category without toggling
                if (entryCategory) {
                    await this.refreshCategoryList(app, entryCategory);
                }
                await this.loadCompendiumCounts(app);
            } catch (e) {
                console.error('Failed to delete compendium entry:', e);
            }
        },

        /**
         * Move compendium entry up in order
         * @param {Object} app - Alpine app instance
         * @param {string} id - Entry ID to move
         */
        async moveCompendiumEntryUp(app, id) {
            if (!id) return;
            try {
                // Get entry to find its category
                const entry = await window.Compendium.getEntry(id);
                if (!entry) return;
                const category = entry.category;
                const list = await window.Compendium.listByCategory(app.currentProject.id, category) || [];
                const idx = list.findIndex(x => x.id === id);
                if (idx <= 0) return; // already at top
                const above = list[idx - 1];
                const item = list[idx];
                const aOrder = (above.order || 0);
                const iOrder = (item.order || 0);
                await window.Compendium.updateEntry(above.id, { order: iOrder });
                await window.Compendium.updateEntry(item.id, { order: aOrder });
                await this.refreshCategoryList(app, category);
            } catch (e) {
                console.error('Failed to move compendium entry up:', e);
            }
        },

        /**
         * Move compendium entry down in order
         * @param {Object} app - Alpine app instance
         * @param {string} id - Entry ID to move
         */
        async moveCompendiumEntryDown(app, id) {
            if (!id) return;
            try {
                // Get entry to find its category
                const entry = await window.Compendium.getEntry(id);
                if (!entry) return;
                const category = entry.category;
                const list = await window.Compendium.listByCategory(app.currentProject.id, category) || [];
                const idx = list.findIndex(x => x.id === id);
                if (idx === -1 || idx >= list.length - 1) return; // already at bottom
                const below = list[idx + 1];
                const item = list[idx];
                const bOrder = (below.order || 0);
                const iOrder = (item.order || 0);
                await window.Compendium.updateEntry(below.id, { order: iOrder });
                await window.Compendium.updateEntry(item.id, { order: bOrder });
                await this.refreshCategoryList(app, category);
            } catch (e) {
                console.error('Failed to move compendium entry down:', e);
            }
        },

        /**
         * Move compendium entry to a different category (with guard if moving selected entry)
         * @param {Object} app - Alpine app instance
         * @param {string} id - Entry ID to move
         * @param {string} newCategory - Target category
         */
        async moveCompendiumEntryToCategory(app, id, newCategory) {
            if (!id || !newCategory) return;

            // Guard if moving the currently selected entry with unsaved changes
            if (app.currentCompEntry && app.currentCompEntry.id === id && app.compendiumDirty) {
                this.guardCompendiumAction(app, { type: 'moveToCategory', id, newCategory }, async () => {
                    await this._doMoveCompendiumEntryToCategory(app, id, newCategory);
                });
            } else {
                await this._doMoveCompendiumEntryToCategory(app, id, newCategory);
            }
        },

        /**
         * Internal: Actually move compendium entry to a different category
         * @param {Object} app - Alpine app instance
         * @param {string} id - Entry ID to move
         * @param {string} newCategory - Target category
         */
        async _doMoveCompendiumEntryToCategory(app, id, newCategory) {
            try {
                // Get entry's old category before moving
                const entry = await window.Compendium.getEntry(id);
                const oldCategory = entry ? entry.category : null;

                // find current max order in target category and append
                const items = await window.Compendium.listByCategory(app.currentProject.id, newCategory) || [];
                const maxOrder = items.length ? Math.max(...items.map(it => (it.order || 0))) : -1;
                await window.Compendium.updateEntry(id, { category: newCategory, order: maxOrder + 1 });

                // Refresh both old and new categories if they're open
                if (oldCategory && app.openCompCategories.includes(oldCategory)) {
                    await this.refreshCategoryList(app, oldCategory);
                }
                if (app.openCompCategories.includes(newCategory)) {
                    await this.refreshCategoryList(app, newCategory);
                }
                await this.loadCompendiumCounts(app);

                // clear selection if we moved the selected entry away
                if (app.currentCompEntry && app.currentCompEntry.id === id) {
                    app.currentCompEntry = null;
                    app.compendiumOriginalEntry = null;
                    app.compendiumDirty = false;
                }
            } catch (e) {
                console.error('Failed to move compendium entry to category:', e);
            }
        },

        /**
         * Entries of the given categories for the current project, in list order
         * @param {Object} app - Alpine app instance
         * @param {string[]} categories
         * @returns {Promise<Object[]>}
         */
        async sheetEntries(app, categories) {
            if (!app.currentProject) return [];
            const wanted = new Set(categories);
            const all = await db.compendium.where('projectId').equals(app.currentProject.id).toArray();
            return (all || [])
                .filter(entry => wanted.has(entry.category || ''))
                .sort((a, b) => (a.order || 0) - (b.order || 0)
                    || String(a.title || '').localeCompare(String(b.title || '')));
        },

        /**
         * Show the CSV result line inside the compendium panel
         * @param {Object} app - Alpine app instance
         * @param {string} message
         * @param {string} [tone] - success, error or info
         * @param {number} [durationMs] - 0 keeps the message until it is replaced
         */
        setCsvNotice(app, message, tone = 'info', durationMs = 6000) {
            app.compendiumCsvNotice = message;
            app.compendiumCsvNoticeTone = tone;
            clearTimeout(csvNoticeTimer);
            csvNoticeTimer = null;
            if (durationMs > 0) {
                csvNoticeTimer = setTimeout(() => { app.compendiumCsvNotice = ''; }, durationMs);
            }
        },

        /**
         * Download the entries of one sheet as CSV
         * @param {Object} app - Alpine app instance
         * @param {{ categories: string[], suffix: string, singular: string, plural: string, empty: string }} sheet
         */
        async exportSheet(app, sheet) {
            if (!app.currentProject || !window.CompendiumCsv) return;
            try {
                const entries = await this.sheetEntries(app, sheet.categories);
                if (!entries.length) {
                    this.setCsvNotice(app, sheet.empty, 'error');
                    return;
                }
                const blob = new Blob([window.CompendiumCsv.entriesToCsv(entries)], { type: 'text/csv;charset=utf-8' });
                const url = URL.createObjectURL(blob);
                const link = document.createElement('a');
                link.href = url;
                link.download = csvFileName(app.currentProject.name, sheet.suffix);
                document.body.appendChild(link);
                link.click();
                link.remove();
                URL.revokeObjectURL(url);
                const noun = entries.length === 1 ? sheet.singular : sheet.plural;
                this.setCsvNotice(app, `Exported ${entries.length} ${noun}`, 'success');
            } catch (e) {
                console.error('Failed to export CSV:', e);
                this.setCsvNotice(app, `Export failed: ${e && e.message ? e.message : 'unknown error'}`, 'error');
            }
        },

        /**
         * Download every character entry of the project as a character sheet CSV
         * @param {Object} app - Alpine app instance
         */
        async exportCharactersCsv(app) {
            await this.exportSheet(app, sheetExports().characters);
        },

        /**
         * Download the places, items and lore entries as a worldbuilding CSV
         * @param {Object} app - Alpine app instance
         */
        async exportWorldbuildingCsv(app) {
            await this.exportSheet(app, sheetExports().world);
        },

        /**
         * Import a compendium CSV, a character sheet or a worldbuilding sheet.
         * Rows whose Name matches an existing entry of the same category replace
         * that entry; the rest become new entries.
         * @param {Object} app - Alpine app instance
         * @param {File} file - The chosen CSV file
         */
        async importCsv(app, file, options = {}) {
            if (!app.currentProject || !file || !window.CompendiumCsv) return;
            try {
                const { entries, disagreements } = window.CompendiumCsv.csvToEntries(await file.text(), {
                    categories: app.compendiumCategories,
                    defaultCategory: window.CompendiumCsv.DEFAULT_CATEGORY
                });
                if (!entries.length) {
                    this.setCsvNotice(app, 'No rows with a Name found in that file', 'error');
                    return;
                }
                // A step that names its own sheet takes that one only: a file for
                // the other step is handed back rather than filed under the wrong
                // categories.
                if (options.sheet && window.CompendiumCsv.sheetForEntries(entries) !== options.sheet) {
                    this.setCsvNotice(app, options.sheet === 'world'
                        ? 'That file holds characters, not worldbuilding. Choose it under Characters'
                        : 'That file holds worldbuilding, not characters. Choose it under Worldbuilding',
                    'error');
                    return;
                }
                // An import can replace the open entry, so land pending edits first.
                if (app.compendiumDirty) await this.saveCompendiumEntry(app);

                const label = entries.length === 1 ? 'entry' : 'entries';
                const result = await this.applyEntries(app, entries, {
                    confirmLabel: `Import ${entries.length} ${label} from ${file.name}`,
                    conflict: disagreements
                });
                if (result.cancelled) {
                    this.setCsvNotice(app, 'Import cancelled', 'info', 3000);
                    return;
                }
                // A row can carry both a Role and a Category that disagree. The
                // app's own Category wins, and the count is reported.
                const conflict = disagreements
                    ? `, ${disagreements} filed by Category over Role`
                    : '';
                this.setCsvNotice(app, `Imported ${entries.length} ${label} ` +
                    `(${result.created} new, ${result.replaced} updated${conflict})`, 'success');
            } catch (e) {
                console.error('Failed to import CSV:', e);
                this.setCsvNotice(app, `Import failed: ${e && e.message ? e.message : 'unknown error'}`, 'error');
            }
        },

        /**
         * Write entries into the Compendium: a row whose name already exists in
         * its category replaces that entry, every other row is added, and a row
         * that carries both a Role and a Category keeps the Category. The CSV
         * import and the story bible generators both come through here, so both
         * leave the Compendium in the same shape.
         * @param {Object} app - Alpine app instance
         * @param {Object[]} entries - Entries the way the CSV reader returns them
         * @param {{ confirmLabel?: string, conflict?: number }} [options]
         * @returns {Promise<{ ok: boolean, cancelled?: boolean, created: number, replaced: number, total: number }>}
         */
        async applyEntries(app, entries, options = {}) {
            if (!app.currentProject || !entries.length) return { ok: false, cancelled: true, created: 0, replaced: 0, total: 0 };
            const existing = await db.compendium.where('projectId').equals(app.currentProject.id).toArray();
            // Match inside the category the row maps to, so adding a character
            // never rewrites a same-named entry of another category.
            const key = (category, title) => category + '\u0000' + String(title || '').trim().toLowerCase();
            const byName = new Map();
            const nextOrder = new Map();
            for (const entry of existing || []) {
                const category = entry.category || '';
                if (entry.title) byName.set(key(category, entry.title), entry);
                nextOrder.set(category, Math.max(nextOrder.get(category) || 0, (entry.order || 0) + 1));
            }
            const replaced = entries.filter(row => byName.has(key(row.category, row.title))).length;
            const created = entries.length - replaced;
            const label = entries.length === 1 ? 'entry' : 'entries';
            const conflict = options.conflict
                ? `, ${options.conflict} filed by Category over Role`
                : '';
            const counts = `${created} new, ${replaced} replacing an existing name${conflict}`;
            const confirmLabel = options.confirmLabel || `Add ${entries.length} ${label}`;
            if (!window.confirm(`${confirmLabel}? (${counts})`)) {
                return { ok: false, cancelled: true, created: 0, replaced: 0, total: entries.length };
            }

            for (const row of entries) {
                const match = byName.get(key(row.category, row.title));
                if (match) {
                    await window.Compendium.updateEntry(match.id, {
                        title: row.title,
                        category: row.category,
                        tags: row.tags,
                        summary: row.summary,
                        body: row.body,
                        fields: row.fields
                    });
                } else {
                    const order = nextOrder.get(row.category) || 0;
                    nextOrder.set(row.category, order + 1);
                    const entry = await window.Compendium.createEntry(app.currentProject.id, { ...row, order });
                    byName.set(key(row.category, row.title), entry);
                }
            }

            await this.refreshAfterCsvImport(app);
            return { ok: true, cancelled: false, created, replaced, total: entries.length };
        },

        /**
         * Reload the lists and the open entry after an import changed the database
         * @param {Object} app - Alpine app instance
         */
        async refreshAfterCsvImport(app) {
            await this.loadCompendiumCounts(app);
            for (const category of app.openCompCategories.slice()) {
                await this.refreshCategoryList(app, category);
            }
            if (app.currentCompEntry && app.currentCompEntry.id) {
                await this._doSelectCompendiumEntry(app, app.currentCompEntry.id);
            }
        }
    };

    // Export to window
    window.CompendiumManager = CompendiumManager;

    // Expose test helpers
    window.__test = window.__test || {};
    window.__test.CompendiumManager = CompendiumManager;
})();
