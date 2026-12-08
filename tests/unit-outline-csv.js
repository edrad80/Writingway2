// Chapter outline CSV: the Sudowrite outline block in both directions, the
// beat-to-scene mapping, and the sheet's own columns.
const assert = require('node:assert/strict');
const { test } = require('node:test');

// The modules are browser IIFEs that hang themselves off `window`, so give them one.
function load() {
    global.window = {};
    require('../src/modules/csv-format.js');
    require('../src/modules/outline-csv.js');
    const OutlineCsv = global.window.OutlineCsv;
    delete global.window;
    return OutlineCsv;
}

const outline = load();

// Chapter 1 of Meridian_Clearing_Outline, exactly as the Summary cell holds it.
const CHAPTER_ONE = 'Goal and obstacle: Clara wants to know who is betting on a man\'s death and stop ' +
    'the payout if it is real; obstacle: the bet looks legitimate and the system will pay it ' +
    'automatically. (Constraint: Open on the bet in the first line. Weave in her job, her debt and her ' +
    'timing obsession through what she does, never through explanation. The Panic Button is one casual ' +
    'line.)\n' +
    '\n' +
    'Beats: Open on the bet, already live: twelve linked accounts have put a huge sum on energy minister ' +
    'Aris Thorne dying tonight, and Clara is staring at it at 23:43; she traces the accounts, writes ' +
    '23:43 on the back of her hand and ignores a text about Leo\'s treatment deposit; Winston Adeyemi ' +
    'leans in with a crossword clue and she answers in one line; she opens an old rulebook to check how ' +
    'the site settles bets and finds a throwaway line about a \'Panic Button\' built for regulators and ' +
    'never used; at 23:50 the generator test drops the lights for four seconds and she times it without ' +
    'comment; at 00:10 the automatic judge declares Thorne dead, citing a statement stamped 00:09; she ' +
    'checks the news and there is nothing.\n' +
    '\n' +
    'Information released: Clara\'s skill and her debt (shown through the text, the lanyard, the burner ' +
    'in her coat), the bet, the Panic Button, the four-second power test, and that a man has been ' +
    'officially declared dead before anyone has reported it.\n' +
    '\n' +
    'What Clara believes at the end: Someone arranged for Thorne to be declared dead before anyone ' +
    'knew he was.\n' +
    '\n' +
    'Closing image or hook: The headlines are empty. She writes 00:10 under 23:43 and underlines both.\n' +
    '\n' +
    'Length and POV reminder: ~3,500 words, close third, past tense, only scenes Clara is in.';

test('the beats of a cell are one per line, or split on the separator Sudowrite uses', () => {
    assert.deepEqual(outline.splitBeats('Open on the bet\nShe traces the accounts'),
        ['Open on the bet', 'She traces the accounts']);
    assert.deepEqual(outline.splitBeats('Open on the bet; she traces the accounts | she writes 23:43'),
        ['Open on the bet', 'she traces the accounts', 'she writes 23:43']);
    assert.deepEqual(outline.splitBeats('\n\nShe traces the accounts\n\n'), ['She traces the accounts']);
    assert.deepEqual(outline.splitBeats(''), []);
});

test('a sheet whose beats are one padded line of clauses gives one beat per clause', () => {
    // A writer's own outline sheet writes the whole chapter's beats as one line,
    // with blank lines after it: the clauses are the beats, not the blank lines.
    assert.deepEqual(outline.splitBeats('Line one is the bet; at 23:44 her phone buzzes\n\n\n\n'),
        ['Line one is the bet', 'at 23:44 her phone buzzes']);
    assert.deepEqual(outline.splitBeats('One beat\n\nAnother beat\n\n\n'), ['One beat', 'Another beat'],
        'one beat per line while the sheet writes more than one');
});

