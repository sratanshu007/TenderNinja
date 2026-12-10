import cron from 'node-cron';
import { env } from '../config/env.js';
import type { DbClient } from '../db/pool.js';

export async function runWithJobLock(
  db: DbClient,
  jobName: string,
  ttlSeconds: number,
  instanceId: string,
  task: () => Promise<Record<string, unknown>>,
): Promise<{ acquired: boolean; stats?: Record<string, unknown> }> {
  const lockRes = await db.query<{ job_name: string }>(
    `insert into public.job_locks (job_name, locked_until, locked_by, updated_at)
     values ($1, now() + make_interval(secs => $2), $3, now())
     on conflict (job_name) do update
       set locked_until = now() + make_interval(secs => $2),
           locked_by = $3,
           updated_at = now()
     where public.job_locks.locked_until < now()
     returning job_name`,
    [jobName, ttlSeconds, instanceId],
  );

  if (!lockRes.rows[0]) {
    return { acquired: false };
  }

  const startedAt = new Date();
  const log = (status: 'completed' | 'failed', stats: Record<string, unknown>, errors: string | null) =>
    db
      .query(
        `insert into public.run_logs (job, portal, status, started_at, finished_at, stats, errors)
         values ($1, 'system', $2, $3, now(), $4, $5)`,
        [jobName, status, startedAt.toISOString(), JSON.stringify(stats), errors],
      )
      .catch((e) => console.warn(`[cron] could not write run_logs for ${jobName}: ${(e as Error).message}`));
  try {
    const stats = await task();
    const failed = stats && (stats as { ok?: unknown }).ok === false;
    await log(failed ? 'failed' : 'completed', stats, failed ? String((stats as { error?: unknown }).error ?? 'failed') : null);
    return { acquired: true, stats };
  } catch (err) {
    await log('failed', { ok: false, error: (err as Error).message }, (err as Error).message);
    throw err;
  } finally {
    await db.query(
      `update public.job_locks set locked_until = now(), updated_at = now() where job_name = $1 and locked_by = $2`,
      [jobName, instanceId],
    );
  }
}

export function startScheduler(db: DbClient, instanceId = `backend-${process.pid}`) {
  // GeM tender listings: ONE scrape a day at GEM_DAILY_FETCH_TIME (India time), capped at GEM_FETCH_WINDOW_MINUTES,
  // then the new tenders' PDFs are read. The 5-minute tick below only matters inside that window (server restarted
  // at 06:10, say); runDailyGemFetch skips if today already had an attempt, and never retries a failed one.
  const [fetchHour, fetchMinute] = env.GEM_DAILY_FETCH_TIME.split(':').map(Number);
  const daily = async () => {
    const { runDailyGemFetch } = await import('../services/tenders/dailyFetch.js');
    await runDailyGemFetch(db, { instanceId }).catch((e) => console.warn(`[cron] daily GeM fetch: ${(e as Error).message}`));
  };
  cron.schedule(`${fetchMinute} ${fetchHour} * * *`, daily, { timezone: 'Asia/Kolkata' });
  cron.schedule('*/5 * * * *', async () => {
    const { isWithinFetchWindow } = await import('../services/tenders/dailyFetch.js');
    if (isWithinFetchWindow()) await daily();
  }, { timezone: 'Asia/Kolkata' });

  // Tender closing reminder every 6 hours (for tenders closing within 48h)
  cron.schedule('0 */6 * * *', async () => {
    await runWithJobLock(db, 'tender-reminders', 300, instanceId, async () => {
      const due = await db.query<{
        business_id: string;
        owner_id: string;
        title: string;
        external_id: string;
      }>(
        `select m.business_id, b.owner_id, t.title, t.external_id
         from public.matches m
         join public.businesses b on b.id = m.business_id
         join public.tenders t on t.id = m.tender_id
         where m.verdict in ('eligible', 'maybe')
           and m.status in ('new', 'interested')
           and t.end_date > now()
           and t.end_date <= now() + interval '48 hours'
         limit 50`,
      );
      const { sendPushNotification } = await import('../services/notifications/fcm.js');
      let notified = 0;
      for (const row of due.rows) {
        await sendPushNotification(db, {
          profileIds: [row.owner_id],
          businessId: row.business_id,
          type: 'reminder',
          title: `Closing Soon: ${row.external_id}`,
          body: row.title,
        });
        notified++;
      }
      return { checked: due.rows.length, notified };
    }).catch(() => null);
  });

  // Document expiry reminder daily at 9:00 AM
  cron.schedule('0 9 * * *', async () => {
    await runWithJobLock(db, 'doc-expiry-reminders', 300, instanceId, async () => {
      const exp = await db.query<{
        business_id: string;
        owner_id: string;
        doc_type: string;
        expiry_date: string;
      }>(
        `select d.business_id, b.owner_id, d.doc_type, d.expiry_date
         from public.business_documents d
         join public.businesses b on b.id = d.business_id
         where d.expiry_date is not null
           and d.expiry_date >= current_date
           and d.expiry_date <= current_date + interval '30 days'
         limit 50`,
      );
      const { sendPushNotification } = await import('../services/notifications/fcm.js');
      let notified = 0;
      for (const row of exp.rows) {
        await sendPushNotification(db, {
          profileIds: [row.owner_id],
          businessId: row.business_id,
          type: 'doc_expiry',
          title: `Document Expiring: ${row.doc_type}`,
          body: `Expires on ${row.expiry_date}. Please renew to keep tender eligibility active.`,
        });
        notified++;
      }
      return { checked: exp.rows.length, notified };
    }).catch(() => null);
  });
}
