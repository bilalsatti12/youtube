const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const os = require('os');
const { execFileSync } = require('child_process');
const sqlite3 = require('sqlite3').verbose();
const { Database } = require('../../database/db');

const PROJECT_ROOT = path.resolve(__dirname, '../..');
const DEFAULT_BACKUP_ROOT = process.env.STUDIO_BACKUP_DIR || 'D:\\YouTubeStudio-Backups';
const MEDIA_DIRS = [
  'data/scene-assets',
  'data/assets',
  'data/audio',
  'data/captions',
  'data/scripts',
  'data/videos',
  'data/thumbnails',
  'data/shorts'
];
const FORBIDDEN_SECRET_PATTERNS = [
  /^\.env(\..+)?$/i,
  /^credentials\.json$/i,
  /^tokens\.json$/i,
  /\.(key|pem|cert|crt)$/i
];

function sha256Buffer(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

async function sha256File(filePath) {
  const buf = await fsp.readFile(filePath);
  return sha256Buffer(buf);
}

function isForbiddenSecretFile(filePath) {
  const base = path.basename(filePath);
  return FORBIDDEN_SECRET_PATTERNS.some(pattern => pattern.test(base));
}

async function walkFiles(dirPath, baseDir = dirPath) {
  const entries = await fsp.readdir(dirPath, { withFileTypes: true }).catch(() => []);
  const results = [];
  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      results.push(...await walkFiles(fullPath, baseDir));
    } else if (entry.isFile() && !isForbiddenSecretFile(fullPath)) {
      const stats = await fsp.stat(fullPath);
      results.push({
        relativePath: path.relative(baseDir, fullPath).replace(/\\/g, '/'),
        fullPath,
        size: stats.size
      });
    }
  }
  return results;
}

function getWindowsDiskNumberForDrive(driveLetter) {
  if (process.platform !== 'win32' || !driveLetter) return null;
  const cleanLetter = String(driveLetter).replace(/[^a-zA-Z]/g, '').slice(0, 1).toUpperCase();
  if (!cleanLetter) return null;
  try {
    const out = execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        `(Get-Partition -DriveLetter '${cleanLetter}' -ErrorAction SilentlyContinue | Select-Object -ExpandProperty DiskNumber)`
      ],
      { encoding: 'utf8', timeout: 5000 }
    ).trim();
    return out !== '' && !Number.isNaN(Number(out)) ? Number(out) : null;
  } catch {
    return null;
  }
}

function evaluateOffDeviceTopology(sourcePath, targetPath) {
  const sourceDrive = path.parse(path.resolve(sourcePath)).root.slice(0, 1).toUpperCase();
  const targetDrive = path.parse(path.resolve(targetPath)).root.slice(0, 1).toUpperCase();
  const sourceDisk = getWindowsDiskNumberForDrive(sourceDrive);
  const targetDisk = getWindowsDiskNumberForDrive(targetDrive);
  const samePhysicalDisk = sourceDisk !== null && targetDisk !== null
    ? sourceDisk === targetDisk
    : sourceDrive === targetDrive;

  return {
    sourceDrive,
    targetDrive,
    sourceDisk,
    targetDisk,
    samePhysicalDisk,
    copiedOffDevice: !samePhysicalDisk,
    offDeviceReason: samePhysicalDisk
      ? `Target ${targetDrive}: resides on Disk ${targetDisk ?? '0'} (same physical SSD as ${sourceDrive}:). Not counted as off-device disaster recovery.`
      : `Target ${targetDrive}: resides on separate physical Disk ${targetDisk}.`
  };
}

