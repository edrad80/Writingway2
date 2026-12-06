// Story details: the braindump, synopsis, genre, style, style examples and banned
// words of a project.
//
// They live on the project record (project.story) so they travel with a backup
// or an export, they are edited in the Compendium panel, and they ride along
// with every prose and workshop prompt, so the model knows what the story is
// and how it should read. The style examples are passages the author wants the
// model to write like: style says what the voice is, the examples show it. The
// banned words are the other half of that, per project rather than per app: the
// words this story never uses.
//
// The braindump is the raw seed the rest of the story is built from, so it is
// not sent as prose context while a synopsis exists; it takes the synopsis's
// place only when there is no synopsis yet, the way Sudowrite's Story Bible
// defers to the braindump.
(function () {
    // Everything stored on the project record.
    const FIELDS = ['braindump', 'synopsis', 'genre', 'style', 'styleExamples', 'bannedWords'];
    // What the prompts carry. The banned words come last: they are the one line a
    // model should read after everything it is allowed to use.
    const PROMPT_FIELDS = ['synopsis', 'genre', 'style', 'styleExamples', 'bannedWords'];
    const LABELS = {
        braindump: 'Braindump',
        synopsis: 'Synopsis',
        genre: 'Genre',
        style: 'Style',
        styleExamples: 'Style examples',
        bannedWords: 'Avoid these words'
    };

    const text = value => String(value === undefined || value === null ? '' : value).trim();

    /**
     * The filled fields of a set of story details, trimmed.
     * @param {Object} [values]
     * @returns {Object} - Only the fields that hold text
     */
    function filled(values) {
        const source = values || {};
        const result = {};
        for (const name of FIELDS) {
            const value = text(source[name]);
            if (value) result[name] = value;
        }
        return result;
    }

    /**
     * The story details as a prompt block, or '' when the project has none yet.
     * The braindump stands in for the synopsis while there is no synopsis, since
     * it is the only description of the story the project has.
     * @param {Object} [values]
     * @returns {string}
     */
    function contextText(values) {
        const details = filled(values);
        const names = details.synopsis ? PROMPT_FIELDS : ['braindump', ...PROMPT_FIELDS];
        const lines = names.filter(name => details[name]).map(name => `${LABELS[name]}: ${details[name]}`);
        return lines.length ? `STORY DETAILS:\n${lines.join('\n')}` : '';
    }

    const StoryDetails = {
        FIELDS,
        PROMPT_FIELDS,
        LABELS,
        filled,
        contextText,

        /**
         * The details the prompts should use: what the editor holds for the open
         * project, else what the project record carries.
         * @param {Object} app - Alpine app instance
         * @returns {Object}
         */
        values(app) {
            const project = app && app.currentProject;
            const draft = app && app.storyDetails;
            if (draft && project && app.storyDetailsProjectId === project.id) return filled(draft);
            return filled((project && project.story) || {});
        },

        /**
         * Fill the editor fields from the open project.
         * @param {Object} app - Alpine app instance
         */
        load(app) {
            if (!app) return;
            const project = app.currentProject;
            const saved = (project && project.story) || {};
            app.storyDetailsProjectId = project ? project.id : '';
            const draft = {};
            for (const name of FIELDS) draft[name] = text(saved[name]);
            app.storyDetails = draft;
            app.storySaveStatus = '';
        },

        /**
         * Write the editor fields to the project. Empty fields are dropped, so a
         * project without story details stays clean.
         * @param {Object} app - Alpine app instance
         * @returns {Promise<boolean>} - Whether the write went through
         */
        async save(app) {
            const project = app && app.currentProject;
            if (!project) return false;
            const story = filled(app.storyDetails);
            app.storySaveStatus = 'Saving...';
            try {
                const now = Date.now();
                await db.projects.update(project.id, { story, modified: new Date(), updatedAt: now });
                project.story = story;
                app.storySaveStatus = 'Saved';
                if (window.TabSync) {
                    window.TabSync.broadcast(window.TabSync.MSG_TYPES.PROJECT_SAVED,
                        { id: project.id, updatedAt: now });
                }
                return true;
            } catch (e) {
                console.error('Failed to save story details:', e);
                app.storySaveStatus = 'Save failed';
                return false;
            }
        }
    };

    window.StoryDetails = StoryDetails;

    // Expose test helpers
    window.__test = window.__test || {};
    window.__test.StoryDetails = StoryDetails;
})();
