// Chapter outline CSV: the Sudowrite outline sheet, one row per chapter.
//
//   Name                  -> chapter title
//   Summary               -> the Sudowrite outline block, rebuilt from the fields
//   Goal and obstacle     -> chapter.fields['Goal and obstacle'] (Constraint split out)
//   Constraint            -> chapter.fields['Constraint']
//   Opening line          -> chapter.fields['Opening line']
//   Beats                 -> chapter.fields['Beats'], one beat per line
//   Leo thread            -> chapter.fields['Leo thread']
//   Information released  -> chapter.fields['Information released']
//   Belief                -> chapter.fields['Belief']
//   Closing image or hook -> chapter.fields['Closing image or hook']
//   Style guardrails      -> chapter.fields['Style guardrails']
//   Length and POV        -> chapter.fields['Length and POV']
//   POV Character         -> chapter.fields['POV Character']
//   Scenes                -> chapter.fields['Scenes'], one title per line
//
// A sheet with only Name and Summary (what Sudowrite itself exports) works too:
// the block is parsed into the same fields, and its Beats become the scenes.
// A block written with its sections one to a line reads the same way, whether
// the sheet is the app's own export or a writer's own outline sheet.
//
// The beats and the scene titles are stored on the chapter, so a chapter keeps
// the outline row it was built from: the Chapter outline panel shows them, an
// imported sheet makes its scenes from them, and Generate scenes plans the
// chapter's scenes from the story bible instead.
(function () {
    // RFC 4180 reading and writing is shared with the compendium sheets
    // (src/modules/csv-format.js, loaded first).
    const { parseCsv, toCsv } = window.CsvFormat;

    const NAME_COLUMN = 'Name';
    const SUMMARY_COLUMN = 'Summary';
    const BEATS_COLUMN = 'Beats';
    const SCENES_COLUMN = 'Scenes';

    // The chapter fields the outline block carries, in the sheet's order.
    const FIELD_NAMES = ['Goal and obstacle', 'Constraint', 'Opening line', 'Information released',
        'Belief', 'Closing image or hook', 'Length and POV', 'POV Character',
        'Leo thread', 'Style guardrails'];

    // Every column the app writes, block columns first so plain Sudowrite sheets
    // and this one look alike.
    const COLUMNS = [NAME_COLUMN, SUMMARY_COLUMN, 'Goal and obstacle', 'Constraint', 'Opening line',
        BEATS_COLUMN, 'Leo thread', 'Information released', 'Belief', 'Closing image or hook',
        'Style guardrails', 'Length and POV', 'POV Character', SCENES_COLUMN];

    // How the outline block labels each piece. The belief label names the POV
    // character ("What Clara believes at the end"), so it keeps that name.
    const SECTIONS = [
        { field: 'Goal and obstacle', label: /^goal and obstacle\s*:/i },
        // "Opening line (the hook, in line one): ..." says what it is in brackets.
        { field: 'Opening line', label: /^opening line\b[^:]*:/i },
        { field: 'Beats', label: /^beats\s*:/i },
        { field: 'Leo thread', label: /^leo thread\s*:/i },
        { field: 'Information released', label: /^information released\s*:/i },
        { field: 'Belief', label: /^what\s+([^:]+?)\s+believes at the end\s*:/i, name: 1 },
        { field: 'Closing image or hook', label: /^closing image(?:\s+or\s+hook)?\s*:/i },
        { field: 'Style guardrails', label: /^style guardrails\s*:/i },
        { field: 'Length and POV', label: /^length and pov(?:\s+reminder)?\s*:/i }
    ];

    // A scene title is the beat's own words, short enough for the scene list.
    const LABEL_LIMIT = 60;

    const splitLines = value => String(value || '').replace(/\r\n?/g, '\n').split('\n');
    const text = value => String(value === undefined || value === null ? '' : value).trim();

    /**
     * The beats of a cell: one per line when the sheet writes them that way, or
     * split on the separator Sudowrite uses inside a single line. A sheet whose
     * beats are one line of clauses ("...; at 23:44 ...; at 23:50 ...") gives one
     * beat per clause, so the chapter still gets a scene for each of them.
     * @param {string} value
     * @returns {string[]}
     */
    function splitBeats(value) {
        const source = String(value || '');
        const lines = splitLines(source).map(text).filter(Boolean);
        if (lines.length > 1) return lines;
        return (lines[0] || '').split(/\s*[;|]\s*/).map(text).filter(Boolean);
    }

    // "Goal and obstacle: ... (Constraint: ...)" keeps its constraint apart.
    function splitConstraint(value) {
        const source = String(value || '');
        const match = source.match(/\(constraint\s*:\s*([\s\S]*)\)\s*$/i);
        if (!match) return { goal: text(source), constraint: '' };
        return { goal: text(source.slice(0, match.index)), constraint: text(match[1]) };
    }

    /**
     * Read a Sudowrite outline block into chapter fields and beats.
     * @param {string} value - The block, as the Summary cell holds it
     * @returns {{ fields: Object, beats: string[] }}
     */
    function parseOutlineBlock(value) {
        const fields = {};
        const beats = [];
        let current = null;
        let buffer = [];

        const flush = () => {
            if (!current) return;
            const content = text(buffer.join('\n'));
            if (current === 'Beats') beats.push(...splitBeats(content));
            else if (content) fields[current] = content;
            buffer = [];
        };

        for (const line of splitLines(value)) {
            const section = SECTIONS.find(entry => entry.label.test(line.trim()));
            if (!section) {
                if (current) buffer.push(line);
                continue;
            }
            flush();
            current = section.field;
            const matched = line.trim().match(section.label);
            if (section.name && matched && matched[section.name]) fields['POV Character'] = text(matched[section.name]);
            const rest = text(line.trim().replace(section.label, ''));
            if (rest) buffer.push(rest);
        }
        flush();

        if (fields['Goal and obstacle']) {
            const { goal, constraint } = splitConstraint(fields['Goal and obstacle']);
            fields['Goal and obstacle'] = goal;
            if (constraint && !fields.Constraint) fields.Constraint = constraint;
        }
        return { fields, beats };
    }

    /**
     * Write the fields and beats back as a Sudowrite outline block.
     * @param {Object} fields - Chapter fields
     * @param {string[]} beats
     * @returns {string}
     */
    function buildOutlineBlock(fields, beats) {
        const values = fields || {};
        const who = text(values['POV Character']) || 'the POV character';
        const list = (beats || []).map(text).filter(Boolean);
        const sections = [];
        const goal = [text(values['Goal and obstacle']),
            text(values.Constraint) ? `(Constraint: ${text(values.Constraint)})` : ''].filter(Boolean).join(' ');

        if (goal) sections.push(`Goal and obstacle: ${goal}`);
        if (text(values['Opening line'])) sections.push(`Opening line: ${text(values['Opening line'])}`);
        if (list.length) sections.push(`Beats: ${list.join('; ')}`);
        if (text(values['Leo thread'])) sections.push(`Leo thread: ${text(values['Leo thread'])}`);
        if (text(values['Information released'])) sections.push(`Information released: ${text(values['Information released'])}`);
        if (text(values.Belief)) sections.push(`What ${who} believes at the end: ${text(values.Belief)}`);
        if (text(values['Closing image or hook'])) sections.push(`Closing image or hook: ${text(values['Closing image or hook'])}`);
        if (text(values['Style guardrails'])) sections.push(`Style guardrails: ${text(values['Style guardrails'])}`);
        if (text(values['Length and POV'])) sections.push(`Length and POV reminder: ${text(values['Length and POV'])}`);
        return sections.join('\n\n');
    }

    /**
     * A chapter's plan as the writer wrote it, for the prompt: the chapter's own
     * outline text first, exactly as it stands — beats, a braindump, whatever the
     * panel holds — then the other boxes it filled in, each under its own name.
     * Nothing is split, re-joined or relabelled, so what the writer sees in the
     * panel is what the model reads, and a plan that keeps no beats is carried as
     * the prose it is rather than being searched for beats it has not got.
     * The app's own sheet order is buildOutlineBlock's, which the CSV round trip
     * still goes through.
     * @param {Object} [fields] - Chapter fields
     * @param {string} [outline] - The chapter's own text, when the caller holds it
     *  apart from the fields: the Beats column is read when this is not given, and
     *  nothing is carried before the other boxes when it is the empty string
     * @returns {string}
     */
    function planText(fields, outline) {
        const values = fields || {};
        const own = outline === undefined ? text(values[BEATS_COLUMN]) : text(outline);
        const sections = [];
        if (own) sections.push(own);
        for (const name of FIELD_NAMES) {
            if (name === BEATS_COLUMN) continue;
            if (text(values[name])) sections.push(`${name}: ${text(values[name])}`);
        }
        return sections.join('\n\n');
    }

    /**
     * A short scene title for a beat: the words before its colon when that reads
     * like a label, otherwise its first words.
     * @param {string} beat
     * @returns {string}
     */
    function sceneLabel(beat) {
        const source = String(beat || '').replace(/\s+/g, ' ').trim();
        if (!source) return '';
        const lead = source.split(/:\s/)[0].trim();
        if (lead && lead !== source && lead.length <= LABEL_LIMIT && lead.split(' ').length >= 2) return lead;
        if (source.length <= LABEL_LIMIT) return source;
        const words = source.slice(0, LABEL_LIMIT + 1).split(' ');
        words.pop();
        return words.join(' ') + '…';
    }

    /**
     * One scene per beat, titled from the beat or from the sheet's own titles when
     * it names one for every beat. Two beats that would share a title get a number,
     * so neither is lost.
     * @param {string[]} beats
     * @param {string[]} [titles]
     * @returns {{ title: string, summary: string }[]}
     */
    function scenesFromBeats(beats, titles = []) {
        const list = (beats || []).map(text).filter(Boolean);
        // A sheet only names the scenes when it names one for every beat.
        const named = (titles || []).length === list.length ? titles : [];
        const used = new Set();
        return list.map((beat, index) => {
            const wanted = text(named[index]) || sceneLabel(beat);
            let title = wanted;
            let suffix = 2;
            while (used.has(title.toLowerCase())) title = `${wanted} (${suffix++})`;
            used.add(title.toLowerCase());
            return { title, summary: beat };
        });
    }

    /**
     * The app's POV and tense values, read from the outline's own wording.
     * @param {Object} fields - Chapter fields
     * @returns {{ pov?: string, tense?: string, povCharacter?: string }}
     */
    function povSettings(fields) {
        const values = fields || {};
        const reminder = String(values['Length and POV'] || '');
        const settings = {};
        if (/first person/i.test(reminder)) settings.pov = '1st person';
        else if (/omniscient/i.test(reminder)) settings.pov = 'omniscient';
        else if (/third|3rd/i.test(reminder)) settings.pov = '3rd person limited';
        if (/present tense/i.test(reminder)) settings.tense = 'present';
        else if (/past tense/i.test(reminder)) settings.tense = 'past';
        const named = (reminder.match(/only scenes ([^.]+?) (?:is|are) in/i) || [])[1];
        const who = text(values['POV Character']) || text(named);
        if (who) settings.povCharacter = who;
        return settings;
    }

    // The beats a chapter already holds, as its scenes record them.
    function beatsOf(scenes) {
        return (scenes || [])
            .map(scene => text(scene && scene.summary) || text(scene && scene.title))
            .filter(Boolean);
    }

    /**
     * The beats a chapter's own outline holds.
     * @param {Object} [fields] - Chapter fields
     * @returns {string[]}
     */
    function beatsIn(fields) {
        return splitBeats((fields || {})[BEATS_COLUMN]);
    }

    /**
     * The scene titles a chapter's own outline holds.
     * @param {Object} [fields] - Chapter fields
     * @returns {string[]}
     */
    function sceneTitlesIn(fields) {
        return splitBeats((fields || {})[SCENES_COLUMN]);
    }

    /**
     * The words a chapter's outline asks for. The length reminder reads
     * "~3,500 words, close third, past tense", so the count can be shared out
     * between the scenes the chapter is drafted in.
     * @param {Object} [fields] - Chapter fields
     * @returns {number} - The words wanted, or 0 when the outline names none
     */
    function wordTargetIn(fields) {
        const reminder = text((fields || {})['Length and POV']).replace(/,(\d)/g, '$1');
        const match = reminder.match(/(\d+)\s*-?\s*words?\b/i);
        return match ? Math.max(0, parseInt(match[1], 10)) : 0;
    }

    /**
     * One outline row for a chapter and its scenes. The beats and the scene
     * titles come from the scenes when the chapter has any, so the sheet always
     * describes what the project holds; a chapter with no scenes yet exports the
     * outline it is carrying instead, so a round trip loses nothing.
     * @param {Object} chapter
     * @param {Object[]} [scenes]
     * @returns {Object}
     */
    function chapterToRow(chapter, scenes) {
        const fields = (chapter && chapter.fields) || {};
        const held = scenes || [];
        const beats = held.length ? beatsOf(held) : beatsIn(fields);
        const titles = held.length
            ? held.map(scene => text(scene && scene.title)).filter(Boolean)
            : sceneTitlesIn(fields);
        const row = {};
        row[NAME_COLUMN] = text(chapter && chapter.title);
        for (const name of FIELD_NAMES) row[name] = text(fields[name]);
        row[BEATS_COLUMN] = beats.join('\n');
        row[SCENES_COLUMN] = titles.join('\n');
        row[SUMMARY_COLUMN] = buildOutlineBlock(fields, beats);
        return row;
    }

    /**
     * The whole outline as CSV text.
     * @param {Object[]} rows - Rows from chapterToRow
     * @returns {string}
     */
    function chaptersToCsv(rows) {
        return toCsv(rows || [], COLUMNS);
    }

    /**
     * Chapters described by CSV text. Rows without a Name are skipped. A row's
     * own columns win over the Summary block, so a sheet edited in either place
     * imports the same way.
     * @param {string} value
     * @returns {{ chapters: Object[] }}
     */
    function csvToChapters(value) {
        const { headers, rows } = parseCsv(value);
        const columns = new Set((headers || []).map(String));
        const chapters = [];

        for (const row of rows) {
            const title = text(row[NAME_COLUMN]);
            if (!title) continue;
            const fields = {};
            for (const name of FIELD_NAMES) {
                const cell = text(row[name]);
                if (cell) fields[name] = cell;
            }
            const block = columns.has(SUMMARY_COLUMN)
                ? parseOutlineBlock(row[SUMMARY_COLUMN])
                : { fields: {}, beats: [] };
            for (const [name, cell] of Object.entries(block.fields)) if (!fields[name]) fields[name] = cell;

            const listed = columns.has(BEATS_COLUMN) ? splitBeats(row[BEATS_COLUMN]) : [];
            const beats = listed.length ? listed : block.beats;
            const titles = columns.has(SCENES_COLUMN) ? splitBeats(row[SCENES_COLUMN]) : [];
            chapters.push({
                title,
                fields,
                beats,
                sceneTitles: titles.length === beats.length ? titles : []
            });
        }
        return { chapters };
    }

    const OutlineCsv = {
        COLUMNS,
        FIELD_NAMES,
        NAME_COLUMN,
        SUMMARY_COLUMN,
        BEATS_COLUMN,
        SCENES_COLUMN,
        splitBeats,
        parseOutlineBlock,
        buildOutlineBlock,
        planText,
        sceneLabel,
        scenesFromBeats,
        povSettings,
        beatsOf,
        beatsIn,
        sceneTitlesIn,
        wordTargetIn,
        chapterToRow,
        chaptersToCsv,
        csvToChapters
    };

    window.OutlineCsv = OutlineCsv;

    // Expose test helpers
    window.__test = window.__test || {};
    window.__test.OutlineCsv = OutlineCsv;
})();
