import { Router } from 'express';
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import rateLimit from 'express-rate-limit';
import { User, RefreshSession } from './models.js';
import { MongoRateLimitStore } from '../../middlewares/rate-limit-store.js';
import { transact } from '../scheduling/service.js';

const hash = value => createHash('sha256').update(value).digest('hex');
const token = () => randomBytes(32).toString('hex');
const safeUser = user => ({ id: String(user._id), userId: user.userId, name: user.name, role: user.role });
const fail = (res, req, status, code, message) => res.status(status).json({ error: { code, message, requestId: req.requestId } });
const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const bodyIs = (body, fields) => body && typeof body === 'object' && !Array.isArray(body) && Object.keys(body).length === fields.length && fields.every(key => typeof body[key] === 'string' && body[key].length > 0 && body[key].length <= 256);

export function createAuth({ config, authConfig, sendReset }) {
  const router = Router();
  const cookie = { httpOnly: true, secure: config.nodeEnv === 'production', sameSite: 'strict', path: '/' };
  const clear = res => { res.clearCookie('ral_access', cookie); res.clearCookie('ral_refresh', cookie); };
  const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, store: new MongoRateLimitStore('auth'), standardHeaders: 'draft-7', legacyHeaders: false, handler: (req, res) => fail(res, req, 429, 'RATE_LIMITED', 'Too many requests') });
  async function issue(user, dbSession, familyId = token()) {
    const raw = token();
    const [session] = await RefreshSession.create([{ userId: user._id, tokenHash: hash(raw), familyId, authVersion: user.authVersion, expiresAt: new Date(Date.now() + authConfig.refreshSeconds * 1000) }], dbSession ? { session: dbSession } : {});
    const access = jwt.sign({ sid: String(session._id), ver: user.authVersion }, authConfig.secret, { subject: String(user._id), expiresIn: authConfig.accessSeconds, algorithm: 'HS256' });
    return { access, raw };
  }
  function setCookies(res, pair) {
    res.cookie('ral_access', pair.access, { ...cookie, maxAge: authConfig.accessSeconds * 1000 });
    res.cookie('ral_refresh', pair.raw, { ...cookie, maxAge: authConfig.refreshSeconds * 1000 });
  }
  const authenticate = wrap(async (req, res, next) => {
    let claims;
    try { claims = jwt.verify(req.cookies.ral_access, authConfig.secret, { algorithms: ['HS256'] }); } catch { return fail(res, req, 401, 'UNAUTHENTICATED', 'Authentication required'); }
    if (!/^[a-f\d]{24}$/i.test(claims.sub || '') || !/^[a-f\d]{24}$/i.test(claims.sid || '')) return fail(res, req, 401, 'UNAUTHENTICATED', 'Authentication required');
    const [user, session] = await Promise.all([User.findById(claims.sub), RefreshSession.findOne({ _id: claims.sid, userId: claims.sub, revokedAt: null, expiresAt: { $gt: new Date() } })]);
    if (!user || !user.isActive || !session || user.authVersion !== claims.ver || session.authVersion !== user.authVersion) return fail(res, req, 401, 'UNAUTHENTICATED', 'Authentication required');
    req.user = user;
    next();
  });
  const authorize = (...roles) => (req, res, next) => {
    if (roles.includes(req.user?.role)) return next();
    console.warn(JSON.stringify({ level: 'warn', message: 'Role access denied', requestId: req.requestId, actorId: req.user?._id ? String(req.user._id) : null, role: req.user?.role || null }));
    return fail(res, req, 403, 'FORBIDDEN', 'Access denied');
  };

  router.get('/csrf', (req, res) => {
    const value = token();
    res.cookie('ral_csrf', value, { ...cookie, httpOnly: false });
    res.set('Cache-Control', 'no-store').json({ data: { csrfToken: value }, meta: {} });
  });
  const csrfProtection = (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const supplied = req.get('X-CSRF-Token') || '';
    const stored = req.cookies.ral_csrf || '';
    if (req.get('Origin') !== config.appOrigin || !/^[a-f0-9]{64}$/.test(supplied) || !/^[a-f0-9]{64}$/.test(stored) || !timingSafeEqual(Buffer.from(supplied), Buffer.from(stored))) return fail(res, req, 403, 'CSRF_REJECTED', 'Request rejected');
    next();
  };
  router.use(csrfProtection);
  router.post('/login', limiter, wrap(async (req, res) => {
    if (!bodyIs(req.body, ['identifier', 'password']) || Buffer.byteLength(req.body.password) > 72) return fail(res, req, 400, 'INVALID_REQUEST', 'Invalid request');
    const identifier = req.body.identifier.trim();
    const user = await User.findOne({ $or: [{ emailNormalized: identifier.toLowerCase() }, { userId: identifier }] }).select('+passwordHash');
    const matches = await bcrypt.compare(req.body.password, user?.passwordHash || '$2b$12$LQv3c1yqBWVHxkd0LHAkCOYlLzQnXdAa9Ss9gIrk3j0Z0p8tY5sXi');
    if (!user || !user.isActive || !matches) return fail(res, req, 401, 'INVALID_CREDENTIALS', 'Invalid credentials');
    setCookies(res, await issue(user));
    res.set('Cache-Control', 'no-store').json({ data: { user: safeUser(user) }, meta: {} });
  }));
  router.get('/me', authenticate, (req, res) => res.set('Cache-Control', 'no-store').json({ data: { user: safeUser(req.user) }, meta: {} }));
  router.post('/refresh', limiter, wrap(async (req, res) => {
    const raw = req.cookies.ral_refresh || '';
    if (!/^[a-f0-9]{64}$/.test(raw)) return fail(res, req, 401, 'UNAUTHENTICATED', 'Authentication required');
    const result = await transact(async dbSession => {
      const previous = await RefreshSession.findOne({ tokenHash: hash(raw) }).session(dbSession);
      if (!previous) return null;
      if (previous.rotatedAt && previous.familyId) {
        await RefreshSession.updateMany({ familyId: previous.familyId, revokedAt: null }, { $set: { revokedAt: new Date() } }, { session: dbSession });
        return null;
      }
      if (!previous.familyId || previous.revokedAt || previous.expiresAt <= new Date()) return null;
      const user = await User.findById(previous.userId).session(dbSession);
      if (!user || !user.isActive || user.authVersion !== previous.authVersion) return null;
      const updated = await RefreshSession.updateOne({ _id: previous._id, revokedAt: null, rotatedAt: null }, { $set: { revokedAt: new Date(), rotatedAt: new Date() } }, { session: dbSession });
      if (!updated.modifiedCount) throw new Error('Concurrent refresh session change');
      return { pair: await issue(user, dbSession, previous.familyId), user: safeUser(user) };
    });
    if (!result) { clear(res); return fail(res, req, 401, 'UNAUTHENTICATED', 'Authentication required'); }
    setCookies(res, result.pair);
    res.set('Cache-Control', 'no-store').json({ data: { user: result.user }, meta: {} });
  }));
  router.post('/logout', wrap(async (req, res) => {
    const raw = req.cookies.ral_refresh || '';
    if (/^[a-f0-9]{64}$/.test(raw)) await transact(async session => {
      const previous = await RefreshSession.findOne({ tokenHash: hash(raw) }).session(session).lean();
      if (previous?.familyId) await RefreshSession.updateMany({ familyId: previous.familyId, revokedAt: null }, { $set: { revokedAt: new Date() } }, { session });
      else if (previous) await RefreshSession.updateOne({ _id: previous._id, revokedAt: null }, { $set: { revokedAt: new Date() } }, { session });
    });
    clear(res);
    res.json({ data: { loggedOut: true }, meta: {} });
  }));
  router.post('/forgot-password', limiter, wrap(async (req, res) => {
    if (!bodyIs(req.body, ['identifier'])) return fail(res, req, 400, 'INVALID_REQUEST', 'Invalid request');
    if (!sendReset) return fail(res, req, 503, 'RESET_UNAVAILABLE', 'Password reset is unavailable');
    const identifier = req.body.identifier.trim();
    const user = await User.findOne({ isActive: true, $or: [{ emailNormalized: identifier.toLowerCase() }, { userId: identifier }] });
    if (user) {
      const raw = token();
      await User.updateOne({ _id: user._id }, { resetHash: hash(raw), resetExpiresAt: new Date(Date.now() + authConfig.resetSeconds * 1000) });
      sendReset(user.emailNormalized, `${config.appOrigin}/?reset=${raw}`).catch(() => console.error(JSON.stringify({ level: 'error', message: 'Password reset delivery failed' })));
    }
    res.json({ data: { message: 'If the account is eligible, reset instructions will be sent.' }, meta: {} });
  }));
  router.post('/reset-password', limiter, wrap(async (req, res) => {
    if (!bodyIs(req.body, ['token', 'newPassword']) || !/^[a-f0-9]{64}$/.test(req.body.token) || req.body.newPassword.length < 12 || Buffer.byteLength(req.body.newPassword) > 72) return fail(res, req, 400, 'INVALID_REQUEST', 'Invalid token or password');
    const passwordHash = await bcrypt.hash(req.body.newPassword, 12);
    const user = await User.findOneAndUpdate({ resetHash: hash(req.body.token), resetExpiresAt: { $gt: new Date() }, isActive: true }, { $set: { passwordHash }, $unset: { resetHash: 1, resetExpiresAt: 1 }, $inc: { authVersion: 1 } });
    if (!user) return fail(res, req, 400, 'INVALID_RESET', 'Invalid or expired reset token');
    clear(res);
    res.json({ data: { reset: true }, meta: {} });
  }));
  return { router, authenticate, authorize, csrfProtection };
}