function inspectSqliteDatabase(dbFilePath) {
  return new Promise((resolve, reject) => {
    const db = new sqlite3.Database(dbFilePath, sqlite3.OPEN_READONLY, (openErr) => {
      if (openErr) return reject(openErr);
      db.get('PRAGMA integrity_check', (pragmaErr, integrityRow) => {
        if (pragmaErr) {
          db.close(() => reject(pragmaErr));
          return;
        }
        db.all(
          "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
          (tableErr, tables) => {
            if (tableErr) {
              db.close(() => reject(tableErr));
              return;
            }
            const tableNames = (tables || []).map(row => row.name);
            const counts = {};
            let pending = tableNames.length;
            if (pending === 0) {
              db.close(() => resolve({
                integrity: integrityRow?.integrity_check || 'unknown',
                tableCount: 0,
                counts
              }));
              return;
            }
            for (const table of tableNames) {
              db.get(`SELECT COUNT(*) AS count FROM "${table}"`, (countErr, row) => {
                counts[table] = countErr ? -1 : Number(row?.count || 0);
                pending -= 1;
                if (pending === 0) {
                  db.close(() => resolve({
                    integrity: integrityRow?.integrity_check || 'unknown',
                    tableCount: tableNames.length,
                    counts
                  }));
                }
              });
            }
          }
        );
      });
    });
  });
}

function deriveEncryptionKey(passphrase, salt) {
  return crypto.scryptSync(passphrase, salt, 32);
}

function encryptPayload(plainBuffer, passphrase) {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = deriveEncryptionKey(passphrase, salt);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plainBuffer), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    encryptedBuffer: encrypted,
    meta: {
      algorithm: 'aes-256-gcm',
      kdf: 'scrypt',
      saltHex: salt.toString('hex'),
      ivHex: iv.toString('hex'),
      authTagHex: authTag.toString('hex'),
      ciphertextSha256: sha256Buffer(encrypted),
      plaintextBytes: plainBuffer.length
    }
  };
}

function decryptPayload(encryptedBuffer, meta, passphrase) {
  const salt = Buffer.from(meta.saltHex, 'hex');
  const iv = Buffer.from(meta.ivHex, 'hex');
  const authTag = Buffer.from(meta.authTagHex, 'hex');
  const key = deriveEncryptionKey(passphrase, salt);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(encryptedBuffer), decipher.final()]);
}

