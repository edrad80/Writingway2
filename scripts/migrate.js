// Creates the hosted database schema. Run with DATABASE_URL set, in the
// environment or in a local .env file:
//   npm run db:migrate
const { loadEnv } = require('./load-env');
const { database, SCHEMA } = require('../api/_lib/store');

const loaded = loadEnv();
if (loaded.length) console.log(`Loaded ${loaded.join(' and ')}`);

(async () => {
    const db = await database();
    await db.exec(SCHEMA);
    console.log('Schema is up to date.');
    process.exit(0);
})().catch(error => {
    console.error(error);
    process.exit(1);
});
