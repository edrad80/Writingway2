// The story bible: the prompts each Generate button sends, and the answers it
// reads back into characters, worldbuilding entries and outline rows.
const assert = require('node:assert/strict');
const { test } = require('node:test');

// The modules are browser IIFEs that hang themselves off `window`, so give them
// one, in the order main.html loads them. instructions.js comes first: the story
// bible's step prompts are built when it loads.
function load() {
    global.window = {};
    for (const file of ['instructions', 'csv-format', 'compendium-csv', 'outline-csv', 'story-details', 'story-bible']) {
        require(`../src/modules/${file}.js`);
    }
    const modules = {
        bible: global.window.StoryBible,
        details: global.window.StoryDetails,
        csv: global.window.CompendiumCsv
    };
    // `window` stays: the modules read it while they work.
    return modules;
}

const { bible, details, csv } = load();

const CHARACTER_ANSWER = `Name: Mira Vance
Role: Protagonist
Summary: A harbour pilot who cannot swim.
Pronouns: she/her
Groups: The Harbour Watch; the Vance family
Other Names: Vee
Personality: Dry, watchful, kind when it costs her nothing.
Motivations: She wants the bell rung at midnight, and the record put straight.
Internal Conflict: She would have to admit what she did the night of the wreck.
Character Arc: From holding the town at arm's length to standing in the middle of it.
Physical Description: Tall, weather-beaten, salt in her hair.
Dialogue Style: Short sentences, questions instead of answers.
Description: She keeps her father's tide tables in the wheelhouse.

Name: Thorne
Role: Antagonist
Summary: The man the town believes drowned.
Motivations: To keep the account books shut.
Strengths: He is patient, and he was always well liked.
Description: He has been
living above the chandlery
for six weeks.`;

test('a generated cast reads back as one entry per character', () => {
    const [mira, thorne] = bible.parseCharacters(CHARACTER_ANSWER);
    assert.equal(mira.title, 'Mira Vance');
    assert.equal(mira.category, 'characters');
    assert.equal(mira.summary, 'A harbour pilot who cannot swim.');
    assert.deepEqual(mira.tags, []);
    assert.equal(mira.fields.Pronouns, 'she/her');
    assert.equal(mira.fields.Groups, 'The Harbour Watch; the Vance family');
    assert.equal(mira.fields['Internal Conflict'],
        'She would have to admit what she did the night of the wreck.');
    assert.equal(mira.fields['Other Names'], 'Vee');
    assert.equal(thorne.title, 'Thorne', 'the second block is its own character');
    assert.equal(thorne.fields.Motivations, 'To keep the account books shut.');
    assert.equal(thorne.fields['Character Arc'], undefined, 'a field left out stays out');
    assert.equal(thorne.fields.Description,
        'He has been living above the chandlery for six weeks.',
        'a value that runs over a line keeps going');
});

test('a cast with no Name line, or no answer at all, yields nothing', () => {
    assert.deepEqual(bible.parseCharacters('Mira Vance is a harbour pilot.'), []);
    assert.deepEqual(bible.parseCharacters(''), []);
    assert.deepEqual(bible.parseCharacters('   \n  '), []);
});

test('worldbuilding is filed by its Category, or else by its Role', () => {
    const answer = `Name: The Bell Docks
Category: places
Role: setting
Summary: Where the town keeps its boats.
Sensory Description: Tar, rope and cold iron.
Location: The north end of the harbour, under the bell tower.

Name: The Tide Almanac
Role: technology
Description: A printed table of tides and debts.
Effect on Society: Every pilot in the town sails by it.

Name: The Wreck of the Marigold
Role: key_event
When it happened: Eleven years before the story opens.
What happened: Twelve men drowned and one body was never found.
Implications: Nobody in the town agrees on what the bell was ringing for.`;

    const [docks, almanac, wreck] = bible.parseWorldbuilding(answer);
    assert.equal(docks.category, 'places', 'the Category column decides');
    assert.equal(almanac.category, 'items', 'a technology is an item');
    assert.equal(wreck.category, 'lore', 'a key event is lore');
    assert.equal(docks.fields.Role, 'setting', 'the Role is kept as a field');
    assert.equal(docks.fields.Category, undefined, 'the Category is the entry, not a field');
    assert.equal(almanac.fields['Effect on Society'], 'Every pilot in the town sails by it.');
    assert.equal(wreck.fields['What happened'], 'Twelve men drowned and one body was never found.');
    assert.equal(wreck.summary, '', 'no Summary line, no summary');
});