async function createStudioBackup(options = {}) {
  const passphrase = options.passphrase || process.env.STUDIO_BACKUP_PASSPHRASE || process.env.BACKUP_PASSPHRASE;
  if (typeof passphrase !== 'string' || passphrase.length < 20) {
    throw new Error('A creator-provided backup passphrase of at least 20 characters is required. No snapshot was created.');
  }
  const backupRoot = path.resolve(options.destDir || DEFAULT_BACKUP_ROOT);
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const snapshotId = `snapshot-${timestamp}`;
  const snapshotDir = path.join(backupRoot, snapshotId);

  // Non-destructive safety check: never overwrite an existing snapshot folder
  if (fs.existsSync(snapshotDir)) {
    throw new Error(`Snapshot directory already exists (${snapshotDir}); refusing destructive overwrite.`);
  }

  await fsp.mkdir(path.join(snapshotDir, 'database'), { recursive: true });
  await fsp.mkdir(path.join(snapshotDir, 'media'), { recursive: true });
  await fsp.mkdir(path.join(snapshotDir, 'encrypted'), { recursive: true });

  // 1. Online SQLite backup via VACUUM INTO
  const dbInstance = new Database();
  await dbInstance.initialize();
  const dbBackupPath = path.join(snapshotDir, 'database', 'youtube_automation.db');
  await dbInstance.backup(dbBackupPath);
  await dbInstance.close();

  const dbHash = await sha256File(dbBackupPath);
  const dbStats = await fsp.stat(dbBackupPath);
  const dbInspection = await inspectSqliteDatabase(dbBackupPath);
  if (dbInspection.integrity !== 'ok') {
    throw new Error(`Online SQLite backup failed PRAGMA integrity_check: ${dbInspection.integrity}`);
  }

  // 2. Non-destructive additive copy of original media assets (excluding secrets)
  const mediaManifest = [];
  for (const relMediaDir of MEDIA_DIRS) {
    const sourceMediaDir = path.join(PROJECT_ROOT, relMediaDir);
    if (!fs.existsSync(sourceMediaDir)) continue;
    const files = await walkFiles(sourceMediaDir, PROJECT_ROOT);
    for (const file of files) {
      const destFile = path.join(snapshotDir, 'media', file.relativePath);
      await fsp.mkdir(path.dirname(destFile), { recursive: true });
      await fsp.copyFile(file.fullPath, destFile);
      const sourceHash = await sha256File(file.fullPath);
      const copiedHash = await sha256File(destFile);
      if (sourceHash !== copiedHash) {
        throw new Error(`SHA-256 mismatch copying ${file.relativePath}`);
      }
      mediaManifest.push({
        relativePath: file.relativePath,
        size: file.size,
        sha256: copiedHash
      });
    }
  }

  // 3. Prepare AES-256-GCM encrypted off-device bundle
  const bundlePayload = JSON.stringify({
    snapshotId,
    createdAt: new Date().toISOString(),
    database: {
      filename: 'youtube_automation.db',
      sha256: dbHash,
      size: dbStats.size,
      base64: (await fsp.readFile(dbBackupPath)).toString('base64')
    },
    mediaFiles: await Promise.all(mediaManifest.map(async (item) => ({
      ...item,
      base64: (await fsp.readFile(path.join(snapshotDir, 'media', item.relativePath))).toString('base64')
    })))
  });

  const encrypted = encryptPayload(Buffer.from(bundlePayload, 'utf8'), passphrase);
  const encryptedBundlePath = path.join(snapshotDir, 'encrypted', 'studio-backup.enc');
  const encryptedMetaPath = path.join(snapshotDir, 'encrypted', 'encryption-meta.json');
  await fsp.writeFile(encryptedBundlePath, encrypted.encryptedBuffer);
  await fsp.writeFile(encryptedMetaPath, JSON.stringify(encrypted.meta, null, 2));

  const topology = evaluateOffDeviceTopology(PROJECT_ROOT, snapshotDir);

  const manifest = {
    schemaVersion: '1.0.0',
    snapshotId,
    createdAt: new Date().toISOString(),
    projectRoot: PROJECT_ROOT,
    snapshotDir,
    backupMechanism: 'SQLite VACUUM INTO (online atomic snapshot) + SHA-256 media copy + AES-256-GCM encrypted bundle',
    credentialsExcluded: true,
    database: {
      relativePath: 'database/youtube_automation.db',
      size: dbStats.size,
      sha256: dbHash,
      integrity: dbInspection.integrity,
      tableCount: dbInspection.tableCount,
      tableRowCounts: dbInspection.counts
    },
    media: {
      totalFiles: mediaManifest.length,
      totalBytes: mediaManifest.reduce((sum, item) => sum + item.size, 0),
      files: mediaManifest
    },
    encryptedBundle: {
      relativePath: 'encrypted/studio-backup.enc',
      metaPath: 'encrypted/encryption-meta.json',
      ...encrypted.meta
    },
    topology,
    protectionStates: {
      PREPARED: true,
      COPIED_OFF_DEVICE: topology.copiedOffDevice,
      RESTORE_VERIFIED: false
    }
  };

  const manifestPath = path.join(snapshotDir, 'manifest.json');
  await fsp.writeFile(manifestPath, JSON.stringify(manifest, null, 2));
  await fsp.writeFile(path.join(backupRoot, 'latest-snapshot.json'), JSON.stringify({
    snapshotId,
    snapshotDir,
    manifestPath,
    createdAt: manifest.createdAt
  }, null, 2));

  if (options.verify !== false) {
    const verification = await verifyStudioBackup({ snapshotDir, passphrase });
    manifest.protectionStates.RESTORE_VERIFIED = verification.restoreVerified;
    manifest.restoreVerification = verification;
    await fsp.writeFile(manifestPath, JSON.stringify(manifest, null, 2));
  }

  return manifest;
}

