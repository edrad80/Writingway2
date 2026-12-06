/**
 * Database client for the hosted app.
 *
 * Replaces the previous Dexie/IndexedDB store with a remote client that keeps
 * the same `db.<table>` surface the rest of the app is written against, but
 * talks to the server through /api/db. Records are passed through unchanged.
 */
(function () {
    const TABLES = ['projects', 'chapters', 'scenes', 'content', 'prompts', 'codex', 'compendium', 'promptHistory', 'workshopSessions'];
    const KEY_FIELD = { content: 'sceneId' };
    const base = '/api/db/';

    function keyField(table) {
        return KEY_FIELD[table] || 'id';
    }

    function keyOf(table, record) {
        const value = record?.[keyField(table)];
        return value === undefined || value === null ? undefined : String(value);
    }

    async function request(table, method, body, params) {
        const search = params ? '?' + new URLSearchParams(params) : '';
        const response = await fetch(base + encodeURIComponent(table) + search, {
            method,
            headers: method === 'POST' ? { 'Content-Type': 'application/json' } : undefined,
            body: method === 'POST' ? JSON.stringify(body) : undefined
        });
        if (response.status === 401 && !location.pathname.endsWith('login.html')) {
            location.href = '/login.html';
        }
        const result = await response.json().catch(() => ({}));
        if (!response.ok || !result.ok) throw new Error(result.error || `Database request failed (${response.status})`);
        return result;
    }

    class Hook {
        constructor() { this.callbacks = []; }
        subscribe(fn) { this.callbacks.push(fn); }
        unsubscribe(fn) {
            const index = this.callbacks.indexOf(fn);
            if (index !== -1) this.callbacks.splice(index, 1);
        }
    }

    class Table {
        constructor(name) {
            this.name = name;
            this.hooks = {};
        }

        hook(name) {
            return this.hooks[name] || (this.hooks[name] = new Hook());
        }

        runHooks(name, ...args) {
            for (const callback of this.hooks[name]?.callbacks || []) callback(...args);
        }

        async get(key) {
            const { rows } = await request(this.name, 'GET', null, { id: String(key) });
            return rows[0];
        }

        async add(record) {
            this.runHooks('creating', keyOf(this.name, record), record);
            await request(this.name, 'POST', { op: 'add', record });
            return keyOf(this.name, record);
        }

        async put(record) {
            this.runHooks('updating', undefined, record);
            await request(this.name, 'POST', { op: 'put', record });
            return keyOf(this.name, record);
        }

        async update(key, patch) {
            this.runHooks('updating', patch, key);
            const { count } = await request(this.name, 'POST', { op: 'update', id: String(key), patch });
            return count;
        }

        async delete(key) {
            await request(this.name, 'POST', { op: 'delete', id: String(key) });
            return undefined;
        }

        async toArray() {
            return (await request(this.name, 'POST', { op: 'query' })).rows;
        }

        async count() {
            return (await this.toArray()).length;
        }

        async bulkGet(keys) {
            const wanted = keys.map(String);
            const rows = (await request(this.name, 'POST', { op: 'query', ids: wanted })).rows;
            const byKey = new Map(rows.map(row => [keyOf(this.name, row), row]));
            return wanted.map(key => byKey.get(key));
        }

        async bulkAdd(records) {
            for (const record of records) await this.add(record);
            return records.map(record => keyOf(this.name, record));
        }

        async bulkPut(records) {
            for (const record of records) await this.put(record);
            return records.map(record => keyOf(this.name, record));
        }

        async bulkDelete(keys) {
            await request(this.name, 'POST', { op: 'bulkDelete', ids: keys.map(String) });
        }

        where(criteria) {
            return new Query(this, criteria);
        }

        orderBy(field) {
            return new Query(this).sortByField(field);
        }
    }

    class Query {
        constructor(table, criteria) {
            this.table = table;
            this.field = typeof criteria === 'string' ? criteria : null;
            this.criteria = typeof criteria === 'object' && criteria ? criteria : null;
            this.predicates = [];
            this.sorts = [];
            this.reversed = false;
            this.max = null;
            this.skip = 0;
        }

        equals(value) {
            if (this.field) this.criteria = { [this.field]: value };
            return this;
        }

        and(fn) { this.predicates.push(fn); return this; }
        filter(fn) { this.predicates.push(fn); return this; }
        reverse() { this.reversed = true; return this; }
        limit(value) { this.max = value; return this; }
        offset(value) { this.skip = value || 0; return this; }
        sortByField(field) { this.sorts = [...this.sorts, field]; return this; }

        async rows() {
            const rows = (await request(this.table.name, 'POST', { op: 'query', where: this.criteria })).rows;
            let result = rows;
            for (const predicate of this.predicates) result = result.filter(predicate);
            if (this.sorts.length) {
                result = result.slice().sort((a, b) => {
                    for (const field of this.sorts) {
                        const left = a?.[field];
                        const right = b?.[field];
                        if (left === right) continue;
                        if (left === undefined || left === null) return -1;
                        if (right === undefined || right === null) return 1;
                        return left < right ? -1 : 1;
                    }
                    return 0;
                });
            }
            if (this.reversed) result = result.slice().reverse();
            if (this.skip) result = result.slice(this.skip);
            if (this.max !== null && this.max !== undefined) result = result.slice(0, this.max);
            return result;
        }

        async toArray() { return this.rows(); }
        async first() { return (await this.rows())[0]; }
        async count() { return (await this.rows()).length; }
        async primaryKeys() { return (await this.rows()).map(row => keyOf(this.table.name, row)); }

        async sortBy(field) {
            const query = new Query(this.table, this.criteria);
            query.predicates = this.predicates.slice();
            query.reversed = this.reversed;
            query.max = this.max;
            query.skip = this.skip;
            query.sorts = this.sorts.concat(field);
            return query.rows();
        }

        async delete() {
            const keys = await this.primaryKeys();
            if (keys.length) await this.table.bulkDelete(keys);
            return keys.length;
        }
    }

    const db = { name: 'WritingwayDB', tables: [] };
    for (const name of TABLES) {
        const table = new Table(name);
        db[name] = table;
        db.tables.push(table);
    }

    // The app used Dexie transactions for grouping reads/writes. The writes that
    // must be atomic now run through dedicated server endpoints; the remaining
    // transactions are read-oriented, so running the callback is sufficient.
    db.transaction = async function (mode, ...rest) {
        const fn = typeof rest[rest.length - 1] === 'function' ? rest[rest.length - 1] : null;
        if (!fn) throw new Error('Transaction callback is required');
        return fn();
    };
    db.open = () => Promise.resolve();
    db.close = () => undefined;

    window.db = db;
})();
