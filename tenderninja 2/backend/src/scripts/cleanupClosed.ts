import 'dotenv/config';
import { getPool } from '../db/pool.js';
import { purgeClosedTenders } from '../services/tenders/dailyFetch.js';

async function main() {
  const db = getPool();
  try {
    const purged = await purgeClosedTenders(db);
    console.log(`[cleanup:closed] removed ${purged} closed/expired tender(s) from public.tenders`);
  } finally {
    await db.end();
  }
}

main().catch((err) => {
  console.error('[cleanup:closed] failed:', err);
  process.exit(1);
});
