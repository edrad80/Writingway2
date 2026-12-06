// Creates the hosted database schema. Run with DATABASE_URL set:
//   npm run db:migrate
const { database, SCHEMA } = require('../api/_lib/store');

(async () => {
    const db = await database();
    await db.exec(SCHEMA);
    console.log('Schema is up to date.');
    process.exit(0);
})().catch(error => {
    console.error(error);
    process.exit(1);
});
