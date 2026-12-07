import { createPrivateKey, sign } from 'node:crypto';
import { readFile, open } from 'node:fs/promises';
import mongoose from 'mongoose';
import { loadConfig } from '../src/config/env.js';
import { connectDatabase } from '../src/config/database.js';
import { canonicalJson } from '../src/modules/audit/service.js';
import { readCheckpoint, verifyAuditChain } from '../src/modules/audit/verification.js';

// Run only as a separately authorized operator; never configure the private key on the API process.
try {
  const { AUDIT_SIGNING_PRIVATE_KEY_PATH: keyPath, AUDIT_CHECKPOINT_OUTPUT_PATH: outputPath, AUDIT_CHECKPOINT_KEY_ID: keyId, ALLOW_FIRST_AUDIT_CHECKPOINT: bootstrap } = process.env;
  if (!keyPath || !outputPath || !/^[A-Za-z0-9._-]{1,80}$/.test(keyId || '')) throw new Error('Signing key path, output path, and key identifier are required');
  const config = loadConfig(); await connectDatabase(config.mongoUri);
  const previous = await readCheckpoint();
  if (previous.status === 'UNCONFIGURED' && bootstrap !== 'true') throw new Error('First checkpoint requires explicit ALLOW_FIRST_AUDIT_CHECKPOINT=true');
  if (!['UNCONFIGURED', 'SIGNED'].includes(previous.status)) throw new Error('Existing checkpoint is not trusted');
  const verified = await verifyAuditChain(previous);
  if (!verified.chainValid || !['VERIFIED', 'UNANCHORED_TAIL', 'UNANCHORED'].includes(verified.status)) throw new Error('Audit verification failed');
  const key = createPrivateKey(await readFile(keyPath));
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('Signing key must be Ed25519');
  const payload = { version: 1, algorithm: 'Ed25519', sequence: verified.headSequence, hash: verified.headHash, createdAt: new Date().toISOString(), keyId };
  const signature = sign(null, Buffer.from(canonicalJson(payload), 'utf8'), key).toString('base64');
  const output = await open(outputPath, 'wx', 0o600);
  try { await output.writeFile(JSON.stringify({ payload, signature }) + '\n', 'utf8'); } finally { await output.close(); }
  console.log(JSON.stringify({ message: 'Checkpoint signed; place it in protected external storage and update the independently controlled sequence floor', sequence: payload.sequence, keyId }));
} catch (error) { console.error(JSON.stringify({ level: 'error', message: error.message })); process.exitCode = 1; }
finally { await mongoose.disconnect(); }