test('an unknown Category falls back to the one its Role names', () => {
    const [place] = bible.parseWorldbuilding('Name: The Salt House\nCategory: building\nRole: setting');
    assert.equal(place.category, 'places');
    const [thing] = bible.parseWorldbuilding('Name: The Almanac\nCategory: technology\nRole: technology');
    assert.equal(thing.category, 'items', 'a known role word is a category too');
    const [lore] = bible.parseWorldbuilding('Name: The Marigold\nCategory: characters\nRole: key_event');
    assert.equal(lore.category, 'lore', 'a category outside the worldbuilding half is ignored');
});

test('a generated outline reads back as chapters with their beats', () => {
    const answer = `Name: 1 - Twelve Accounts
Goal and obstacle: Clara wants to know who is betting on the dead. (Constraint: Open on the bet, already live.)
Beats: Open on the bet, already live; Clara counts the accounts twice; she checks the news and there is nothing.
Information released: The ledger is in Thorne's handwriting.
What Clara believes at the end: Someone arranged for Thorne to be declared dead before anyone knew he was.
Closing image or hook: The bell rings twice, at midnight.
Length and POV reminder: ~3,500 words, close third, past tense, only scenes Clara is in.

Name: 2 - The Number on the Whiteboard
Goal and obstacle: Leo wants the board wiped.
Beats: Leo maps St. Jude in his head.
Length and POV reminder: ~2,500 words, first person, present tense.`;

    const chapters = bible.parseOutline(answer);
    assert.equal(chapters.length, 2);
    const [one, two] = chapters;
    assert.equal(one.title, '1 - Twelve Accounts');
    assert.equal(one.fields['Goal and obstacle'], 'Clara wants to know who is betting on the dead.');
    assert.equal(one.fields.Constraint, 'Open on the bet, already live.');
    assert.equal(one.fields['POV Character'], 'Clara', 'the belief label names the point of view');
    assert.equal(one.fields.Belief,
        'Someone arranged for Thorne to be declared dead before anyone knew he was.');
    assert.equal(one.fields['Closing image or hook'], 'The bell rings twice, at midnight.');
    assert.equal(one.fields['Length and POV'], '~3,500 words, close third, past tense, only scenes Clara is in.');
    assert.deepEqual(one.beats, [
        'Open on the bet, already live',
        'Clara counts the accounts twice',
        'she checks the news and there is nothing.'
    ]);
    assert.deepEqual(one.sceneTitles, [], 'the scene titles come from the beats');
    assert.equal(two.fields['POV Character'], undefined);
    assert.deepEqual(two.beats, ['Leo maps St. Jude in his head.']);
});

test('chapters are numbered when the answer leaves the names out', () => {
    const answer = 'Goal and obstacle: Get in.\nBeats: One beat.\n\n' +
        'Goal and obstacle: Get out.\nBeats: Another beat.';
    const chapters = bible.parseOutline(answer);
    assert.deepEqual(chapters.map(chapter => chapter.title), ['Chapter 1', 'Chapter 2']);
    assert.deepEqual(chapters.map(chapter => chapter.beats), [['One beat.'], ['Another beat.']]);
    assert.deepEqual(bible.parseOutline('No outline here.'), []);
});