test('a Sudowrite outline block parses into its pieces', () => {
    const { fields, beats } = outline.parseOutlineBlock(CHAPTER_ONE);
    for (const name of ['Goal and obstacle', 'Constraint', 'Information released', 'Belief',
        'Closing image or hook', 'Length and POV', 'POV Character']) {
        assert.ok(name in fields, `the block fills ${name}`);
    }
    assert.equal(fields['Goal and obstacle'],
        'Clara wants to know who is betting on a man\'s death and stop the payout if it is real; ' +
        'obstacle: the bet looks legitimate and the system will pay it automatically.');
    assert.match(fields.Constraint, /^Open on the bet in the first line\./);
    assert.match(fields.Constraint, /one casual line\.$/);
    assert.equal(fields['POV Character'], 'Clara');
    assert.match(fields['Information released'], /^Clara's skill and her debt/);
    assert.equal(fields.Belief, 'Someone arranged for Thorne to be declared dead before anyone knew he was.');
    assert.match(fields['Closing image or hook'], /^The headlines are empty\./);
    assert.equal(fields['Length and POV'], '~3,500 words, close third, past tense, only scenes Clara is in.');
    assert.equal(beats.length, 7);
    assert.equal(beats[0], 'Open on the bet, already live: twelve linked accounts have put a huge sum on ' +
        'energy minister Aris Thorne dying tonight, and Clara is staring at it at 23:43');
    assert.equal(beats[6], 'she checks the news and there is nothing.');
});

test('the block is written back exactly as it was read', () => {
    const { fields, beats } = outline.parseOutlineBlock(CHAPTER_ONE);
    assert.equal(outline.buildOutlineBlock(fields, beats), CHAPTER_ONE);
});

test('a writer\'s own sheet reads its extra sections as fields, not as beats', () => {
    // The sheet a writer brings is its sections one to a line, with blank lines
    // between them: every section is a field of the chapter, and the beats are the
    // clauses of the Beats line alone.
    const block = 'Goal and obstacle: Clara wants the payout stopped; obstacle: the system will pay it. ' +
        '(Constraint: The bet is the first sentence.)\n\n' +
        'Opening line (the hook, in line one): At 23:43, twelve linked accounts bet a fortune.\n\n' +
        'Beats: Line one is the bet; at 23:44 her phone buzzes; at 23:50 the lights drop.\n\n' +
        'Leo thread: His nightly text is funny first and ominous second.\n\n' +
        'Information released: The bet and the four-second test.\n\n' +
        'What Clara believes at the end: Someone arranged it.\n\n' +
        'Closing image or hook: The headlines are empty.\n\n' +
        'Style guardrails: Write every time as digits; no \'not X, but Y\' constructions.\n\n' +
        'Length and POV reminder: ~3,500 words, close third, past tense, only scenes Clara is in.';
    const { fields, beats } = outline.parseOutlineBlock(block);
    assert.deepEqual(beats, ['Line one is the bet', 'at 23:44 her phone buzzes', 'at 23:50 the lights drop.'],
        'the Beats line\'s clauses are the beats');
    assert.equal(fields['Opening line'], 'At 23:43, twelve linked accounts bet a fortune.');
    assert.equal(fields['Leo thread'], 'His nightly text is funny first and ominous second.');
    assert.match(fields['Style guardrails'], /^Write every time as digits;/);
    assert.equal(fields.Constraint, 'The bet is the first sentence.');
    // The label's own brackets are the writer's wording: the block keeps every
    // field and the app writes the plain label back.
    assert.equal(outline.buildOutlineBlock(fields, beats),
        block.replace('Opening line (the hook, in line one):', 'Opening line:'),
        'and the block is written back the same way, one section per line');
    const cell = value => '"' + value.replace(/"/g, '""') + '"';
    const { chapters } = outline.csvToChapters(`Name,Summary\r\n"Chapter 1: Twelve Accounts",${cell(block)}\r\n`);
    assert.deepEqual(chapters[0].beats, beats, 'a sheet of that shape imports the same way');
    assert.equal(chapters[0].title, 'Chapter 1: Twelve Accounts');
});

test('a block with no beats or fields writes nothing rather than empty labels', () => {
    assert.equal(outline.buildOutlineBlock({}, []), '');
    assert.equal(outline.buildOutlineBlock({ Belief: 'That it is over.' }, []),
        'What the POV character believes at the end: That it is over.');
});

test('a scene title is the beat before its colon, or its first words', () => {
    assert.equal(outline.sceneLabel('Open on the bet, already live: twelve linked accounts have put a huge sum'),
        'Open on the bet, already live');
    assert.equal(outline.sceneLabel('She writes 17:30 on her hand'),
        'She writes 17:30 on her hand', 'a time is not read as a label separator');
    assert.equal(outline.sceneLabel('She puts the key in her pocket.'), 'She puts the key in her pocket.');
    const long = outline.sceneLabel('She looks at the laptop clock and then, for the first time, at her own watch ' +
        'and does not move for a long moment');
    assert.ok(long.length <= 61 && long.endsWith('…'), `expected a truncated label, saw ${long}`);
    assert.equal(outline.sceneLabel('   '), '');
});

test('every beat becomes a scene, titled from the sheet when it says so', () => {
    const beats = ['Open on the bet: twelve accounts', 'She traces the accounts'];
    assert.deepEqual(outline.scenesFromBeats(beats), [
        { title: 'Open on the bet', summary: 'Open on the bet: twelve accounts' },
        { title: 'She traces the accounts', summary: 'She traces the accounts' }
    ]);
    assert.deepEqual(outline.scenesFromBeats(beats, ['The bet', 'The trace']), [
        { title: 'The bet', summary: 'Open on the bet: twelve accounts' },
        { title: 'The trace', summary: 'She traces the accounts' }
    ]);
    assert.deepEqual(outline.scenesFromBeats(['She waits', 'She waits']).map(scene => scene.title),
        ['She waits', 'She waits (2)'], 'two beats that read the same both keep a scene');
});

test('the outline wording sets the POV, the tense and the POV character', () => {
    assert.deepEqual(outline.povSettings({ 'Length and POV': '~3,650 words, close third, past tense, only scenes Leo is in.' }),
        { pov: '3rd person limited', tense: 'past', povCharacter: 'Leo' });
    assert.deepEqual(outline.povSettings({ 'Length and POV': 'first person, present tense, Nadia' }),
        { pov: '1st person', tense: 'present' });
    assert.deepEqual(outline.povSettings({ 'Length and POV': 'omniscient, past tense', 'POV Character': 'Clara' }),
        { pov: 'omniscient', tense: 'past', povCharacter: 'Clara' });
});

test('an exported row carries the block, the fields and the scenes', () => {
    const chapter = {
        title: 'Chapter 1: Twelve Accounts',
        fields: {
            'Goal and obstacle': 'Stop the payout.',
            Constraint: 'Open on the bet.',
            'Information released': 'The bet.',
            Belief: 'Someone planned it.',
            'Closing image or hook': 'She underlines both times.',
            'Length and POV': '~3,500 words, close third, past tense, only scenes Clara is in.',
            'POV Character': 'Clara'
        }
    };
    const scenes = [
        { title: 'Open on the bet', summary: 'Open on the bet, already live: twelve accounts' },
        { title: 'The whiteboard', summary: 'She writes 23:43 on the back of her hand' }
    ];
    const row = outline.chapterToRow(chapter, scenes);
    assert.equal(row.Name, 'Chapter 1: Twelve Accounts');
    assert.equal(row['Goal and obstacle'], 'Stop the payout.');
    assert.equal(row[outline.BEATS_COLUMN], 'Open on the bet, already live: twelve accounts\n' +
        'She writes 23:43 on the back of her hand');
    assert.equal(row[outline.SCENES_COLUMN], 'Open on the bet\nThe whiteboard');
    assert.equal(row[outline.SUMMARY_COLUMN],
        'Goal and obstacle: Stop the payout. (Constraint: Open on the bet.)\n\n' +
        'Beats: Open on the bet, already live: twelve accounts; She writes 23:43 on the back of her hand\n\n' +
        'Information released: The bet.\n\n' +
        'What Clara believes at the end: Someone planned it.\n\n' +
        'Closing image or hook: She underlines both times.\n\n' +
        'Length and POV reminder: ~3,500 words, close third, past tense, only scenes Clara is in.');

    // A scene the app never summarised falls back to its title, so no beat is lost.
    const bare = outline.chapterToRow({ title: 'Chapter 2' }, [{ title: 'Only a title' }]);
    assert.equal(bare[outline.BEATS_COLUMN], 'Only a title');
    assert.equal(bare[outline.SUMMARY_COLUMN], 'Beats: Only a title');
});

test('the sheet header is the block columns, then the fields, then the scenes', () => {
    const text = outline.chaptersToCsv([outline.chapterToRow({ title: 'Chapter 1\nwith a line break' }, [])]);
    assert.ok(text.endsWith('\r\n'), 'lines end with CRLF');
    assert.deepEqual(text.split('\r\n')[0].split(','), outline.COLUMNS);
    assert.match(text, /"Chapter 1\nwith a line break"/, 'an embedded newline is quoted');
});

test('a Sudowrite sheet with only Name and Summary imports its fields and beats', () => {
    const sheet = 'Name,Summary\r\n' +
        '"Chapter 1: Twelve Accounts","' + CHAPTER_ONE.replace(/"/g, '""') + '"\r\n' +
        'Chapter 2: The Number on the Whiteboard,"Beats: Open on the smell of peppermint; Pike checks the logs"\r\n' +
        ',\r\n';
    const { chapters } = outline.csvToChapters(sheet);
    assert.equal(chapters.length, 2, 'a row with no Name is skipped');
    assert.equal(chapters[0].title, 'Chapter 1: Twelve Accounts');
    assert.equal(chapters[0].fields['POV Character'], 'Clara');
    assert.equal(chapters[0].beats.length, 7);
    assert.deepEqual(chapters[0].sceneTitles, []);
    assert.deepEqual(chapters[1].fields, {});
    assert.deepEqual(chapters[1].beats, ['Open on the smell of peppermint', 'Pike checks the logs']);
});

test('a row keeps its own columns, and uses the block only to fill the gaps', () => {
    const sheet = 'Name,Summary,Constraint,Belief,Beats,Scenes\r\n' +
        '"Chapter 3: Before the First Call","' + CHAPTER_ONE.replace(/"/g, '""') + '",' +
        '"Explain the deadline in two lines.","Someone knew.","One beat","The first call"\r\n';
    const { chapters } = outline.csvToChapters(sheet);
    const [chapter] = chapters;
    assert.equal(chapter.fields.Constraint, 'Explain the deadline in two lines.', 'the column wins');
    assert.equal(chapter.fields.Belief, 'Someone knew.');
    assert.match(chapter.fields['Goal and obstacle'], /^Clara wants to know/, 'the block fills the rest');
    assert.equal(chapter.fields['POV Character'], 'Clara');
    assert.deepEqual(chapter.beats, ['One beat']);
    assert.deepEqual(chapter.sceneTitles, ['The first call']);
});

test('scene titles from the sheet are only used when they match the beats', () => {
    const row = 'Name,Beats,Scenes\r\nChapter 4,"One beat\nTwo beats","A title"\r\n';
    const { chapters } = outline.csvToChapters(row);
    assert.deepEqual(chapters[0].sceneTitles, [], 'one title for two beats is ignored');
});

test('an exported outline imports back to the same chapters and scenes', () => {
    const chapter = {
        title: 'Chapter 1: Twelve Accounts',
        fields: { 'Goal and obstacle': 'Stop the payout.', Constraint: 'Open on the bet.', 'POV Character': 'Clara' }
    };
    const scenes = [{ title: 'Open on the bet', summary: 'Open on the bet, already live: twelve accounts' },
        { title: 'The whiteboard', summary: 'She writes 23:43 on the back of her hand' }];
    const text = outline.chaptersToCsv([
        outline.chapterToRow(chapter, scenes),
        outline.chapterToRow({ title: 'Chapter 2: Two Halves', fields: {} },
            [{ title: 'The drive', summary: '' }])
    ]);
    const { chapters } = outline.csvToChapters(text);
    assert.equal(chapters.length, 2);
    assert.equal(chapters[0].title, chapter.title);
    assert.deepEqual(chapters[0].fields, chapter.fields);
    assert.deepEqual(chapters[0].beats, scenes.map(scene => scene.summary));
    assert.deepEqual(chapters[0].sceneTitles, scenes.map(scene => scene.title));
    assert.equal(chapters[1].title, 'Chapter 2: Two Halves');
    assert.deepEqual(chapters[1].beats, ['The drive'], 'a scene with no summary is its own beat');
    assert.deepEqual(chapters[1].sceneTitles, ['The drive']);
});

test('a chapter reads its own beats and scene titles off its fields', () => {
    assert.deepEqual(outline.beatsIn({ Beats: 'One beat\nTwo beats' }), ['One beat', 'Two beats']);
    assert.deepEqual(outline.beatsIn({ Beats: 'One beat; two beats' }), ['One beat', 'two beats'],
        'a single line splits on the separator the outline uses');
    assert.deepEqual(outline.beatsIn({ Beats: '  \n \n' }), [], 'blank lines are not beats');
    assert.deepEqual(outline.beatsIn({}), []);
    assert.deepEqual(outline.beatsIn(undefined), []);
    assert.deepEqual(outline.sceneTitlesIn({ Scenes: 'The bet\nThe trace' }), ['The bet', 'The trace']);
    assert.deepEqual(outline.sceneTitlesIn({}), []);
});

test('a chapter with beats but no scenes yet exports the outline it carries', () => {
    const chapter = {
        title: 'Chapter 5: Before the First Call',
        fields: {
            Beats: 'One beat\nTwo beats',
            Scenes: 'The bet\nThe trace',
            'Information released': 'The bet is live.'
        }
    };
    const row = outline.chapterToRow(chapter, []);
    assert.equal(row.Beats, 'One beat\nTwo beats');
    assert.equal(row.Scenes, 'The bet\nThe trace', 'the titles the chapter is holding come out too');
    assert.equal(row['Information released'], 'The bet is live.');
    assert.equal(row.Summary, 'Beats: One beat; Two beats\n\nInformation released: The bet is live.');

    // Once the chapter has scenes, the sheet describes them instead.
    const withScenes = outline.chapterToRow(chapter, [
        { title: 'The bet', summary: 'One beat, rewritten' },
        { title: 'The trace', summary: 'Two beats' }
    ]);
    assert.equal(withScenes.Beats, 'One beat, rewritten\nTwo beats', 'the scenes are the beats');
    assert.equal(withScenes.Scenes, 'The bet\nThe trace');
    assert.equal(withScenes.Summary, 'Beats: One beat, rewritten; Two beats\n\nInformation released: The bet is live.');
});

test('scene titles are left to the beats when the lists do not line up', () => {
    assert.deepEqual(outline.scenesFromBeats(['One beat', 'Two beats'], ['Only one']).map(scene => scene.title),
        ['One beat', 'Two beats'], 'one title for two beats is ignored');
    assert.deepEqual(outline.scenesFromBeats(['One beat', 'Two beats']).map(scene => scene.title),
        ['One beat', 'Two beats'], 'no titles at all reads from the beats');
});

// The plan the model reads is the writer's own text: not split on a separator,
// re-joined or relabelled, so a plan that is a braindump reaches the model as the
// prose it is, and the named boxes ride along after it as written.
test('a chapter\'s plan goes to the model as the writer wrote it', () => {
    const braindump = 'Clara is at her desk at 23:43 and the bet is already live.\n' +
        'She writes the time on the back of her hand and ignores the text about Leo.\n' +
        'The lights go out for four seconds and she times it without saying anything.';
    assert.equal(outline.planText({ Beats: braindump }), braindump,
        'a braindump is carried whole, line breaks and all');
    assert.equal(outline.planText({ Beats: 'Open on the bet; she traces the accounts' }),
        'Open on the bet; she traces the accounts', 'and clauses are not split into beats');
    assert.equal(outline.planText({ Beats: '  \n\n She traces the accounts \n' }), 'She traces the accounts',
        'only the surrounding space goes');
    assert.equal(outline.planText({}), '');
    assert.equal(outline.planText(undefined), '');
    assert.equal(outline.planText({ Beats: '   ' }), '');

    // The other boxes follow the plan, each under its own name, in the sheet's
    // order; the columns that are not fields (Scenes) are not the model's business.
    const fields = {
        Beats: braindump,
        'Length and POV': '~3,500 words, close third, past tense',
        Constraint: 'Open on the bet in the first line.',
        Scenes: 'The bet\nThe trace'
    };
    assert.equal(outline.planText(fields),
        braindump + '\n\nConstraint: Open on the bet in the first line.\n' +
        '\nLength and POV: ~3,500 words, close third, past tense',
        'the boxes ride along after the plan, in the sheet\'s own order');

    assert.equal(outline.planText(fields, ''), 'Constraint: Open on the bet in the first line.\n' +
        '\nLength and POV: ~3,500 words, close third, past tense',
        'a caller holding no plan of its own carries the boxes alone');
    assert.equal(outline.planText(fields, 'The plan, as the panel holds it'),
        'The plan, as the panel holds it\n\nConstraint: Open on the bet in the first line.\n' +
        '\nLength and POV: ~3,500 words, close third, past tense',
        'and the text the caller holds is the plan');
});
