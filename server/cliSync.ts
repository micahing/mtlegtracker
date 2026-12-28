import { openDatabase } from './db.js';
import { loadCategoriesConfig } from './configLoader.js';
import { MtLegClient } from './mtlegClient.js';
import { SyncManager, runRecategorize } from './syncService.js';
import { syncBillTexts } from './billTextService.js';

async function main() {
  const args = new Set(process.argv.slice(2));
  const db = openDatabase();
  const config = loadCategoriesConfig();

  try {
    if (args.has('--recategorize')) {
      console.log('Re-running categorization rules from config/categories.json...');
      const res = runRecategorize(db, config);
      console.log(
        `Done: processed ${res.billsProcessed} bills (${res.categorizedCount} matched >= 1 curated collection).`,
      );
      return;
    }

    if (args.has('--texts')) {
      console.log('Discovering & downloading drafted bill texts locally...');
      const client = new MtLegClient();
      const session = db.prepare('SELECT id, ordinals, legislature_ordinal FROM sessions ORDER BY is_active DESC, id DESC LIMIT 1').get() as
        | { id: number; ordinals: string; legislature_ordinal: string }
        | undefined;
      if (session) {
        const lcRows = db
          .prepare('SELECT id, draft_number FROM bills WHERE session_id = ?')
          .all(session.id) as Array<{ id: number; draft_number: string }>;
        const lcDocs = await client.fetchSessionLcDocuments(
          session.legislature_ordinal,
          session.ordinals,
          lcRows.map((r) => r.draft_number).filter((d) => /^LC\d+$/i.test(d)),
        );
        const upd = db.prepare(
          `UPDATE bills SET has_text = 1, text_doc_id = ?, text_file_name = ?, text_doc_date = ?, text_download_url = ?
           WHERE id = ?`,
        );
        for (const r of lcRows) {
          const doc = lcDocs.get(r.draft_number.toUpperCase());
          if (doc) {
            upd.run(doc.id, doc.fileName, doc.date, doc.downloadUrl, r.id);
          }
        }
        console.log(`Indexed ${lcDocs.size} published LC PDFs.`);
      }
      const start = Date.now();
      const res = await syncBillTexts(db, client, {
        onProgress: (p) => {
          if (p.processed % 25 === 0 || p.processed === p.total) {
            console.log(`  Processed ${p.processed}/${p.total} (downloaded=${p.downloaded}, failed=${p.failed})`);
          }
        },
      });
      const elapsedSec = ((Date.now() - start) / 1000).toFixed(1);
      console.log(
        `Bill text sync completed in ${elapsedSec}s: total=${res.totalWithText}, downloaded=${res.downloaded}, skipped=${res.skipped}, failed=${res.failed}`,
      );
      return;
    }

    console.log('Syncing active Montana Legislature session from https://api-public.legmt.gov ...');
    const client = new MtLegClient();
    const mgr = new SyncManager();
    const start = Date.now();
    const run = await mgr.runSync(db, client, config);
    const elapsedSec = ((Date.now() - start) / 1000).toFixed(1);

    const waterRow = db
      .prepare(
        `SELECT COUNT(*) as total, SUM(b.is_western_mt_signal) as regional
         FROM bill_categories bc
         JOIN bills b ON b.id = bc.bill_id
         WHERE bc.category_id = 'western-mt-water'`,
      )
      .get() as { total: number; regional: number | null };

    console.log(
      `Sync #${run.id} completed in ${elapsedSec}s (session ${run.sessionId}${run.isBaseline ? ', initial baseline' : ''}):`,
    );
    console.log(
      `  Bills fetched: ${run.billsFetched} | New: ${run.newCount} | Updated: ${run.updatedCount} | Introduced: ${run.introducedCount}`,
    );
    console.log(
      `  Western MT Water collection: ${waterRow.total} bills (${waterRow.regional ?? 0} with Western MT regional signal)`,
    );
  } finally {
    db.close();
  }
}

main().catch((err) => {
  console.error('Sync failed:', err);
  process.exit(1);
});