test('the prompt carries the notes a step reads, and nothing it does not', () => {
    const values = {
        braindump: 'A harbour town, a bell, a drowned man.',
        synopsis: 'Mira must ring the bell.',
        genre: 'literary mystery',
        style: 'close third, dry'
    };
    const inputs = {
        values,
        characters: [{ title: 'Mira Vance', summary: 'A harbour pilot.' }],
        worldbuilding: [{ title: 'The Bell Docks', summary: 'Where the boats are.' }],
        chapters: [{ title: '1 - Twelve Accounts' }]
    };

    const synopsis = bible.buildPrompt(bible.step('synopsis'), inputs);
    assert.equal(synopsis.length, 2);
    assert.equal(synopsis[0].role, 'system');
    assert.ok(synopsis[0].content.includes('fiction writing app'), 'the system message sets the job');
    assert.ok(synopsis[0].content.includes('reads your answer line by line'),
        'and says why the format is the format: an extra sentence becomes a stray field');
    assert.ok(synopsis[1].content.includes('BRAINDUMP (the writer\'s raw notes):\n' + values.braindump));
    assert.ok(synopsis[1].content.includes('CURRENT SYNOPSIS (write a better one):\n' + values.synopsis));
    assert.ok(synopsis[1].content.includes('GENRE: literary mystery'));
    assert.ok(!synopsis[1].content.includes('CHARACTERS ALREADY ON FILE'),
        'the synopsis does not read the compendium');
    assert.ok(synopsis[1].content.includes('Write the synopsis of this story'));

    const characters = bible.buildPrompt(bible.step('characters'), inputs);
    assert.ok(characters[1].content.includes('CHARACTERS ALREADY ON FILE:\n- Mira Vance — A harbour pilot.'),
        'a step that adds entries is told what is already there');
    assert.ok(characters[1].content.includes('Between three and six characters'));
    assert.ok(characters[1].content.includes('Name: <full name>'), 'the format is spelled out');
    assert.ok(characters[1].content.includes('Keep the names and details the notes already give'),
        'a block step builds on what is on file');
    assert.ok(characters[1].content.includes('invent only what the story needs on the page'),
        'and keeps its invention to what the story will show');

    const world = bible.buildPrompt(bible.step('worldbuilding'), inputs);
    assert.ok(world[1].content.includes('WORLD ELEMENTS ALREADY ON FILE'));
    assert.ok(world[1].content.includes('Category: <places, items or lore>'));
    assert.ok(!world[1].content.includes('STYLE:'), 'the world does not read the style');

    const outline = bible.buildPrompt(bible.step('outline'), inputs);
    assert.ok(outline[1].content.includes('CHAPTERS ALREADY IN THE PROJECT'));
    assert.ok(outline[1].content.includes('- 1 - Twelve Accounts'));
    assert.ok(outline[1].content.includes('Length and POV reminder:'));
    assert.ok(outline[1].content.includes('only scenes <point of view character> is in'));

    const empty = bible.buildPrompt(bible.step('outline'), { values: {} });
    assert.ok(!empty[1].content.includes('BRAINDUMP'), 'a bare project sends the instruction alone');
    assert.ok(empty[1].content.startsWith('Outline this story as chapters.'));
});

test('a step runs when the notes above it are written', () => {
    const values = name => details.filled({ [name]: 'something' });
    assert.deepEqual(bible.ready(bible.step('synopsis'), {}),
        { ok: false, missing: 'Write a braindump, or a synopsis, first' });
    assert.equal(bible.ready(bible.step('synopsis'), values('braindump')).ok, true,
        'a braindump is enough for a synopsis');
    assert.equal(bible.ready(bible.step('characters'), values('synopsis')).ok, true);
    assert.equal(bible.ready(bible.step('outline'), values('synopsis')).ok, true);
    assert.equal(bible.ready(bible.step('worldbuilding'), values('genre')).ok, false,
        'a genre alone is not a story to build from');
    assert.equal(bible.ready(bible.step('worldbuilding'), values('braindump')).ok, true);
    assert.deepEqual(bible.ready(bible.step('outline'), { synopsis: '   ' }).ok, false,
        'a blank field is not an input');
    assert.equal(bible.step('nonsense'), null);
});

