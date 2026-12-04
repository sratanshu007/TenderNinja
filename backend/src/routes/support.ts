import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { DbClient } from '../db/pool.js';
import { requireAdmin, requireAuth } from '../middleware/auth.js';
import type { geminiJson } from '../services/ai/gemini.js';
import { generateSupportReply, WELCOME_MESSAGE } from '../services/support/aiSupportService.js';

export interface SupportRouteDeps {
  geminiRunner?: typeof geminiJson;
}

const createConvSchema = z.object({
  subject: z.string().min(1).max(160).default('TenderNinja Support'),
  business_id: z.string().uuid().nullable().optional(),
  language: z.enum(['hi', 'hinglish', 'en']).default('hinglish'),
});

const sendMsgSchema = z.object({
  message: z.string().min(1).max(2000),
});

const createTicketSchema = z.object({
  conversation_id: z.string().uuid().nullable().optional(),
  business_id: z.string().uuid().nullable().optional(),
  subject: z.string().min(2).max(160),
  description: z.string().min(2).max(4000),
  category: z.string().min(2).max(60).default('Other'),
  priority: z.enum(['Low', 'Normal', 'High', 'Critical']).default('Normal'),
});

const feedbackSchema = z.object({
  message_id: z.string().uuid().nullable().optional(),
  conversation_id: z.string().uuid().nullable().optional(),
  rating: z.union([z.literal(-1), z.literal(1)]),
  comment: z.string().max(500).nullable().optional(),
});

const adminReplySchema = z.object({
  message: z.string().min(1).max(4000),
  status: z.enum(['open', 'in_progress', 'waiting_for_user', 'escalated', 'resolved', 'closed']).optional(),
});

const adminPatchTicketSchema = z.object({
  status: z.enum(['open', 'in_progress', 'waiting_for_user', 'escalated', 'resolved', 'closed']).optional(),
  priority: z.enum(['Low', 'Normal', 'High', 'Critical']).optional(),
  resolution: z.string().max(2000).nullable().optional(),
  admin_note: z.string().max(2000).nullable().optional(),
});

const kbSchema = z.object({
  category: z.string().min(2).max(60),
  title_hi: z.string().min(2).max(200),
  title_en: z.string().min(2).max(200),
  content_hi: z.string().min(5).max(4000),
  content_en: z.string().min(5).max(4000),
  keywords: z.array(z.string()).default([]),
  source_ref: z.string().max(120).default('TenderNinja Docs'),
  status: z.enum(['draft', 'published', 'archived']).default('published'),
});

function makeTicketNumber(): string {
  const yr = new Date().getFullYear();
  const rnd = Math.floor(100000 + Math.random() * 900000);
  return `TN-${yr}-${rnd}`;
}

