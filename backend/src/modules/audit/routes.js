import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { AuditLog } from './models.js';
import { readCheckpoint, verifyAuditChain } from './verification.js';
import { MongoRateLimitStore } from '../../middlewares/rate-limit-store.js';

const fail = (req, res, status, code, message) => res.status(status).json({ error: { code, message, requestId: req.requestId } });
const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
export function createAudit(auth) {
  const router = Router();
  const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, store: new MongoRateLimitStore('audit'), standardHeaders: 'draft-7', legacyHeaders: false, handler: (req, res) => fail(req, res, 429, 'RATE_LIMITED', 'Too many requests') });
  const access = [auth.authenticate, auth.authorize('ADMIN', 'CEO'), limiter, (req, res, next) => { res.on('finish', () => console.log(JSON.stringify({ level: 'info', message: 'Audit access', actorId: String(req.user._id), requestId: req.requestId, operation: req.path, status: res.statusCode }))); next(); }];
  router.get('/audit/logs', ...access, wrap(async (req, res) => {
    const query = z.object({ limit: z.coerce.number().int().min(1).max(100).default(25), cursor: z.coerce.number().int().nonnegative().safe().optional() }).strict().safeParse(req.query);
    if (!query.success) return fail(req, res, 400, 'INVALID_REQUEST', 'Invalid pagination');
    const { limit, cursor } = query.data;
    const rows = await AuditLog.find(cursor === undefined ? {} : { sequence: { $gt: cursor } }).sort({ sequence: 1 }).limit(limit + 1).lean();
    const more = rows.length > limit; if (more) rows.pop();
    res.set('Cache-Control', 'no-store').json({ data: rows, meta: { nextCursor: more ? rows.at(-1).sequence : null } });
  }));
  router.get('/audit/verify', ...access, wrap(async (req, res) => {
    if (Object.keys(req.query).length) return fail(req, res, 400, 'INVALID_REQUEST', 'Invalid request');
    const checkpoint = await readCheckpoint();
    const result = await verifyAuditChain(checkpoint);
    res.set('Cache-Control', 'no-store').json({ data: result, meta: {} });
  }));
  return router;
}