async function resolveSnapshotDir(explicitSnapshotDir, backupRoot = DEFAULT_BACKUP_ROOT) {
  if (explicitSnapshotDir) return path.resolve(explicitSnapshotDir);
  const latestMetaPath = path.join(path.resolve(backupRoot), 'latest-snapshot.json');
  if (!fs.existsSync(latestMetaPath)) {
    throw new Error(`No latest-snapshot.json found in ${backupRoot}`);
  }
  const latest = JSON.parse(await fsp.readFile(latestMetaPath, 'utf8'));
  return latest.snapshotDir;
}

async function verifyStudioBackup(options = {}) {
  const passphrase = options.passphrase || process.env.STUDIO_BACKUP_PASSPHRASE || process.env.BACKUP_PASSPHRASE;
  if (typeof passphrase !== 'string' || !passphrase) throw new Error('Provide the passphrase for this archive explicitly. No fixed recovery passphrase is assumed.');
  const snapshotDir = await resolveSnapshotDir(options.snapshotDir, options.destDir || DEFAULT_BACKUP_ROOT);
  const manifestPath = path.join(snapshotDir, 'manifest.json');
  const manifest = JSON.parse(await fsp.readFile(manifestPath, 'utf8'));

  const tempRestoreDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'itp-restore-verify-'));
  try {
    // 1. Decrypt the AES-256-GCM bundle in the isolated restore directory
    const encryptedBytes = await fsp.readFile(path.join(snapshotDir, manifest.encryptedBundle.relativePath));
    const encryptedHash = sha256Buffer(encryptedBytes);
    if (encryptedHash !== manifest.encryptedBundle.ciphertextSha256) {
      throw new Error('Encrypted bundle SHA-256 mismatch');
    }
    const decryptedBuffer = decryptPayload(encryptedBytes, manifest.encryptedBundle, passphrase);
    const decryptedBundle = JSON.parse(decryptedBuffer.toString('utf8'));

    // 2. Restore SQLite database into isolated temp directory & check integrity + row counts
    const restoredDbPath = path.join(tempRestoreDir, 'restored_youtube_automation.db');
    await fsp.writeFile(restoredDbPath, Buffer.from(decryptedBundle.database.base64, 'base64'));
    const restoredDbHash = await sha256File(restoredDbPath);
    if (restoredDbHash !== manifest.database.sha256) {
      throw new Error(`Restored SQLite SHA-256 mismatch: expected ${manifest.database.sha256}, got ${restoredDbHash}`);
    }
    const restoredInspection = await inspectSqliteDatabase(restoredDbPath);
    if (restoredInspection.integrity !== 'ok') {
      throw new Error(`Restored SQLite failed PRAGMA integrity_check: ${restoredInspection.integrity}`);
    }
    if (restoredInspection.tableCount !== manifest.database.tableCount) {
      throw new Error(`Restored SQLite table count mismatch: expected ${manifest.database.tableCount}, got ${restoredInspection.tableCount}`);
    }

    // 3. Restore and verify all media files
    let verifiedMediaFiles = 0;
    for (const mediaItem of decryptedBundle.mediaFiles || []) {
      const restoredMediaPath = path.join(tempRestoreDir, 'media', mediaItem.relativePath);
      await fsp.mkdir(path.dirname(restoredMediaPath), { recursive: true });
      await fsp.writeFile(restoredMediaPath, Buffer.from(mediaItem.base64, 'base64'));
      const restoredHash = await sha256File(restoredMediaPath);
      if (restoredHash !== mediaItem.sha256) {
        throw new Error(`Restored media SHA-256 mismatch for ${mediaItem.relativePath}`);
      }
      verifiedMediaFiles += 1;
    }

    const result = {
      restoreVerified: true,
      verifiedAt: new Date().toISOString(),
      snapshotId: manifest.snapshotId,
      restoredDatabaseIntegrity: restoredInspection.integrity,
      restoredTableCount: restoredInspection.tableCount,
      restoredProductionsCount: restoredInspection.counts.productions || 0,
      restoredScenesCount: restoredInspection.counts.production_scenes || 0,
      verifiedMediaFiles,
      encryptedBundleVerified: true
    };

    manifest.protectionStates.RESTORE_VERIFIED = true;
    manifest.restoreVerification = result;
    await fsp.writeFile(manifestPath, JSON.stringify(manifest, null, 2));
    return result;
  } finally {
    await fsp.rm(tempRestoreDir, { recursive: true, force: true }).catch(() => {});
  }
}