export function registerSupportRoutes(app: FastifyInstance, db: DbClient, deps: SupportRouteDeps = {}) {
  // 1. Conversations
  app.post('/api/support/conversations', { preHandler: requireAuth }, async (req, reply) => {
    const parsed = createConvSchema.safeParse(req.body ?? {});
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid conversation payload' });
    const d = parsed.data;
    const convRes = await db.query<{ id: string }>(
      `insert into public.support_conversations (user_id, business_id, subject, language)
       values ($1, $2, $3, $4) returning *`,
      [req.authUser!.id, d.business_id ?? null, d.subject, d.language],
    );
    const conv = convRes.rows[0];
    await db.query(
      `insert into public.support_messages (conversation_id, sender_type, message, message_type)
       values ($1, 'ai', $2, 'welcome')`,
      [conv.id, WELCOME_MESSAGE],
    );
    return reply.code(201).send({ conversation: conv, welcome_message: WELCOME_MESSAGE });
  });

  app.get('/api/support/conversations', { preHandler: requireAuth }, async (req, reply) => {
    const rows = await db.query(
      `select id, subject, status, language, escalated_at, created_at, updated_at
       from public.support_conversations
       where user_id = $1
       order by updated_at desc limit 50`,
      [req.authUser!.id],
    );
    return reply.send({ items: rows.rows });
  });

  app.get('/api/support/conversations/:id', { preHandler: requireAuth }, async (req, reply) => {
    const id = (req.params as { id: string }).id;
    const convRes = await db.query<{ id: string; user_id: string }>(
      `select * from public.support_conversations where id = $1 limit 1`,
      [id],
    );
    const conv = convRes.rows[0];
    if (!conv) return reply.code(404).send({ error: 'Conversation not found' });
    if (conv.user_id !== req.authUser!.id && req.authUser!.role !== 'admin') {
      return reply.code(403).send({ error: 'Forbidden' });
    }
    const msgs = await db.query(
      `select id, sender_type, message, message_type, metadata, created_at
       from public.support_messages
       where conversation_id = $1
       order by created_at asc limit 200`,
      [id],
    );
    const ticket = await db.query(
      `select id, ticket_number, subject, category, priority, status, resolution, created_at, resolved_at
       from public.support_requests
       where conversation_id = $1
       order by created_at desc limit 1`,
      [id],
    );
    return reply.send({ conversation: conv, messages: msgs.rows, ticket: ticket.rows[0] ?? null });
  });

  app.post(
    '/api/support/conversations/:id/messages',
    {
      preHandler: requireAuth,
      config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
    },
    async (req, reply) => {
      const id = (req.params as { id: string }).id;
      const parsed = sendMsgSchema.safeParse(req.body);
      if (!parsed.success) return reply.code(400).send({ error: 'Invalid message' });

      const convRes = await db.query<{ id: string; user_id: string }>(
        `select id, user_id from public.support_conversations where id = $1 limit 1`,
        [id],
      );
      const conv = convRes.rows[0];
      if (!conv) return reply.code(404).send({ error: 'Conversation not found' });
      if (conv.user_id !== req.authUser!.id && req.authUser!.role !== 'admin') {
        return reply.code(403).send({ error: 'Forbidden' });
      }

      const histRes = await db.query<{ sender_type: string; message: string }>(
        `select sender_type, message from public.support_messages
         where conversation_id = $1 order by created_at desc limit 8`,
        [id],
      );

      const userMsgRes = await db.query(
        `insert into public.support_messages (conversation_id, sender_type, sender_id, message)
         values ($1, 'user', $2, $3) returning id, sender_type, message, created_at`,
        [id, req.authUser!.id, parsed.data.message],
      );

      const ai = await generateSupportReply(db, {
        userId: req.authUser!.id,
        message: parsed.data.message,
        history: histRes.rows.reverse(),
        geminiRunner: deps.geminiRunner,
      });

      const aiMsgRes = await db.query(
        `insert into public.support_messages (conversation_id, sender_type, message, metadata)
         values ($1, 'ai', $2, $3) returning id, sender_type, message, metadata, created_at`,
        [
          id,
          ai.reply,
          JSON.stringify({
            category: ai.category,
            priority: ai.priority,
            confidence: ai.confidence,
            should_offer_ticket: ai.should_offer_ticket,
            needs_human_escalation: ai.needs_human_escalation,
            suggested_subject: ai.suggested_subject,
            used_fallback: ai.used_fallback,
            sources: ai.sources,
          }),
        ],
      );

      await db.query(
        `update public.support_conversations set language = $2, updated_at = now() where id = $1`,
        [id, ai.language],
      );

      return reply.send({
        user_message: userMsgRes.rows[0],
        ai_message: aiMsgRes.rows[0],
        ai,
      });
    },
  );

  app.post('/api/support/conversations/:id/escalate', { preHandler: requireAuth }, async (req, reply) => {
    const id = (req.params as { id: string }).id;
    const convRes = await db.query<{ id: string; user_id: string; business_id: string | null; subject: string }>(
      `select id, user_id, business_id, subject from public.support_conversations where id = $1 limit 1`,
      [id],
    );
    const conv = convRes.rows[0];
    if (!conv) return reply.code(404).send({ error: 'Conversation not found' });
    if (conv.user_id !== req.authUser!.id && req.authUser!.role !== 'admin') {
      return reply.code(403).send({ error: 'Forbidden' });
    }

    // Prevent duplicate open ticket for same conversation
    const existing = await db.query<{ id: string; ticket_number: string; status: string }>(
      `select id, ticket_number, status from public.support_requests
       where conversation_id = $1 and status not in ('resolved', 'closed') limit 1`,
      [id],
    );
    if (existing.rows[0]) {
      return reply.send({ ticket: existing.rows[0], already_exists: true });
    }

    const msgs = await db.query<{ sender_type: string; message: string }>(
      `select sender_type, message from public.support_messages
       where conversation_id = $1 order by created_at asc limit 20`,
      [id],
    );
    const transcript = msgs.rows.map((m) => `${m.sender_type.toUpperCase()}: ${m.message}`).join('\n\n') || conv.subject;
    const ticketNo = makeTicketNumber();

    const tRes = await db.query<{ id: string; ticket_number: string }>(
      `insert into public.support_requests
         (ticket_number, profile_id, business_id, conversation_id, subject, message, category, priority, status)
       values ($1, $2, $3, $4, $5, $6, 'Technical Issue', 'High', 'escalated')
       returning id, ticket_number, subject, category, priority, status, created_at`,
      [ticketNo, req.authUser!.id, conv.business_id, id, conv.subject, transcript],
    );
    await db.query(
      `update public.support_conversations set status = 'escalated', escalated_at = now(), updated_at = now() where id = $1`,
      [id],
    );
    await db.query(
      `insert into public.support_ticket_events (ticket_id, actor_id, actor_role, event_type, details)
       values ($1, $2, 'user', 'escalated', $3)`,
      [tRes.rows[0].id, req.authUser!.id, JSON.stringify({ conversation_id: id })],
    );
    const confirmText = `Aapki request human support team ko forward kar di gayi hai.\n\nTicket ID: ${ticketNo}\nAap isi chat me ticket ka status dekh sakte hain.`;
    await db.query(
      `insert into public.support_messages (conversation_id, sender_type, message, message_type)
       values ($1, 'system', $2, 'escalation')`,
      [id, confirmText],
    );
    return reply.code(201).send({ ticket: tRes.rows[0], confirmation: confirmText });
  });

  // 2. User Tickets
  app.post('/api/support/tickets', { preHandler: requireAuth }, async (req, reply) => {
    const parsed = createTicketSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid ticket payload' });
    const d = parsed.data;

    const dup = await db.query<{ id: string; ticket_number: string; status: string }>(
      `select id, ticket_number, status from public.support_requests
       where profile_id = $1 and lower(subject) = lower($2) and status in ('open', 'in_progress', 'escalated')
       limit 1`,
      [req.authUser!.id, d.subject],
    );
    if (dup.rows[0]) {
      return reply.status(409).send({ error: 'An open ticket with this subject already exists', ticket: dup.rows[0] });
    }

    const ticketNo = makeTicketNumber();
    const res = await db.query<{ id: string; ticket_number: string }>(
      `insert into public.support_requests
         (ticket_number, profile_id, business_id, conversation_id, subject, message, category, priority, status)
       values ($1, $2, $3, $4, $5, $6, $7, $8, 'open')
       returning id, ticket_number, subject, message, category, priority, status, created_at`,
      [ticketNo, req.authUser!.id, d.business_id ?? null, d.conversation_id ?? null, d.subject, d.description, d.category, d.priority],
    );
    await db.query(
      `insert into public.support_ticket_events (ticket_id, actor_id, actor_role, event_type)
       values ($1, $2, 'user', 'created')`,
      [res.rows[0].id, req.authUser!.id],
    );
    return reply.code(201).send({ item: res.rows[0] });
  });

  app.get('/api/support/tickets', { preHandler: requireAuth }, async (req, reply) => {
    const rows = await db.query(
      `select id, ticket_number, conversation_id, subject, message, category, priority, status, resolution, resolved_at, created_at, updated_at
       from public.support_requests where profile_id = $1 order by created_at desc limit 50`,
      [req.authUser!.id],
    );
    return reply.send({ items: rows.rows });
  });

  app.get('/api/support/tickets/:id', { preHandler: requireAuth }, async (req, reply) => {
    const id = (req.params as { id: string }).id;
    const res = await db.query<{ id: string; profile_id: string }>(
      `select id, ticket_number, profile_id, conversation_id, subject, message, category, priority, status, resolution, resolved_at, created_at, updated_at
       from public.support_requests where id = $1 limit 1`,
      [id],
    );
    const row = res.rows[0];
    if (!row) return reply.code(404).send({ error: 'Ticket not found' });
    if (row.profile_id !== req.authUser!.id && req.authUser!.role !== 'admin') {
      return reply.code(403).send({ error: 'Forbidden' });
    }
    return reply.send({ item: row });
  });

  app.post('/api/support/tickets/:id/reply', { preHandler: requireAuth }, async (req, reply) => {
    const id = (req.params as { id: string }).id;
    const parsed = sendMsgSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid reply' });
    const tRes = await db.query<{ id: string; profile_id: string; conversation_id: string | null }>(
      `select id, profile_id, conversation_id from public.support_requests where id = $1 limit 1`,
      [id],
    );
    const t = tRes.rows[0];
    if (!t) return reply.code(404).send({ error: 'Ticket not found' });
    if (t.profile_id !== req.authUser!.id) return reply.code(403).send({ error: 'Forbidden' });
    if (t.conversation_id) {
      await db.query(
        `insert into public.support_messages (conversation_id, sender_type, sender_id, message)
         values ($1, 'user', $2, $3)`,
        [t.conversation_id, req.authUser!.id, parsed.data.message],
      );
    }
    await db.query(
      `update public.support_requests set status = 'open', updated_at = now() where id = $1`,
      [id],
    );
    return reply.send({ ok: true });
  });

  app.post('/api/support/feedback', { preHandler: requireAuth }, async (req, reply) => {
    const parsed = feedbackSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid feedback payload' });
    const d = parsed.data;
    await db.query(
      `insert into public.support_feedback (message_id, conversation_id, user_id, rating, comment)
       values ($1, $2, $3, $4, $5)`,
      [d.message_id ?? null, d.conversation_id ?? null, req.authUser!.id, d.rating, d.comment ?? null],
    );
    return reply.send({ ok: true });
  });

  // 3. Admin Support Management
  app.get('/api/admin/support/conversations', { preHandler: requireAdmin }, async (_req, reply) => {
    const res = await db.query(
      `select c.id, c.subject, c.status, c.language, c.created_at, c.updated_at,
              p.phone, p.full_name,
              (select count(*) from public.support_messages m where m.conversation_id = c.id) as message_count,
              (select m.message from public.support_messages m where m.conversation_id = c.id order by m.created_at desc limit 1) as last_message
       from public.support_conversations c
       left join public.profiles p on p.id = c.user_id
       order by c.updated_at desc
       limit 100`,
    );
    return reply.send({ items: res.rows });
  });

  app.get('/api/admin/support/conversations/:id', { preHandler: requireAdmin }, async (req, reply) => {
    const id = (req.params as { id: string }).id;
    const [conv, msgs] = await Promise.all([
      db.query(
        `select c.*, p.phone, p.full_name
         from public.support_conversations c
         left join public.profiles p on p.id = c.user_id
         where c.id = $1 limit 1`,
        [id],
      ),
      db.query(
        `select id, sender_type, message, message_type, metadata, created_at
         from public.support_messages
         where conversation_id = $1
         order by created_at asc`,
        [id],
      ),
    ]);
    if (!conv.rows[0]) return reply.code(404).send({ error: 'Conversation not found' });
    return reply.send({ conversation: conv.rows[0], messages: msgs.rows });
  });

  app.get('/api/admin/support/tickets', { preHandler: requireAdmin }, async (req, reply) => {
    const q = req.query as { status?: string; category?: string; priority?: string; search?: string };
    const rows = await db.query(
      `select sr.*, p.full_name, p.phone
       from public.support_requests sr
       left join public.profiles p on p.id = sr.profile_id
       where ($1::text is null or sr.status = $1)
         and ($2::text is null or sr.category = $2)
         and ($3::text is null or sr.priority = $3)
         and ($4::text is null or sr.ticket_number ilike '%' || $4 || '%' or sr.subject ilike '%' || $4 || '%' or p.phone ilike '%' || $4 || '%')
       order by sr.created_at desc limit 100`,
      [q.status || null, q.category || null, q.priority || null, q.search || null],
    );
    return reply.send({ items: rows.rows });
  });

  app.get('/api/admin/support/tickets/:id', { preHandler: requireAdmin }, async (req, reply) => {
    const id = (req.params as { id: string }).id;
    const tRes = await db.query<{ id: string; conversation_id: string | null }>(
      `select * from public.support_requests where id = $1 limit 1`,
      [id],
    );
    const ticket = tRes.rows[0];
    if (!ticket) return reply.code(404).send({ error: 'Ticket not found' });
    const msgs = ticket.conversation_id
      ? (await db.query(`select * from public.support_messages where conversation_id = $1 order by created_at asc`, [ticket.conversation_id])).rows
      : [];
    const events = (await db.query(`select * from public.support_ticket_events where ticket_id = $1 order by created_at asc`, [id])).rows;
    return reply.send({ ticket, messages: msgs, events });
  });

  app.post('/api/admin/support/tickets/:id/reply', { preHandler: requireAdmin }, async (req, reply) => {
    const id = (req.params as { id: string }).id;
    const parsed = adminReplySchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid admin reply' });
    const tRes = await db.query<{ id: string; conversation_id: string | null }>(
      `select id, conversation_id from public.support_requests where id = $1 limit 1`,
      [id],
    );
    const ticket = tRes.rows[0];
    if (!ticket) return reply.code(404).send({ error: 'Ticket not found' });
    if (ticket.conversation_id) {
      await db.query(
        `insert into public.support_messages (conversation_id, sender_type, sender_id, message)
         values ($1, 'admin', $2, $3)`,
        [ticket.conversation_id, req.authUser!.id, parsed.data.message],
      );
    }
    const nextStatus = parsed.data.status ?? 'waiting_for_user';
    await db.query(
      `update public.support_requests set status = $2, updated_at = now() where id = $1`,
      [id, nextStatus],
    );
    await db.query(
      `insert into public.support_ticket_events (ticket_id, actor_id, actor_role, event_type, details)
       values ($1, $2, 'admin', 'admin_reply', $3)`,
      [id, req.authUser!.id, JSON.stringify({ status: nextStatus })],
    );
    return reply.send({ ok: true, status: nextStatus });
  });

  app.patch('/api/admin/support/tickets/:id', { preHandler: requireAdmin }, async (req, reply) => {
    const id = (req.params as { id: string }).id;
    const parsed = adminPatchTicketSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid ticket update' });
    const d = parsed.data;
    const resolvedAt = d.status === 'resolved' ? new Date().toISOString() : null;
    const res = await db.query(
      `update public.support_requests
       set status = coalesce($2, status),
           priority = coalesce($3, priority),
           resolution = coalesce($4, resolution),
           admin_note = coalesce($5, admin_note),
           resolved_at = coalesce($6, resolved_at),
           updated_at = now()
       where id = $1 returning *`,
      [id, d.status ?? null, d.priority ?? null, d.resolution ?? null, d.admin_note ?? null, resolvedAt],
    );
    if (!res.rows[0]) return reply.code(404).send({ error: 'Ticket not found' });
    return reply.send({ item: res.rows[0] });
  });

  app.post('/api/admin/support/tickets/:id/assign', { preHandler: requireAdmin }, async (req, reply) => {
    const id = (req.params as { id: string }).id;
    const adminId = ((req.body as { admin_id?: string })?.admin_id || req.authUser!.id);
    const res = await db.query(
      `update public.support_requests set assigned_admin_id = $2, status = 'in_progress', updated_at = now() where id = $1 returning *`,
      [id, adminId],
    );
    if (!res.rows[0]) return reply.code(404).send({ error: 'Ticket not found' });
    return reply.send({ item: res.rows[0] });
  });

  // 4. Admin Knowledge Base & Analytics
  app.get('/api/admin/support/knowledge', { preHandler: requireAdmin }, async (_req, reply) => {
    const rows = await db.query(`select * from public.support_knowledge_articles order by updated_at desc limit 100`);
    return reply.send({ items: rows.rows });
  });

  app.post('/api/admin/support/knowledge', { preHandler: requireAdmin }, async (req, reply) => {
    const parsed = kbSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid knowledge article' });
    const d = parsed.data;
    const res = await db.query(
      `insert into public.support_knowledge_articles
         (category, title_hi, title_en, content_hi, content_en, keywords, source_ref, status)
       values ($1, $2, $3, $4, $5, $6, $7, $8) returning *`,
      [d.category, d.title_hi, d.title_en, d.content_hi, d.content_en, d.keywords, d.source_ref, d.status],
    );
    return reply.code(201).send({ item: res.rows[0] });
  });

  app.patch('/api/admin/support/knowledge/:id', { preHandler: requireAdmin }, async (req, reply) => {
    const id = (req.params as { id: string }).id;
    const parsed = kbSchema.partial().safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid knowledge update' });
    const d = parsed.data;
    const res = await db.query(
      `update public.support_knowledge_articles
       set category = coalesce($2, category),
           title_hi = coalesce($3, title_hi),
           title_en = coalesce($4, title_en),
           content_hi = coalesce($5, content_hi),
           content_en = coalesce($6, content_en),
           keywords = coalesce($7, keywords),
           status = coalesce($8, status),
           version = version + 1,
           updated_at = now()
       where id = $1 returning *`,
      [id, d.category ?? null, d.title_hi ?? null, d.title_en ?? null, d.content_hi ?? null, d.content_en ?? null, d.keywords ?? null, d.status ?? null],
    );
    if (!res.rows[0]) return reply.code(404).send({ error: 'Article not found' });
    return reply.send({ item: res.rows[0] });
  });

  app.delete('/api/admin/support/knowledge/:id', { preHandler: requireAdmin }, async (req, reply) => {
    const id = (req.params as { id: string }).id;
    await db.query(`update public.support_knowledge_articles set status = 'archived', updated_at = now() where id = $1`, [id]);
    return reply.send({ ok: true });
  });

  app.get('/api/admin/support/analytics', { preHandler: requireAdmin }, async (_req, reply) => {
    const [convs, msgs, tix, fb] = await Promise.all([
      db.query<{ total: string; escalated: string }>(`select count(*) as total, count(*) filter (where status = 'escalated') as escalated from public.support_conversations`),
      db.query<{ total: string; fallback: string }>(`select count(*) as total, count(*) filter (where (metadata->>'used_fallback')::boolean = true) as fallback from public.support_messages where sender_type = 'ai'`),
      db.query<{ open: string; resolved: string; pdf_issues: string; payment_issues: string }>(
        `select count(*) filter (where status in ('open','in_progress','escalated','waiting_for_user')) as open,
                count(*) filter (where status in ('resolved','closed')) as resolved,
                count(*) filter (where category = 'PDF Parsing') as pdf_issues,
                count(*) filter (where category = 'Payment') as payment_issues
         from public.support_requests`,
      ),
      db.query<{ up: string; down: string }>(`select count(*) filter (where rating = 1) as up, count(*) filter (where rating = -1) as down from public.support_feedback`),
    ]);
    return reply.send({
      conversations_total: Number(convs.rows[0]?.total ?? 0),
      human_escalations: Number(convs.rows[0]?.escalated ?? 0),
      ai_messages_total: Number(msgs.rows[0]?.total ?? 0),
      ai_fallback_count: Number(msgs.rows[0]?.fallback ?? 0),
      tickets_open: Number(tix.rows[0]?.open ?? 0),
      tickets_resolved: Number(tix.rows[0]?.resolved ?? 0),
      pdf_parsing_complaints: Number(tix.rows[0]?.pdf_issues ?? 0),
      payment_issues: Number(tix.rows[0]?.payment_issues ?? 0),
      feedback_positive: Number(fb.rows[0]?.up ?? 0),
      feedback_negative: Number(fb.rows[0]?.down ?? 0),
    });
  });
}
