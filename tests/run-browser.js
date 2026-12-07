const { spawn } = require('node:child_process');
const path = require('node:path');
const readline = require('node:readline');

const smoke = ['smoke.js'];
const ui = ['ui-generation.js', 'ui-generation-retry.js', 'ui-move-scene.js', 'ui-sidebar.js',
    'ui-projects.js', 'unit-compendium.js', 'unit-normalizeOrders.js', 'unit-saveScene.js', 'ui-project-data.js',
    'ui-motion.js', 'ui-save-db.js', 'ui-mobile.js', 'ui-compendium-panels.js', 'ui-compendium-csv.js',
    'ui-outline-csv.js', 'ui-chapter-scenes.js', 'ui-chapter-draft.js', 'ui-story-details.js', 'ui-story-bible.js',
    'ui-context-budget.js', 'ui-beat-suggestions.js', 'ui-draft-feedback.js', 'ui-model-budget.js',
    'ui-ai-provider-status.js',
    'ui-brainstorm.js', 'ui-rewrite.js', 'ui-find-replace.js', 'ui-summary.js', 'ui-batching.js'];
const mode = process.argv[2];
const scripts = mode === 'smoke' ? smoke : mode === 'ui' ? ui : mode ? [mode] : [...smoke, ...ui];

function waitForServer(server) {
    const lines = readline.createInterface({ input: server.stdout });
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('App server did not start')), 10000);
        server.once('error', reject);
        server.once('exit', code => {
            clearTimeout(timer);
            reject(new Error(`App server exited with code ${code}`));
        });
        lines.on('line', line => {
            const url = line.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
            if (url) {
                clearTimeout(timer);
                resolve(url + '/main.html');
            }
        });
    });
}

async function run() {
    const server = process.env.APP_URL ? null : spawn(process.execPath, [
        path.join(__dirname, '..', 'dev-server.js')
    ], { stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, PORT: '0' } });
    try {
        const url = process.env.APP_URL || await waitForServer(server);
        for (const script of scripts) {
            await new Promise((resolve, reject) => {
                const processEnv = { ...process.env, APP_URL: url };
                const child = spawn(process.execPath, [path.join(__dirname, script)], { env: processEnv, stdio: 'inherit' });
                child.once('error', reject);
                child.once('exit', code => code === 0 ? resolve() : reject(new Error(`${script} failed (${code})`)));
            });
        }
    } finally {
        server?.kill();
    }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
