// The outline manager's scene plan: which beats a chapter's outline lands as new
// scenes, and which land on a scene the chapter already has.
const assert = require('node:assert/strict');
const { test } = require('node:test');

// The modules are browser IIFEs that hang themselves off `window`, so give them
// one, in the order main.html loads them.
function load() {
    global.window = {};
    for (const file of ['csv-format', 'outline-csv', 'outline-manager']) {
        require(`../src/modules/${file}.js`);
    }
    return { csv: global.window.OutlineCsv, outline: global.window.OutlineManager };
}

const { csv, outline } = load();

const held = (...rows) => rows.map((row, index) => ({ id: `s${index}`, order: index, ...row }));

// What the plan came to, as the button reports it.
const counted = plan => ({
    added: plan.filter(item => !item.scene).length,
    changed: plan.filter(item => item.scene).length
});

test('a beat whose scene is already there lands on it, and a new beat is added', () => {
    const plan = outline.planScenes(csv.scenesFromBeats(['One beat', 'Two beats', 'Three beats']),
        held({ title: 'One beat', summary: 'One beat' }, { title: 'Two beats', summary: 'Two beats' }));
    assert.deepEqual(counted(plan), { added: 1, changed: 2 });
    assert.deepEqual(plan.slice(0, 2).map(item => item.scene && item.scene.id), ['s0', 's1']);
    assert.equal(plan[2].scene, null, 'the third beat has no scene yet');
    assert.equal(plan[2].title, 'Three beats');
});

test('a scene that was renamed is found by the beat it still plays', () => {
    const plan = outline.planScenes(csv.scenesFromBeats(['One beat', 'Two beats']),
        held({ title: 'The renamed scene', summary: 'Two beats' }));
    assert.deepEqual(counted(plan), { added: 1, changed: 1 });
    assert.equal(plan[0].scene, null);
    assert.equal(plan[1].scene.title, 'The renamed scene', 'the beat keeps its scene rather than copying it');
});

test('a scene is only claimed once, however many beats read the same', () => {
    const plan = outline.planScenes(csv.scenesFromBeats(['She waits', 'She waits']),
        held({ title: 'She waits', summary: 'She waits' }));
    assert.deepEqual(counted(plan), { added: 1, changed: 1 });
    assert.deepEqual(plan.map(item => item.title), ['She waits', 'She waits (2)']);
});

test('a beat compared with its words alone still matches a rewrapped line', () => {
    const plan = outline.planScenes(csv.scenesFromBeats(['She reads the letter and says nothing']),
        held({ title: 'The letter', summary: 'She reads the letter and\nsays nothing' }));
    assert.deepEqual(counted(plan), { added: 0, changed: 1 });
});

test('a chapter with no beats plans nothing', () => {
    assert.deepEqual(outline.planScenes([], held({ title: 'Only scene', summary: '' })), []);
    assert.equal(outline.planScenes(csv.scenesFromBeats([]), []).length, 0);
});

test('an outline row is given the id its name makes, and keeps it however often it is imported', () => {
    assert.equal(outline.rowId('Chapter 1: Twelve Accounts'), 'orow-chapter-1-twelve-accounts',
        'the id is the name, slugged');
    assert.equal(outline.rowId('Chapter 1: Twelve Accounts',
        [{ id: 'orow-chapter-1-twelve-accounts', name: 'Chapter 1: Twelve Accounts' }]),
    'orow-chapter-1-twelve-accounts', 'the row it already is keeps its own id');
    assert.equal(outline.rowId('Act I', [{ id: 'orow-act-i', name: 'Act II' }]),
        'orow-act-i-2', 'a name that would take another row\'s id keeps one of its own');
    assert.equal(outline.rowId('', []), 'orow-row', 'a row with no name still has an id');
});
