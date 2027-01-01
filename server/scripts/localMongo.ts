import fs from 'fs';
import net from 'net';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import mongoose from 'mongoose';
import { MongoBinary } from 'mongodb-memory-server-core';

const PORT = 27017;
const HOST = '127.0.0.1';
const DB_PATH = path.resolve(__dirname, '../../.mongo-data');
const FALLBACK_MONGO_VERSION = '7.0.24';

function findCachedBinary(): string | null {
  const cacheDir = path.join(os.homedir(), '.cache', 'mongodb-binaries');
  if (!fs.existsSync(cacheDir)) return null;
  const entries = fs
    .readdirSync(cacheDir)
    .filter((name) => name.startsWith('mongod') && !name.endsWith('.md5'))
    .sort()
    .reverse();
  if (entries.length === 0) return null;
  return path.join(cacheDir, entries[0]);
}

function waitForPort(port: number, host: string, timeoutMs = 30000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const socket = net.createConnection({ port, host });
      socket.once('connect', () => {
        socket.end();
        resolve();
      });
      socket.once('error', () => {
        socket.destroy();
        if (Date.now() > deadline) {
          reject(new Error(`Timed out waiting for MongoDB on ${host}:${port}`));
        } else {
          setTimeout(attempt, 250);
        }
      });
    };
    attempt();
  });
}

async function ensureReplicaSet(): Promise<void> {
  const conn = await mongoose
    .createConnection(`mongodb://${HOST}:${PORT}/admin?directConnection=true`, {
      serverSelectionTimeoutMS: 5000,
    })
    .asPromise();

  try {
    const adminDb = conn.db!.admin();
    try {
      await adminDb.command({ replSetGetStatus: 1 });
    } catch {
      await adminDb.command({
        replSetInitiate: {
          _id: 'rs0',
          members: [{ _id: 0, host: `localhost:${PORT}` }],
        },
      });
    }

    // Wait until this node becomes PRIMARY so transactions work immediately.
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline) {
      const hello = await adminDb.command({ hello: 1 });
      if (hello.isWritablePrimary) return;
      await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error('MongoDB replica set rs0 did not reach PRIMARY state in time.');
  } finally {
    await conn.close();
  }
}

async function main(): Promise<void> {
  fs.mkdirSync(DB_PATH, { recursive: true });
  const binaryPath =
    findCachedBinary() ?? (await MongoBinary.getPath({ version: FALLBACK_MONGO_VERSION }));

  console.log(`[mongo] Starting local MongoDB Replica Set (rs0) at ${DB_PATH}...`);
  const mongod = spawn(
    binaryPath,
    [
      '--replSet',
      'rs0',
      '--port',
      String(PORT),
      '--bind_ip',
      '127.0.0.1,::1',
      '--ipv6',
      '--dbpath',
      DB_PATH,
      '--quiet',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] }
  );

  mongod.stderr?.on('data', (chunk) => {
    const msg = chunk.toString().trim();
    if (msg) console.error(`[mongo] ${msg}`);
  });

  mongod.on('exit', (code) => {
    if (code && code !== 0) {
      console.error(`[mongo] mongod exited with code ${code}`);
    }
    process.exit(code ?? 0);
  });

  const shutdown = () => {
    if (!mongod.killed) {
      mongod.kill('SIGINT');
      setTimeout(() => {
        if (!mongod.killed) mongod.kill('SIGKILL');
      }, 3000);
    }
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  await waitForPort(PORT, HOST, 30000);
  await ensureReplicaSet();
  console.log(`[mongo] READY on mongodb://localhost:${PORT}/skillhood?replicaSet=rs0`);
}

main().catch((err) => {
  console.error('[mongo] Failed to start local MongoDB:', err);
  process.exit(1);
});