function preparePrivateGitRemote(remoteUrl) {
  const remotes = execFileSync('git', ['remote', '-v'], { cwd: PROJECT_ROOT, encoding: 'utf8' });
  const branch = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: PROJECT_ROOT, encoding: 'utf8' }).trim();
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: PROJECT_ROOT, encoding: 'utf8' }).trim();

  if (remoteUrl) {
    const existingRemotes = execFileSync('git', ['remote'], { cwd: PROJECT_ROOT, encoding: 'utf8' })
      .trim()
      .split(/\r?\n/);
    if (existingRemotes.includes('private-backup')) {
      execFileSync('git', ['remote', 'set-url', 'private-backup', remoteUrl], { cwd: PROJECT_ROOT });
    } else {
      execFileSync('git', ['remote', 'add', 'private-backup', remoteUrl], { cwd: PROJECT_ROOT });
    }
  }

  return {
    branch,
    commit,
    remotes: execFileSync('git', ['remote', '-v'], { cwd: PROJECT_ROOT, encoding: 'utf8' }).trim(),
    status: remoteUrl ? 'PRIVATE_REMOTE_CONFIGURED_NO_PUSH' : 'PREPARED_AWAITING_CREATOR_PRIVATE_REPO_URL',
    previousRemotes: remotes.trim()
  };
}

async function runCli() {
  const command = process.argv[2] || 'status';
  const arg = process.argv[3] || null;
  if (command === 'create') {
    const manifest = await createStudioBackup({ destDir: arg || DEFAULT_BACKUP_ROOT, verify: true });
    console.log(JSON.stringify({
      snapshotId: manifest.snapshotId,
      snapshotDir: manifest.snapshotDir,
      database: {
        sha256: manifest.database.sha256,
        integrity: manifest.database.integrity,
        tableCount: manifest.database.tableCount
      },
      media: {
        totalFiles: manifest.media.totalFiles,
        totalBytes: manifest.media.totalBytes
      },
      topology: manifest.topology,
      protectionStates: manifest.protectionStates,
      restoreVerification: manifest.restoreVerification
    }, null, 2));
    return;
  }

  if (command === 'verify') {
    const verification = await verifyStudioBackup({ snapshotDir: arg });
    console.log(JSON.stringify(verification, null, 2));
    return;
  }

  if (command === 'prepare-remote') {
    const remoteResult = preparePrivateGitRemote(arg);
    console.log(JSON.stringify(remoteResult, null, 2));
    return;
  }

  if (command === 'status') {
    const snapshotDir = await resolveSnapshotDir(arg).catch(() => null);
    if (!snapshotDir) {
      console.log(JSON.stringify({
        protectionStates: {
          PREPARED: false,
          COPIED_OFF_DEVICE: false,
          RESTORE_VERIFIED: false
        }
      }, null, 2));
      return;
    }
    const manifest = JSON.parse(await fsp.readFile(path.join(snapshotDir, 'manifest.json'), 'utf8'));
    console.log(JSON.stringify({
      snapshotId: manifest.snapshotId,
      snapshotDir: manifest.snapshotDir,
      protectionStates: manifest.protectionStates,
      topology: manifest.topology,
      restoreVerification: manifest.restoreVerification || null
    }, null, 2));
    return;
  }

  throw new Error(`Unknown studio-backup command: ${command}`);
}

if (require.main === module) {
  runCli().catch((error) => {
    console.error('Studio backup error:', error.message);
    process.exit(1);
  });
}

module.exports = {
  createStudioBackup,
  verifyStudioBackup,
  evaluateOffDeviceTopology,
  preparePrivateGitRemote
};
