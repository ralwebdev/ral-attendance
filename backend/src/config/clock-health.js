import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const runFile = promisify(execFile);

export function parseChrony(output, maxOffsetMs, referenceMaxAgeSeconds, now = Date.now()) {
  const offset = output.match(/^System time\s*:\s*([\d.]+) seconds (fast|slow) of NTP time\s*$/mi);
  const leap = output.match(/^Leap status\s*:\s*(.+?)\s*$/mi);
  const stratum = output.match(/^Stratum\s*:\s*(\d+)\s*$/mi);
  const reference = output.match(/^Ref time \(UTC\)\s*:\s*(.+?)\s*$/mi);
  if (!offset || !leap || !stratum || !reference || !Number.isFinite(Number(offset[1])) || !Number.isFinite(maxOffsetMs) || !Number.isFinite(referenceMaxAgeSeconds)) return { status: 'UNKNOWN' };
  const offsetMs = Number(offset[1]) * 1000;
  const referenceTime = Date.parse(`${reference[1].trim()} GMT`);
  if (!Number.isFinite(offsetMs) || !Number.isFinite(referenceTime)) return { status: 'UNKNOWN' };
  const referenceAgeSeconds = Math.round((now - referenceTime) / 1000);
  return { status: leap[1].trim() === 'Normal' && Number(stratum[1]) >= 1 && Number(stratum[1]) <= 15 && offsetMs <= maxOffsetMs && referenceAgeSeconds >= 0 && referenceAgeSeconds <= referenceMaxAgeSeconds ? 'SYNCHRONIZED' : 'UNSYNCHRONIZED', offsetMs, referenceAgeSeconds };
}

export function createClockHealth(env = process.env, runner = runFile) {
  const threshold = Number(env.CLOCK_MAX_OFFSET_MS), maxAge = Number(env.CLOCK_HEALTH_MAX_AGE_SECONDS), referenceMaxAge = Number(env.CLOCK_REFERENCE_MAX_AGE_SECONDS);
  const configured = /^\d+(?:\.\d+)?$/.test(env.CLOCK_MAX_OFFSET_MS || '') && Number.isFinite(threshold) && threshold > 0 && /^\d+$/.test(env.CLOCK_HEALTH_MAX_AGE_SECONDS || '') && Number.isSafeInteger(maxAge) && maxAge >= 30 && maxAge <= 3600 && /^\d+$/.test(env.CLOCK_REFERENCE_MAX_AGE_SECONDS || '') && Number.isSafeInteger(referenceMaxAge) && referenceMaxAge >= 30 && referenceMaxAge <= 86400;
  let sample = { status: 'UNKNOWN', checkedAt: null };
  async function refresh() {
    const checkedAt = new Date().toISOString();
    if (!configured) { sample = { status: 'UNKNOWN', checkedAt }; return; }
    try { const { stdout } = await runner('chronyc', ['tracking'], { timeout: 3000, windowsHide: true, maxBuffer: 16384 }); sample = { ...parseChrony(stdout, threshold, referenceMaxAge), checkedAt }; }
    catch { sample = { status: 'UNKNOWN', checkedAt }; }
  }
  function get() {
    const age = sample.checkedAt ? Date.now() - Date.parse(sample.checkedAt) : NaN;
    if (!configured || !Number.isFinite(age) || age < 0 || age > maxAge * 1000) return { status: 'UNKNOWN', checkedAt: sample.checkedAt };
    return { ...sample };
  }
  return { refresh, get };
}
