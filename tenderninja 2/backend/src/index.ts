import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import Fastify from 'fastify';
import { pathToFileURL } from 'node:url';
import { env } from './config/env.js';
import { getPool, type DbClient } from './db/pool.js';
import { registerAdminRoutes } from './routes/admin.js';
import { registerAppDataRoutes } from './routes/appData.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerGemRoutes } from './routes/gem.js';
import { registerNotificationRoutes } from './routes/notifications.js';
import { registerSupportRoutes, type SupportRouteDeps } from './routes/support.js';
import { registerTenderRoutes } from './routes/tenders.js';
import { registerWebhookRoutes } from './routes/webhooks.js';
import { startScheduler } from './scheduler/cron.js';
import { validateGeminiStartupConfig, type PdfServiceDeps } from './services/tenders/pdfService.js';

export async function buildApp(
  dbOverride?: DbClient,
  pdfDeps: PdfServiceDeps = {},
  supportDeps: SupportRouteDeps = {},
) {
  validateGeminiStartupConfig();
  const app = Fastify({ logger: env.NODE_ENV !== 'test', trustProxy: true });

  await app.register(helmet);
  await app.register(cors, {
    origin:
      env.NODE_ENV === 'development'
        ? true
        : env.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean),
    credentials: true,
  });
  await app.register(rateLimit, {
    max: 300,
    timeWindow: '1 minute',
    keyGenerator: (req) => req.headers['x-forwarded-for']?.toString().split(',')[0]?.trim() || req.ip,
  });

  const db = dbOverride ?? getPool();

  app.get('/health', async () => ({ ok: true, service: 'tenderninja-backend' }));
  registerAuthRoutes(app, db);
  registerAppDataRoutes(app, db);
  registerTenderRoutes(app, db, pdfDeps);
  registerGemRoutes(app, db, pdfDeps);
  registerNotificationRoutes(app, db);
  registerWebhookRoutes(app, db);
  registerAdminRoutes(app, db);
  registerSupportRoutes(app, db, supportDeps);

  return app;
}

// pathToFileURL keeps this check working on Windows paths too (C:\\...)
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const db = getPool();
  const app = await buildApp(db);
  if (env.ENABLE_CRON === 'true') {
    startScheduler(db);
  }
  await app.listen({ port: env.PORT, host: '0.0.0.0' });
}
