import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, open } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';
import net from 'node:net';
import mongoose from 'mongoose';

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const dataPath = join(root, '.local', 'mongodb');
const logPath = join(root, '.local', 'mongodb.log');
const port = 27029;
const uri = `mongodb://127.0.0.1:${port}/admin?directConnection=true`;
const delay = ms => new Promise(resolveDelay => setTimeout(resolveDelay, ms));

async function portOpen() {
  return new Promise(resolvePort => {
    const socket = net.connect(port, '127.0.0.1');
    socket.setTimeout(1000);
    socket.once('connect', () => { socket.destroy(); resolvePort(true); });
    socket.once('error', () => resolvePort(false));
    socket.once('timeout', () => { socket.destroy(); resolvePort(false); });
  });
}

async function connect() {
  const connection = mongoose.createConnection();
  try { await connection.openUri(uri, { serverSelectionTimeoutMS: 2000 }); return connection; }
  catch (error) { await connection.close(); throw error; }
}

try {
  let started = false;
  if (!await portOpen()) {
    await mkdir(dataPath, { recursive: true });
    const executable = process.env.MONGOD_PATH || (process.platform === 'win32' ? 'C:\\Program Files\\MongoDB\\Server\\7.0\\bin\\mongod.exe' : 'mongod');
    let spawnError;
    if (process.platform === 'win32') {
      const command = "$a=@('--dbpath', ('\"'+$env:RAL_LOCAL_DB_PATH+'\"'), '--port', '27029', '--bind_ip', '127.0.0.1', '--replSet', 'ral_local', '--logpath', ('\"'+$env:RAL_LOCAL_LOG_PATH+'\"'), '--logappend', '--quiet'); Start-Process -FilePath $env:RAL_LOCAL_MONGOD_PATH -ArgumentList $a -WindowStyle Hidden -ErrorAction Stop";
      await promisify(execFile)('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], { windowsHide: true, env: { ...process.env, RAL_LOCAL_DB_PATH: dataPath, RAL_LOCAL_LOG_PATH: logPath, RAL_LOCAL_MONGOD_PATH: executable } });
    } else {
      const log = await open(logPath, 'a');
      const child = spawn(executable, ['--dbpath', dataPath, '--port', String(port), '--bind_ip', '127.0.0.1', '--replSet', 'ral_local', '--quiet'], { detached: true, windowsHide: true, stdio: ['ignore', log.fd, log.fd] });
      child.once('error', error => { spawnError = error; });
      child.unref();
      await log.close();
    }
    for (let attempt = 0; attempt < 30 && !await portOpen(); attempt++) { if (spawnError) throw spawnError; await delay(500); }
    if (spawnError || !await portOpen()) throw new Error('Local MongoDB did not start; check the executable and .local/mongodb.log');
    started = true;
  }
  const connection = await connect();
  try {
    const admin = connection.db.admin();
    const hello = await admin.command({ hello: 1 });
    if (hello.setName && hello.setName !== 'ral_local') throw new Error('Port 27029 belongs to another replica set');
    if (!hello.setName) {
      if (!started) throw new Error('Port 27029 is already in use by another MongoDB instance');
      await admin.command({ replSetInitiate: { _id: 'ral_local', members: [{ _id: 0, host: '127.0.0.1:27029' }] } });
    }
    let primary = false;
    for (let attempt = 0; attempt < 30; attempt++) {
      const state = await admin.command({ hello: 1 });
      if (state.setName !== 'ral_local') throw new Error('Unexpected replica set on port 27029');
      if (state.isWritablePrimary) { primary = true; break; }
      await delay(500);
    }
    if (!primary) throw new Error('Local replica set did not elect a primary');
    console.log('Local development MongoDB replica set is ready on 127.0.0.1:27029.');
  } finally { await connection.close(); }
} catch (error) {
  console.error(`Local MongoDB startup failed: ${error.code || error.message}`);
  process.exitCode = 1;
}
