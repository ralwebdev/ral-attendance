import 'dotenv/config';

export function loadConfig(env = process.env) {
  const nodeEnv = env.NODE_ENV || 'development';
  if (!['development', 'test', 'production'].includes(nodeEnv)) throw new Error('Invalid NODE_ENV');
  const port = Number(env.PORT || 4000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT');
  if (!env.MONGODB_URI || !/^mongodb(?:\+srv)?:\/\//.test(env.MONGODB_URI)) throw new Error('Valid MONGODB_URI is required');
  let origin;
  try { origin = new URL(env.APP_ORIGIN); } catch { throw new Error('Valid APP_ORIGIN is required'); }
  if (!['http:', 'https:'].includes(origin.protocol) || origin.origin !== env.APP_ORIGIN || (nodeEnv === 'production' && origin.protocol !== 'https:')) throw new Error('APP_ORIGIN must be an origin using HTTPS in production');
  if ((env.APP_TIMEZONE || 'Asia/Kolkata') !== 'Asia/Kolkata') throw new Error('APP_TIMEZONE must be Asia/Kolkata');
  const trustProxyHops = env.TRUST_PROXY_HOPS === undefined || env.TRUST_PROXY_HOPS === '' ? 0 : Number(env.TRUST_PROXY_HOPS);
  if (!Number.isInteger(trustProxyHops) || trustProxyHops < 0 || trustProxyHops > 3) throw new Error('TRUST_PROXY_HOPS must be between 0 and 3');
  return { nodeEnv, port, mongoUri: env.MONGODB_URI, appOrigin: origin.origin, timezone: 'Asia/Kolkata', trustProxyHops };
}