test('the steps run in the order the story is built', () => {
    assert.deepEqual(bible.STEPS.map(step => step.id),
        ['synopsis', 'characters', 'worldbuilding', 'outline']);
    assert.deepEqual(bible.STEPS.map(step => step.button), [
        'Generate synopsis', 'Generate characters', 'Generate worldbuilding', 'Generate outline'
    ]);
    bible.STEPS.forEach(step => {
        assert.ok(step.hint && step.missing, `${step.id} says what it does and what it waits for`);
        assert.ok(bible.INSTRUCTIONS[step.id], `${step.id} has an instruction`);
    });
    // Every field a format asks for is explained.
    for (const name of bible.CHARACTER_FORMAT.concat(bible.WORLD_FORMAT)) {
        assert.ok(bible.FIELD_HINT[name], `${name} is explained to the model`);
    }
    assert.ok(bible.INSTRUCTIONS.characters.includes('Strengths'), 'the character sheet fields are asked for');
    assert.ok(bible.INSTRUCTIONS.worldbuilding.includes('Who owns this item'));
    assert.ok(!bible.INSTRUCTIONS.characters.includes('Relationship to Protagonist'),
        'the format stays short enough for the model to follow');

    // Everything asked for is a column the app already edits and exports, so a
    // generated entry looks like an imported one.
    const core = new Set(['Summary', 'Category', 'Tags', 'Notes']);
    for (const name of bible.CHARACTER_FORMAT.filter(field => !core.has(field))) {
        assert.ok(csv.CHARACTER_COLUMNS.includes(name), `${name} is a character sheet column`);
    }
    for (const name of bible.WORLD_FORMAT.filter(field => !core.has(field))) {
        assert.ok(csv.WORLD_COLUMNS.includes(name), `${name} is a worldbuilding sheet column`);
    }
});

// The bible as a prose prompt carries it: the cast, the world and the chapter's
// own plan, so a passage keeps to the story whether or not the beat names anything.
const appOf = (over = {}) => ({ currentProject: { id: 'p1' }, currentScene: null, chapters: [], ...over });

function withCompendium(entries, chapters = []) {
    global.db = {
        compendium: { where: () => ({ equals: () => ({ toArray: async () => entries }) }) },
        chapters: { get: async id => chapters.find(chapter => chapter.id === id) || null }
    };
}

const MIRA = {
    id: 'c1', projectId: 'p1', category: 'characters', title: 'Mira Vance',
    summary: 'A harbour pilot who cannot swim.', fields: { Role: 'Protagonist' }, body: ''
};
const BELL = {
    id: 'c2', projectId: 'p1', category: 'places', title: 'The Drowned Bell',
    summary: '', fields: {}, body: 'A bell that rings under the water.\nNobody has seen it.'
};
const CHAPTER = {
    id: 'ch1', projectId: 'p1', title: 'Twelve Accounts',
    fields: { Beats: 'Mira counts the books\nThorne arrives', 'Closing image or hook': 'The bell rings' }
};

test('the cast and the world ride with every passage, one line each', async () => {
    withCompendium([MIRA, BELL]);
    const block = await bible.promptText(appOf());
    assert.ok(block.startsWith('THE STORY BIBLE'), `the block names what it is (${block.slice(0, 40)})`);
    assert.ok(block.includes('keep these names and facts, and do not contradict them'),
        'and says what to do with it');
    assert.equal(block.includes('CAST:\n- Mira Vance — A harbour pilot who cannot swim.'), true,
        'a character is one line, from its summary');
    assert.ok(block.includes('- The Drowned Bell (places) — A bell that rings under the water.'),
        'a world element says which half it is, and reads the first line of its body');
    assert.ok(!block.includes('Nobody has seen it.'), 'the rest of the entry is left to the references');
    assert.ok(!block.includes('Role:'), 'and its fields are not copied in');
});

