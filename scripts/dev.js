// `npm run dev`: the local server with the `.env` file read first, so a local
// run can point at a real Postgres without exporting anything.
const { loadEnv } = require('./load-env');

const loaded = loadEnv();
if (loaded.length) console.log(`Loaded ${loaded.join(' and ')}`);

require('../dev-server');
