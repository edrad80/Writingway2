// Story bible: the Generate buttons that build a story's notes from the notes
// above them, the way Sudowrite walks Braindump -> Synopsis -> Characters ->
// Worldbuilding -> Outline.
//
// Each step reads only what the writer already has: the braindump and genre make
// the synopsis, the synopsis makes the cast and the world, and everything above
// makes the outline. Characters and worldbuilding are written through the same
// path a CSV import uses, and the outline through the one the outline sheet uses,
// so a generated story bible and an imported one leave the project in the same
// shape. Nothing is ever deleted: a generated name that already exists in the
// same category updates that entry.
(function () {
    const text = value => String(value === undefined || value === null ? '' : value).trim();
    const lines = value => String(value || '').replace(/\r\n?/g, '\n').split('\n');

    // How much of the project is sent with a step's prompt. Long projects are
    // trimmed rather than refused.
    const LIST_LIMIT = 40;
    const VALUE_LIMIT = 240;

    // The generation in flight, so Cancel can stop it. Keyed like the generation
    // module, so a second instance of the app does not cancel the first.
    const active = new WeakMap();

    // One entry per thing the writer can have the AI build, in the order the
    // story is built.
    const STEPS = [
        {
            id: 'synopsis',
            label: 'Synopsis',
            button: 'Generate synopsis',
            uses: ['braindump', 'synopsis', 'genre', 'style'],
            needs: [['braindump', 'synopsis']],
            missing: 'Write a braindump, or a synopsis, first',
            hint: 'Turns the braindump and genre into a synopsis.'
        },
        {
            id: 'characters',
            label: 'Characters',
            button: 'Generate characters',
            uses: ['synopsis', 'braindump', 'genre', 'style', 'characters'],
            needs: [['synopsis', 'braindump']],
            missing: 'Write a braindump or a synopsis first',
            hint: 'Adds the main cast to the Compendium, as character entries.'
        },
        {
            id: 'worldbuilding',
            label: 'Worldbuilding',
            button: 'Generate worldbuilding',
            uses: ['synopsis', 'braindump', 'genre', 'characters', 'worldbuilding'],
            needs: [['synopsis', 'braindump']],
            missing: 'Write a braindump or a synopsis first',
            hint: 'Adds places, items and lore, as entries the Worldbuilding half lists.'
        },
        {
            id: 'outline',
            label: 'Outline',
            button: 'Generate outline',
            uses: ['synopsis', 'braindump', 'genre', 'style', 'characters', 'worldbuilding', 'chapters'],
            needs: [['synopsis', 'braindump']],
            missing: 'Write a braindump or a synopsis first',
            hint: 'Adds chapters with their outline fields, and one scene per beat.'
        }
    ];

    // The character fields the format asks for, in the order the sheet holds them.
    const CHARACTER_FORMAT = ['Role', 'Summary', 'Pronouns', 'Groups', 'Other Names', 'Personality',
        'Motivations', 'Internal Conflict', 'Strengths', 'Weaknesses', 'Character Arc',
        'Physical Description', 'Dialogue Style', 'Description'];

    // The worldbuilding fields the format asks for. A block fills the ones its
    // Role uses; the app reads the Role back to file the entry.
    const WORLD_FORMAT = ['Category', 'Role', 'Summary', 'Other Names', 'Goals', 'History',
        'Headquarters', 'Physical Description', 'Who owns this item', 'When it happened',
        'What happened', 'Implications', 'Sensory Description', 'Location', 'Description',
        'History of Technology', 'Effect on Society'];

    // Entry properties that are not sheet fields.
    const CORE_KEYS = ['Category', 'Tags', 'Summary', 'Notes'];

    // The standing rule for every step: the format is the format, and the app reads
    // the answer line by line. Kept with the rest of the app's wording in
    // src/modules/instructions.js.
    const SYSTEM = () => (window.Instructions || {}).STORY_BIBLE_SYSTEM || '';

    // What each field of a format should hold, so the model has no reason to
    // invent a field name of its own.
    const FIELD_HINT = {
        Role: 'Protagonist, Antagonist, Supporting or Minor',
        Summary: 'one sentence on who or what this is',
        Pronouns: 'their pronouns',
        Groups: 'groups, factions or families, separated by semicolons',
        'Other Names': 'nicknames and aliases, separated by semicolons',
        Personality: 'two or three sentences',
        Motivations: 'what they want, and why',
        'Internal Conflict': 'what pulls them apart',
        Strengths: 'what they are good at',
        Weaknesses: 'where they are weak',
        'Character Arc': 'where they start and where they end',
        'Physical Description': 'what they look like',
        'Dialogue Style': 'how their dialogue sounds',
        Description: 'two or three sentences of anything else that matters',
        Category: 'places, items or lore',
        Goals: 'what it is for, or what it wants',
        History: 'how it came to be',
        Headquarters: 'where it is based',
        'Who owns this item': 'who holds it, and why it matters',
        'When it happened': 'when it happened, in the story\u2019s timeline',
        'What happened': 'what happened, in one or two sentences',
        Implications: 'what it changes for the story',
        'Sensory Description': 'what it looks, sounds and smells like',
        Location: 'where it is, and what it is near',
        'History of Technology': 'how the technology came about',
        'Effect on Society': 'what it changed for the people who live with it'
    };

    // Asked of every block-writing step: build on what is on file, and keep the
    // invention to what the story will put on the page. The wording lives with the
    // rest of the app's in src/modules/instructions.js.
    const keep = () => (window.Instructions || {}).STORY_BIBLE_KEEP || '';

    const INSTRUCTIONS = {
        synopsis: 'Write the synopsis of this story: one or two paragraphs that say who it is about, ' +
            'what they want, what stands in the way, where the story begins and how it ends, and the ' +
            'tone and themes the notes imply. Keep it under 250 words. Answer with the synopsis alone.',
        characters: 'Write the main cast of this story: the protagonist, the antagonist and the people ' +
            'who matter most to it. Between three and six characters, one block each, in exactly this ' +
            'format:\n\n' +
            'Name: <full name>\n' +
            CHARACTER_FORMAT.map(name => `${name}: <${FIELD_HINT[name]}>`).join('\n') +
            '\n\nSeparate the blocks with a blank line. Use only the field names above, in that order, ' +
            'and leave a field out when the notes do not say.\n\n' +
            keep() + '\n\nAnswer with the blocks alone.',
        worldbuilding: 'Write the places, items and lore this story needs. Six to twelve elements, one ' +
            'block each, in exactly this format:\n\n' +
            'Name: <name>\n' +
            WORLD_FORMAT.map(name => `${name}: <${FIELD_HINT[name]}>`).join('\n') +
            '\n\nCategory is one of places, items or lore. Role says what the element is: setting, item, ' +
            'technology, organization, key_event or lore. Fill in the fields that fit that Role and leave ' +
            'the others out. Separate the blocks with a blank line.\n\n' +
            keep() + '\n\nAnswer with the blocks alone.',
        outline: 'Outline this story as chapters. Write between eight and fifteen chapters, three to five ' +
            'beats each, one block per chapter, in exactly this format:\n\n' +
            'Name: <chapter number and title, for example 1 - The Drowned Bell>\n' +
            'Goal and obstacle: <what the chapter is after and what stands in the way> ' +
            '(Constraint: <how the chapter has to be written>)\n' +
            'Beats: <first beat>; <second beat>; <third beat>\n' +
            'Information released: <what the reader learns>\n' +
            'What <point of view character> believes at the end: <where the chapter leaves them>\n' +
            'Closing image or hook: <the last image>\n' +
            'Length and POV reminder: <about 3,500 words>, <close third or first person>, ' +
            '<past or present tense>, only scenes <point of view character> is in.\n\n' +
            'Separate the blocks with a blank line, and use those labels exactly.\n\n' +
            keep() + '\n\nAnswer with the blocks alone.'
    };

    // ---------------------------------------------------------------- reading

    /**
     * The field names a step's answer may use, matched case-insensitively.
     * @param {string} stepId
     * @returns {Set<string>}
     */
    function knownFields(stepId) {
        const csv = window.CompendiumCsv;
        const names = stepId === 'characters'
            ? (csv ? csv.CHARACTER_COLUMNS : [])
            : (csv ? csv.WORLD_COLUMNS : []);
        return new Set([...names, ...CORE_KEYS, 'Notes'].map(name => name.toLowerCase()));
    }

    // A line starts a field when it opens with a short label and a colon. A
    // known field name always counts; an unknown one has to look like a label
    // rather than like a sentence, so prose that happens to hold a colon is kept
    // as part of the field it belongs to.
    function isFieldName(value, known) {
        const label = text(value);
        if (known.has(label.toLowerCase())) return true;
        if (!/^[A-Z][A-Za-z0-9 &'’/-]*$/.test(label)) return false;
        return label.split(/\s+/).length <= 4;
    }

    /**
     * Read the answer as blocks: a Name line opens one, a "Field: value" line
     * fills a field, and anything else continues the field above it.
     * @param {string} source
     * @param {Set<string>} known
     * @returns {{ title: string, fields: Object }[]}
     */
    function readBlocks(source, known) {
        const blocks = [];
        let current = null;
        let last = '';
        for (const raw of lines(source)) {
            const line = raw.replace(/\s+$/, '');
            const start = line.match(/^\s*(?:name|character|chapter|entry|title)\s*:\s*(.+)$/i);
            if (start) {
                current = { title: text(start[1]), fields: {} };
                blocks.push(current);
                last = '';
                continue;
            }
            if (!current) continue;
            const field = line.match(/^\s*([^:]{1,41}):\s*(.*)$/);
            if (field && isFieldName(field[1], known)) {
                last = text(field[1]);
                // A repeated label continues the value rather than replacing it.
                current.fields[last] = current.fields[last]
                    ? `${current.fields[last]} ${text(field[2])}`
                    : text(field[2]);
                continue;
            }
            const rest = text(line);
            if (rest && last) current.fields[last] = `${current.fields[last]} ${rest}`.trim();
        }
        return blocks.filter(block => block.title);
    }

    // The properties of an entry that are not sheet fields.
    function entryParts(fields) {
        const loose = { ...fields };
        const parts = {
            tags: window.CompendiumCsv ? window.CompendiumCsv.splitTags(loose.Tags) : [],
            summary: text(loose.Summary),
            body: text(loose.Notes),
            fields: {}
        };
        for (const name of Object.keys(loose)) {
            if (CORE_KEYS.includes(name)) continue;
            const value = text(loose[name]);
            if (value) parts.fields[name] = value;
        }
        return parts;
    }

    /**
     * A generated cast, as compendium entries.
     * @param {string} source
     * @returns {Object[]}
     */
    function parseCharacters(source) {
        return readBlocks(source, knownFields('characters')).map(block => ({
            title: block.title,
            category: 'characters',
            ...entryParts(block.fields)
        }));
    }

    /**
     * Generated worldbuilding, as compendium entries. The block's Category, or
     * else its Role, says which half the entry belongs to. Only the
     * worldbuilding categories are considered, so a stray Category can never
     * file a place as a character.
     * @param {string} source
     * @returns {Object[]}
     */
    function parseWorldbuilding(source) {
        const csv = window.CompendiumCsv;
        const worlds = csv ? csv.WORLD_CATEGORIES : ['places', 'items', 'lore'];
        return readBlocks(source, knownFields('worldbuilding')).map(block => {
            const explicit = text(block.fields.Category).toLowerCase();
            const named = worlds.find(category => category === explicit
                || category === explicit.replace(/s$/, '') || category === `${explicit}s`);
            const fromRole = csv ? csv.categoryForRole(block.fields.Role) : '';
            return { title: block.title, category: named || fromRole || 'lore', ...entryParts(block.fields) };
        });
    }

    /**
     * A generated outline, as outline rows. The block format is the one the
     * outline sheet already reads, so the same parser reads both.
     * @param {string} source
     * @returns {{ title: string, fields: Object, beats: string[], sceneTitles: string[] }[]}
     */
    function parseOutline(source) {
        const csv = window.OutlineCsv;
        const blocks = [];
        let current = null;
        for (const line of lines(source)) {
            const start = line.match(/^\s*(?:name|chapter|title)\s*:\s*(.+)$/i);
            if (start) {
                current = { title: text(start[1]), body: [] };
                blocks.push(current);
                continue;
            }
            if (current) current.body.push(line);
        }
        // A model that leaves the names out still gives chapters: each block of
        // outline sections becomes one, numbered in the order it arrives.
        if (!blocks.length) {
            for (const part of String(source || '').split(/\n\s*\n(?=\s*(?:goal and obstacle|beats)\s*:)/i)) {
                if (!/goal and obstacle\s*:|beats\s*:/i.test(part)) continue;
                blocks.push({ title: `Chapter ${blocks.length + 1}`, body: part.split('\n') });
            }
        }
        return blocks.map(block => {
            const parsed = csv
                ? csv.parseOutlineBlock(block.body.join('\n'))
                : { fields: {}, beats: [] };
            return { title: block.title, fields: parsed.fields, beats: parsed.beats, sceneTitles: [] };
        });
    }

    // ---------------------------------------------------------------- prompts

    // One line per entry already on file, trimmed to keep a long project's prompt
    // a sensible size.
    function listBlock(entries) {
        return entries.slice(0, LIST_LIMIT).map(entry => {
            const summary = text(entry.summary).slice(0, VALUE_LIMIT);
            return `- ${entry.title}${summary ? ` — ${summary}` : ''}`;
        }).join('\n');
    }

    /**
     * The project context a step's prompt carries, as separate blocks.
     * @param {Object} step
     * @param {Object} inputs
     * @returns {string[]}
     */
    function contextLines(step, inputs) {
        const values = inputs.values || {};
        const uses = step.uses || [];
        const out = [];
        if (uses.includes('braindump') && values.braindump) {
            out.push(`BRAINDUMP (the writer's raw notes):\n${values.braindump}`);
        }
        if (uses.includes('synopsis') && values.synopsis) {
            const label = step.id === 'synopsis'
                ? 'CURRENT SYNOPSIS (write a better one)'
                : 'SYNOPSIS';
            out.push(`${label}:\n${values.synopsis}`);
        }
        if (uses.includes('genre') && values.genre) out.push(`GENRE: ${values.genre}`);
        if (uses.includes('style') && values.style) out.push(`STYLE: ${values.style}`);
        if (uses.includes('characters') && (inputs.characters || []).length) {
            out.push(`CHARACTERS ALREADY ON FILE:\n${listBlock(inputs.characters)}`);
        }
        if (uses.includes('worldbuilding') && (inputs.worldbuilding || []).length) {
            out.push(`WORLD ELEMENTS ALREADY ON FILE:\n${listBlock(inputs.worldbuilding)}`);
        }
        if (uses.includes('chapters') && (inputs.chapters || []).length) {
            out.push('CHAPTERS ALREADY IN THE PROJECT (only repeat one of these if you are ' +
                `deliberately revising it, under the same name):\n${listBlock(inputs.chapters)}`);
        }
        return out;
    }

    /**
     * The messages for one step.
     * @param {Object} step
     * @param {Object} inputs - { values, characters, worldbuilding, chapters }
     * @returns {Object[]} - Messages for the AI call
     */
    function buildPrompt(step, inputs) {
        const context = contextLines(step, inputs);
        const user = [...context, INSTRUCTIONS[step.id]].join('\n\n');
        return [
            { role: 'system', content: SYSTEM() },
            { role: 'user', content: user }
        ];
    }

    // ------------------------------------------- the bible in the prose prompts

    // One line of the standing block: enough to know who or what an entry is, so a
    // passage keeps to the story's people and places rather than only to their names.
    // An entry that described itself — a summary or a body, which is what an
    // imported sheet and a generated bible both write -- is carried as it described
    // itself, cut to the same limit a step's own list of what is on file uses, so one
    // long summary cannot swallow the block. An entry written in the Compendium
    // editor keeps its text in its sheet fields instead and has no summary to read,
    // so its fields go in whole, one per line under the entry's name: the sheet is
    // the only place its character or its place is described. A world element says
    // which half it belongs to, since the model cannot see the panel it came from.
    function bibleLine(entry) {
        const fields = (entry && entry.fields) || {};
        const said = text(entry && entry.summary) || text(fields.Summary) || text(entry && entry.body);
        const category = text(entry && entry.category);
        const half = category && category !== 'characters' ? ` (${category})` : '';
        const head = `- ${text(entry && entry.title)}${half}`;
        if (said) {
            const line = text(said.split(/\r?\n/)[0]);
            const value = line.length > VALUE_LIMIT ? `${line.slice(0, VALUE_LIMIT)}…` : line;
            return `${head}${value ? ` — ${value}` : ''}`;
        }
        const sheet = sheetLines(fields);
        return sheet ? `${head}\n${sheet}` : head;
    }

    // The sheet fields of an entry as the lines the standing block carries under its
    // name, in the order the sheet keeps them and as the writer wrote them. They are
    // not cut: a character's voice, its arc and what it must never do are the reason
    // the entry is in the block at all, and half a rule is worse than none. `Summary`
    // is left out, since bibleLine above has already carried it wherever it holds
    // anything.
    function sheetLines(fields) {
        return Object.entries(fields || {}).map(([name, value]) => {
            if (name === 'Summary') return '';
            const said = text(value);
            if (!said) return '';
            return `${name}: ${said}`.split('\n').map(line => `  ${line}`).join('\n');
        }).filter(Boolean).join('\n');
    }

    /**
     * The chapter a passage is being written for: the one the caller names (the
     * chapter draft knows its own), else the chapter of the open scene.
     * @param {Object} app - Alpine app instance
     * @param {Object} [given] - The chapter, when the caller already has it
     * @returns {Promise<Object|null>}
     */
    async function chapterOf(app, given) {
        if (given && given.id) return given;
        const id = (app && app.currentScene && app.currentScene.chapterId) || '';
        if (!id) return null;
        // The chapter the writer is looking at, when the app is already holding the
        // plan it was given; otherwise the saved row, so a plan the outline wrote is
        // found without the panel being open.
        const held = (app.chapters || []).find(chapter => chapter.id === id) || null;
        if (held && Object.keys(held.fields || {}).length) return held;
        try {
            const row = await db.chapters.get(id);
            if (row) return row;
        } catch (error) {
            /* the list in memory is all there is */
        }
        return held;
    }

    /**
     * The beats a chapter plays: the ones its outline holds, else the ones its
     * scenes were made from, in order. A bible-built chapter keeps its beats on the
     * scenes rather than in the outline row.
     * @param {Object} app - Alpine app instance
     * @param {Object} chapter
     * @param {Object} fields - The chapter's outline fields
     * @returns {Promise<string[]>}
     */
    async function beatsOfChapter(app, chapter, fields) {
        const csv = window.OutlineCsv || null;
        if (!csv) return [];
        const held = csv.beatsIn(fields);
        if (held.length) return held;
        let scenes = (app.scenes || []).filter(scene => scene && scene.chapterId === chapter.id);
        if (!scenes.length) {
            try {
                scenes = (await db.scenes.where('projectId').equals(app.currentProject.id).toArray())
                    .filter(scene => scene.chapterId === chapter.id);
            } catch (error) {
                scenes = [];
            }
        }
        return csv.beatsOf(scenes.sort((one, other) => (one.order || 0) - (other.order || 0)));
    }

    /**
     * The story bible as its parts: the cast, the world, and the instructions the
     * outline gave the chapter being written. A writer who built a bible expects the
     * prose to keep to it, so this rides with every scene and every beat rather than
     * waiting to be mentioned in one. It is handed over in parts so a scene generator
     * prompt that asks for the cast or the world by name can carry it itself.
     * @param {Object} app - Alpine app instance
     * @param {{ chapter?: Object, fields?: Object, plan?: boolean }} [options] - the
     *  chapter being drafted and its outline fields, when the caller holds them;
     *  `plan: false` for a caller that wants the story's settled facts alone, such
     *  as the workshop chat, which is a conversation rather than a passage to be
     *  written to a plan
     * @returns {Promise<{cast: string, world: string, plan: string}>} - Each part,
     *  or an empty string for the parts the project does not have
     */
    async function bibleParts(app, options = {}) {
        if (!app || !app.currentProject) return { cast: '', world: '', plan: '' };
        let entries = [];
        try {
            entries = await db.compendium.where('projectId').equals(app.currentProject.id).toArray();
        } catch (error) {
            entries = [];
        }
        const characters = entries.filter(entry => entry.category === 'characters');
        const world = entries.filter(entry => WORLDS().includes(entry.category));
        const chapter = options.plan === false ? null : await chapterOf(app, options.chapter);
        const fields = options.fields || (chapter && chapter.fields) || {};
        const csv = window.OutlineCsv || null;
        // A chapter has a plan only once an outline gave it one: a chapter made by
        // hand carries no instructions of its own, and its scenes are not a plan.
        const planned = Object.values(fields).some(value => text(value));
        // The plan goes out as the writer wrote it: the outline's own text first,
        // exactly as it stands — beats, a braindump, whatever the panel holds — then
        // the other boxes it filled in. A chapter whose plan lives on its scenes
        // rather than in its outline, which is how the story bible leaves one, has
        // those for its own text, since that is the plan it really holds.
        const heldBeats = text(csv ? fields[csv.BEATS_COLUMN] : '');
        const sceneBeats = planned && !heldBeats && chapter && csv
            ? (await beatsOfChapter(app, chapter, fields)).join('\n')
            : '';
        const plan = chapter && csv && planned
            ? csv.planText(fields, heldBeats || sceneBeats)
            : '';
        const title = text(chapter && chapter.title);

        return {
            cast: characters.length ? `CAST:\n${characters.map(bibleLine).join('\n')}` : '',
            world: world.length ? `WORLD:\n${world.map(bibleLine).join('\n')}` : '',
            plan: plan ? `THE CHAPTER BEING WRITTEN${title ? ` ("${title}")` : ''}, whose plan this ` +
                `passage serves:\n${plan}` : ''
        };
    }

    /**
     * The block a passage carries: the parts a scene generator prompt did not take
     * for itself, under the heading that says what they are. A plan on its own is the
     * chapter's block rather than a story bible, so it goes without the heading. A
     * prompt that has taken both the cast and the world has the story's settled facts
     * in it already, and the plan it would be left with is a note about the passage
     * rather than the bible, so nothing of the block is sent.
     * @param {{cast: string, world: string, plan: string}} parts - From bibleParts
     * @param {string[]} [skip] - The names the prompt being sent asks for itself:
     *  'characters' and 'worldbuilding' for the story's settled facts, 'plan' for
     *  the chapter's own plan, which a prose prompt can take as {{ plan }}
     * @returns {string} - The block, or '' when there is nothing left to send
     */
    function bibleText(parts, skip = []) {
        if (skip.includes('characters') && skip.includes('worldbuilding')) return '';
        const kept = [];
        if (parts.cast && !skip.includes('characters')) kept.push(parts.cast);
        if (parts.world && !skip.includes('worldbuilding')) kept.push(parts.world);
        const settled = kept.length > 0;
        if (parts.plan && !skip.includes('plan')) kept.push(parts.plan);
        if (!kept.length) return '';
        const body = kept.join('\n\n');
        return settled
            ? 'THE STORY BIBLE (what this story has already settled: keep these names and facts, and ' +
                `do not contradict them):\n${body}`
            : body;
    }

    /**
     * The story bible as a prose prompt carries it, whole (see bibleParts above).
     * @param {Object} app - Alpine app instance
     * @param {{ chapter?: Object, fields?: Object, plan?: boolean, skip?: string[] }} [options]
     * @returns {Promise<string>} - The block, or '' when the project has no cast,
     *  no world and no chapter plan
     */
    async function promptText(app, options = {}) {
        return bibleText(await bibleParts(app, options), options.skip || []);
    }

    // ------------------------------------------------------------------- run

    // The line under the Generate buttons, cleared after a while when the news
    // is good and left in place when it is not.
    let statusTimer = null;

    function setStatus(app, message, tone = '', clearAfter = 0) {
        app.storyBibleStatus = message;
        app.storyBibleTone = tone;
        clearTimeout(statusTimer);
        statusTimer = null;
        if (clearAfter) {
            statusTimer = setTimeout(() => { app.storyBibleStatus = ''; }, clearAfter);
        }
    }

    function step(stepId) {
        return STEPS.find(item => item.id === stepId) || null;
    }

    /**
     * Whether a step has what it needs.
     * @param {Object} entry - One of STEPS
     * @param {Object} values - Story details, trimmed
     * @returns {{ ok: boolean, missing: string }}
     */
    function ready(entry, values) {
        const details = values || {};
        const ok = (entry.needs || []).every(group => group.some(name => text(details[name])));
        return { ok, missing: ok ? '' : entry.missing };
    }

    const WORLDS = () => (window.CompendiumCsv ? window.CompendiumCsv.WORLD_CATEGORIES
        : ['places', 'items', 'lore']);

    // Everything the prompt needs from the project.
    async function gather(app, entry, values) {
        const inputs = { values, characters: [], worldbuilding: [], chapters: [] };
        const uses = entry.uses || [];
        if (uses.includes('characters') || uses.includes('worldbuilding')) {
            const entries = await db.compendium.where('projectId').equals(app.currentProject.id).toArray();
            inputs.characters = entries.filter(item => item.category === 'characters');
            inputs.worldbuilding = entries.filter(item => WORLDS().includes(item.category));
        }
        if (uses.includes('chapters')) {
            inputs.chapters = (app.chapters || []).map(chapter => ({ title: chapter.title }));
        }
        return inputs;
    }

    // A generated synopsis replaces the field, once the writer agrees.
    async function applySynopsis(app, output) {
        const value = text(output);
        if (!value) throw new Error('The model returned no synopsis.');
        const current = text(app.storyDetails && app.storyDetails.synopsis);
        if (current && current !== value && !window.confirm('Replace the current synopsis?')) {
            return { message: 'Synopsis left as it was', tone: 'info' };
        }
        app.storyDetails.synopsis = value;
        if (!await window.StoryDetails.save(app)) throw new Error('The synopsis could not be saved.');
        return { message: 'Synopsis written', tone: 'success' };
    }

    // The counts a write reports, as the notice and the status line say them.
    function written(created, replaced, rows) {
        const parts = [`${created} new`];
        if (replaced) parts.push(`${replaced} updated`);
        return `${rows.length === 1 ? '1 entry' : `${rows.length} entries`} (${parts.join(', ')})`;
    }

    // Generated compendium entries, added through the same path an import uses.
    async function applyEntries(app, rows, half) {
        const result = await window.CompendiumManager.applyEntries(app, rows, {
            confirmLabel: `Add ${rows.length} ${rows.length === 1 ? 'entry' : 'entries'} to ${half}`
        });
        if (result.cancelled) return { message: 'Nothing was added', tone: 'info' };
        await revealCategories(app, rows.map(row => row.category));
        return {
            message: `Added ${written(result.created, result.replaced, rows)} to ${half}`,
            tone: 'success'
        };
    }

    // Open the categories a generation wrote, so the entries are on screen in
    // the half they belong to, and reload every list that is showing.
    async function revealCategories(app, categories) {
        for (const category of new Set(categories)) {
            if (!app.openCompCategories.includes(category)) app.openCompCategories.push(category);
        }
        await window.CompendiumManager.refreshAfterCsvImport(app);
    }

    // A generated outline, through the path the outline sheet uses.
    async function applyOutline(app, chapters) {
        const label = `${chapters.length} ${chapters.length === 1 ? 'chapter' : 'chapters'}`;
        const result = await window.OutlineManager.applyOutline(app, chapters, {
            confirmLabel: `Add ${label} from the outline`
        });
        if (result.cancelled) return { message: 'Nothing was added', tone: 'info' };
        const message = `Added ${label} ${window.OutlineManager.summary(result)}`;
        window.OutlineManager.setNotice(app, message, 'success');
        return { message, tone: 'success' };
    }

    /**
     * Run one story bible step: build the prompt, stream the answer, then add
     * what came back once the writer has confirmed it.
     * @param {Object} app - Alpine app instance
     * @param {string} stepId
     * @returns {Promise<string>} - What happened, for tests
     */
    async function run(app, stepId) {
        const entry = step(stepId);
        if (!entry || app.storyBibleBusy || !app.currentProject) return '';
        if (!window.StoryDetails || !window.Generation) return '';
        const check = ready(entry, window.StoryDetails.values(app));
        if (!check.ok) {
            setStatus(app, check.missing, 'error');
            return '';
        }

        const controller = new AbortController();
        const { signal } = controller;
        active.set(app.instanceKey || app, controller);
        app.storyBibleBusy = true;
        app.storyBibleStep = entry.id;
        setStatus(app, `Generating the ${entry.label.toLowerCase()}…`);
        try {
            // The fields are read from the editor, so land them first: the record
            // and the prompt then agree, and a generated synopsis has a home.
            await window.StoryDetails.save(app);
            signal.throwIfAborted();
            const inputs = await gather(app, entry, window.StoryDetails.values(app));
            signal.throwIfAborted();
            const prompt = buildPrompt(entry, inputs);

            let output = '';
            await window.Generation.streamGeneration(prompt, token => {
                output += token;
                setStatus(app, `Generating the ${entry.label.toLowerCase()}… ${output.length} characters`);
            }, app, { signal });
            signal.throwIfAborted();

            let result;
            if (entry.id === 'synopsis') {
                result = await applySynopsis(app, output);
            } else if (entry.id === 'outline') {
                const chapters = parseOutline(output);
                if (!chapters.length) throw new Error('The answer held no chapters. Try again, or ask a bigger model.');
                result = await applyOutline(app, chapters);
            } else {
                const rows = entry.id === 'characters'
                    ? parseCharacters(output)
                    : parseWorldbuilding(output);
                if (!rows.length) {
                    throw new Error(`The answer held no ${entry.label.toLowerCase()}. Try again, or ask a bigger model.`);
                }
                result = await applyEntries(app, rows,
                    entry.id === 'characters' ? 'the Compendium' : 'Worldbuilding');
            }
            setStatus(app, result.message, result.tone, 8000);
            return result.message;
        } catch (error) {
            if (!signal.aborted) {
                console.error(`Story bible ${entry.id} failed:`, error);
                setStatus(app, error.message || 'Generation failed', 'error');
            } else {
                setStatus(app, 'Generation cancelled', 'info', 4000);
            }
            return '';
        } finally {
            active.delete(app.instanceKey || app);
            app.storyBibleBusy = false;
            app.storyBibleStep = '';
        }
    }

    function cancel(app) {
        active.get(app.instanceKey || app)?.abort();
    }

    const StoryBible = {
        STEPS,
        CHARACTER_FORMAT,
        WORLD_FORMAT,
        SYSTEM,
        INSTRUCTIONS,
        FIELD_HINT,
        step,
        ready,
        buildPrompt,
        contextLines,
        // The bible in parts, and the block every prose prompt carries (see above)
        bibleParts,
        bibleText,
        promptText,
        bibleLine,
        readBlocks,
        parseCharacters,
        parseWorldbuilding,
        parseOutline,
        run,
        cancel
    };

    window.StoryBible = StoryBible;

    // Expose test helpers
    window.__test = window.__test || {};
    window.__test.StoryBible = StoryBible;
})();
