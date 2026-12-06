// Local development server: serves the static app and the same API handlers
// that run on Vercel. Uses PGlite when DATABASE_URL is not set.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = __dirname;
const TYPES = {
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
    '.png': 'image/png', '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.md': 'text/markdown; charset=utf-8'
};

const routes = {
    '/api/login': require('./api/login'),
    '/api/logout': require('./api/logout'),
    '/api/session': require('./api/session'),
    '/api/ai': require('./api/ai'),
    '/api/runtime-info': require('./api/runtime-info'),
    '/api/scene-save': require('./api/scene-save'),
    '/api/project-delete': require('./api/project-delete'),
    '/api/project-restore': require('./api/project-restore')
};
const dbTable = require('./api/db/[table]');

function send(res, status, body, type) {
    res.statusCode = status;
    res.setHeader('Content-Type', type || 'text/plain; charset=utf-8');
    res.end(body);
}

function serveStatic(req, res, pathname) {
    const relative = pathname === '/' ? 'main.html' : decodeURIComponent(pathname).replace(/^\/+/, '');
    const file = path.resolve(ROOT, relative);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
        send(res, 404, 'Not found');
        return;
    }
    send(res, 200, fs.readFileSync(file), TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream');
}

const server = http.createServer((req, res) => {
    const { pathname } = new URL(req.url, 'http://localhost');
    if (pathname.startsWith('/api/')) {
        if (pathname.startsWith('/api/db/')) {
            req.query = { table: pathname.slice('/api/db/'.length) };
            dbTable(req, res);
            return;
        }
        const route = routes[pathname];
        if (!route) {
            send(res, 404, JSON.stringify({ ok: false, error: 'Unknown endpoint' }), 'application/json; charset=utf-8');
            return;
        }
        route(req, res);
        return;
    }
    serveStatic(req, res, pathname);
});

const port = Number(process.env.PORT || 8000);
server.listen(port, () => {
    const address = server.address();
    console.log(`Writingway dev server running at http://127.0.0.1:${address.port}`);
});
