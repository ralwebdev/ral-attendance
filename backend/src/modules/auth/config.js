export function loadAuthConfig(env = process.env) {
  const secret = env.JWT_ACCESS_SECRET;
  if (!secret || Buffer.byteLength(secret) < 32) throw new Error('JWT_ACCESS_SECRET must contain at least 32 bytes');
  function duration(name, max) {
    const n = Number(env[name]);
    if (!Number.isInteger(n) || n < 1 || n > max) throw new Error(`${name} must be a positive number of seconds within its security limit`);
    return n;
  }
  return { secret, accessSeconds: duration('ACCESS_TOKEN_SECONDS', 3600), refreshSeconds: duration('REFRESH_TOKEN_SECONDS', 2592000), resetSeconds: duration('RESET_TOKEN_SECONDS', 3600) };
}