test('the chapter being written carries its own plan, so a passage serves it', async () => {
    withCompendium([MIRA], [CHAPTER]);
    const forScene = await bible.promptText(appOf({ currentScene: { id: 's1', chapterId: 'ch1' } }));
    assert.ok(forScene.includes('THE CHAPTER BEING WRITTEN ("Twelve Accounts")'),
        'the chapter is named');
    assert.ok(forScene.includes('Mira counts the books\nThorne arrives'),
        'with the plan the outline gave it, carried as the writer wrote it');
    assert.ok(forScene.includes('Closing image or hook: The bell rings'));

    // The chapter draft knows which chapter it is on, so it says so itself.
    const passed = await bible.promptText(appOf({ currentScene: { id: 's1', chapterId: 'other' } }),
        { chapter: CHAPTER, fields: CHAPTER.fields });
    assert.equal(passed, forScene, 'a chapter passed in is the one used');
    const onlyPlan = await bible.promptText(appOf(), { chapter: CHAPTER });
    assert.ok(onlyPlan.includes('Mira counts the books'), 'the plan is read from the chapter when ' +
        'the caller passes none');
});

test('a prompt that carries the cast and the world is sent none of the bible', async () => {
    withCompendium([MIRA, BELL], [CHAPTER]);
    const app = appOf({ currentScene: { id: 's1', chapterId: 'ch1' } });
    assert.equal(await bible.promptText(app, { skip: ['characters', 'worldbuilding'] }), '',
        'the prompt has the story\'s settled facts in it, and the plan would be a note rather than the bible');
    const worldLeft = await bible.promptText(app, { skip: ['characters'] });
    assert.ok(worldLeft.startsWith('THE STORY BIBLE'),
        'a prompt that names one of them still gets the other');
    assert.ok(worldLeft.includes('- The Drowned Bell (places)'), 'the part it did not name');
    assert.ok(!worldLeft.includes('Mira Vance'), 'and not the part it did');

    // A prompt that asks for the chapter's plan by name carries it itself, so the
    // block is not sent it a second time either.
    const planTaken = await bible.promptText(app, { skip: ['plan'] });
    assert.ok(planTaken.startsWith('THE STORY BIBLE'),
        'a prompt that names the plan still gets the rest of the bible');
    assert.ok(planTaken.includes('- Mira Vance'), 'the cast it did not name');
    assert.ok(!planTaken.includes('THE CHAPTER BEING WRITTEN'), 'and not the plan it did');

    // With nothing of the cast and the world to send, the plan is the chapter's own
    // block: it goes without the heading that names a story bible.
    withCompendium([], [CHAPTER]);
    const planAlone = await bible.promptText(app, { skip: ['characters'] });
    assert.ok(planAlone.startsWith('THE CHAPTER BEING WRITTEN ("Twelve Accounts"), whose plan'),
        `the plan goes on its own (${planAlone.slice(0, 40)})`);
});

test('a caller that wants only what the story has settled leaves the plan out', async () => {
    withCompendium([MIRA, BELL], [CHAPTER]);
    const app = appOf({ currentScene: { id: 's1', chapterId: 'ch1' } });
    const plain = await bible.promptText(app, { plan: false });
    assert.ok(plain.includes('CAST:\n- Mira Vance — A harbour pilot who cannot swim.'),
        'the cast still rides with it');
    assert.ok(plain.includes('- The Drowned Bell (places)'), 'and the world');
    assert.ok(!plain.includes('THE CHAPTER BEING WRITTEN'),
        'but the plan is left out: it is there to be written to, and this caller writes no passage');
    withCompendium([], [CHAPTER]);
    assert.equal(await bible.promptText(app, { plan: false }), '',
        'so a project with nothing but a plan has nothing to send');
});

