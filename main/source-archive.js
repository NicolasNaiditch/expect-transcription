// Gzip fourni par Node : mémoire bornée, contrôle intégral avant de retirer un WAV.
const fs = require('node:fs');
const { createHash, randomUUID } = require('node:crypto');
const { Transform, Writable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { createGzip, createGunzip } = require('node:zlib');
const path = require('node:path');

function clearInterrupted(target) {
  const prefix = path.basename(target) + '.';
  for (const name of fs.readdirSync(path.dirname(target))) {
    if (!name.startsWith(prefix) || !/^[a-f0-9-]{36}\.part$/.test(name.slice(prefix.length))) continue;
    const candidate = path.join(path.dirname(target), name);
    if (fs.lstatSync(candidate).isFile()) fs.rmSync(candidate);
  }
}

function meter(limit = Infinity) {
  const hash = createHash('sha256'); let bytes = 0;
  const stream = new Transform({ transform(chunk, _, done) {
    bytes += chunk.length;
    if (bytes > limit) return done(new Error('Archive audio plus longue que prévu.'));
    hash.update(chunk); done(null, chunk);
  } });
  return { stream, result: () => ({ bytes, sha256: hash.digest('hex') }) };
}

async function inspect(file, expected) {
  const measured = meter(expected.bytes);
  await pipeline(fs.createReadStream(file), createGunzip(), measured.stream, new Writable({ write(_chunk, _encoding, done) { done(); } }));
  const result = measured.result();
  if (result.bytes !== expected.bytes || result.sha256 !== expected.sha256) throw new Error('L’archive audio ne correspond pas aux pistes d’origine.');
  return result;
}

async function archive(wav, target, channels) {
  clearInterrupted(target);
  const temporary = `${target}.${randomUUID()}.part`, measured = meter();
  try {
    await pipeline(fs.createReadStream(wav), measured.stream, createGzip(), fs.createWriteStream(temporary, { flags: 'wx', mode: 0o600 }));
    const manifest = { ...measured.result(), format: 'wav-pcm16-gzip', rate: 16000, channels,
      order: channels === 2 ? ['ordinateur', 'micro'] : ['mix'], duration: (fs.statSync(wav).size - 44) / (32000 * channels) };
    await inspect(temporary, manifest);
    // Ouvert en écriture : Windows refuse de forcer sur le disque un fichier ouvert en lecture seule (EPERM).
    const handle = fs.openSync(temporary, 'r+'); try { fs.fsyncSync(handle); } finally { fs.closeSync(handle); }
    fs.renameSync(temporary, target);
    return manifest;
  } finally { fs.rmSync(temporary, { force: true }); }
}

async function restore(source, target, expected) {
  if (!expected || !Number.isSafeInteger(expected.bytes) || expected.bytes < 44 || expected.bytes > 0xffffffff || !/^[a-f0-9]{64}$/.test(expected.sha256)) throw new Error('Manifeste audio invalide.');
  clearInterrupted(target);
  const temporary = `${target}.${randomUUID()}.part`, measured = meter(expected.bytes);
  try {
    await pipeline(fs.createReadStream(source), createGunzip(), measured.stream, fs.createWriteStream(temporary, { flags: 'wx', mode: 0o600 }));
    const result = measured.result();
    if (result.bytes !== expected.bytes || result.sha256 !== expected.sha256) throw new Error('Archive audio altérée : les pistes n’ont pas été restaurées.');
    fs.renameSync(temporary, target);
  } finally { fs.rmSync(temporary, { force: true }); }
}

module.exports = { archive, restore, inspect };
