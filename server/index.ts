import { openDatabase, markInterruptedSyncRuns } from './db.js';
import { createApp } from './app.js';

const PORT = Number(process.env.PORT ?? 3001);
const db = openDatabase();
markInterruptedSyncRuns(db);
const app = createApp({ db });

const server = app.listen(PORT, '127.0.0.1', () => {
  console.log(`MT Leg Tracker API listening on http://127.0.0.1:${PORT}`);
});

function shutdown() {
  server.close(() => {
    db.close();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