test('a project with no bible adds nothing to the prompt', async () => {
    withCompendium([]);
    assert.equal(await bible.promptText(appOf()), '', 'no cast, no world, no chapter');
    withCompendium([MIRA]);
    assert.equal(await bible.promptText({ currentProject: null }), '', 'and no project at all');
    withCompendium([], [{ id: 'ch1', title: 'Empty', fields: {} }]);
    assert.equal(await bible.promptText(appOf({ currentScene: { chapterId: 'ch1' } })), '',
        'a chapter with no plan of its own adds nothing');
});

test('a long entry is one line, cut to what the block can carry', () => {
    const long = bible.bibleLine({ category: 'lore', title: 'The Ledger', summary: 'x'.repeat(400) });
    assert.equal(long.length, '- The Ledger (lore) — '.length + 241,
        'the line is cut at the block limit, with an ellipsis');
    assert.ok(long.endsWith('…'));
    assert.equal(bible.bibleLine({ category: 'characters', title: 'Thorne' }), '- Thorne',
        'an entry with nothing said is still named');
});

test('an entry the editor wrote carries its whole sheet, not its name alone', () => {
    // A character the Compendium editor wrote keeps its text in its sheet fields:
    // it has no summary and no body, so the sheet is the only place it is described.
    // A model sent the bare name cannot keep to the character it never read.
    const clara = {
        category: 'characters', title: 'Clara Vance', summary: '', body: '',
        fields: {
            Role: 'protagonist',
            Personality: 'Precise, dry and watchful.',
            'Dialogue Style': 'Clipped, exact and time-stamped.'
        }
    };
    assert.equal(bible.bibleLine(clara),
        '- Clara Vance\n  Role: protagonist\n  Personality: Precise, dry and watchful.\n' +
        '  Dialogue Style: Clipped, exact and time-stamped.',
        'every field goes under the entry\'s name, one per line, in the sheet\'s own order');

    // Nothing of the sheet is cut: half a rule is worse than none.
    const long = 'x'.repeat(400);
    assert.equal(bible.bibleLine({ category: 'lore', title: 'Aegis', fields: { History: long } }),
        `- Aegis (lore)\n  History: ${long}`,
        'and a field the writer made long is carried as the writer wrote it');

    // A field written over several lines keeps its shape, under the entry it belongs to.
    assert.equal(bible.bibleLine({
        category: 'lore', title: 'The Syndicate', fields: { Goals: 'Rule the market.\nOwn the board.' }
    }), '- The Syndicate (lore)\n  Goals: Rule the market.\n  Own the board.');

    // An entry that described itself is carried by that description, and its sheet is
    // not copied in beside it: the summary is what the writer wrote it for.
    assert.equal(bible.bibleLine({
        category: 'characters', title: 'Mira', summary: 'A harbour pilot who cannot swim.',
        fields: { Role: 'protagonist' }
    }), '- Mira — A harbour pilot who cannot swim.');

    // An entry with an empty sheet is still named.
    assert.equal(bible.bibleLine({ category: 'items', title: 'The Key', fields: { Role: '' } }),
        '- The Key (items)');
});

test('the block a passage is sent carries the cast\'s sheets, not a list of names', async () => {
    withCompendium([{
        id: 'c9', projectId: 'p1', category: 'characters', title: 'Clara Vance',
        summary: '', body: '', fields: { Role: 'protagonist', Personality: 'Precise and dry.' }
    }, {
        id: 'c10', projectId: 'p1', category: 'places', title: 'The Drowned Bell',
        summary: '', body: '', fields: { 'Sensory Description': 'Rings under the water.' }
    }]);
    const block = await bible.promptText(appOf());
    assert.ok(block.includes('CAST:\n- Clara Vance\n  Role: protagonist\n  Personality: Precise and dry.'),
        'a character rides with the passage as its sheet');
    assert.ok(block.includes('- The Drowned Bell (places)\n  Sensory Description: Rings under the water.'),
        'and a place keeps the half it belongs to, above its sheet');
});
