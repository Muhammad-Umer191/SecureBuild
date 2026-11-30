// Entry point – connects to Mongo, starts the worker, and listens.
const app = require('./app');
const config = require('./config');
const connectDB = require('./config/db');
const { recoverStaleScans } = require('./queries/scanQueries');
const logger = require('./utils/logger');
// Background scan workers are spawned on-demand by dispatchScanJob() in worker/index.js
// No persistent queue process needed here.

(async () => {
  await connectDB();
  const { scansRecovered, reposRecovered } = await recoverStaleScans();
  if (scansRecovered || reposRecovered) {
    logger.warn('Recovered interrupted scan state on startup (%d scans, %d repos)', scansRecovered, reposRecovered);
  }
  app.listen(config.port, () => {
    logger.info('SecureBuild API listening on port %d (%s)', config.port, config.nodeEnv);
  });
})();
