// Préparation du son des fichiers déposés, sur des WAV fictifs fabriqués ici : un en-tête piégé est refusé
// avant toute grosse réservation de mémoire, un vrai fichier est converti par paquets bornés.
//   node --test tests/conversion.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { convertir, formatReel } from '../renderer/conversion.js';

function wav({ rate, channels = 1, bits = 16, align = channels * bits / 8, seconds = 0, bytes = null }) {
  const size = bytes ?? Math.round(seconds * rate) * align;
  const data = Buffer.alloc(44 + size);
  data.write('RIFF'); data.writeUInt32LE(data.length - 8, 4); data.write('WAVEfmt ', 8);
  data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20); data.writeUInt16LE(channels, 22); data.writeUInt32LE(rate, 24);
  data.writeUInt32LE(rate * align, 28); data.writeUInt16LE(align, 32); data.writeUInt16LE(bits, 34);
  data.write('data', 36); data.writeUInt32LE(size, 40);
  // Un son fictif : un la à 440 Hz, pour que le rééchantillonnage ait quelque chose à rendre.
  if (bits === 16) for (let at = 44, i = 0; at + 2 <= data.length; at += 2, i += 1) data.writeInt16LE(Math.round(8000 * Math.sin(2 * Math.PI * 440 * Math.floor(i / channels) / rate)), at);
  return new File([data], 'fictif.wav', { type: 'audio/wav' });
}

// Observe chaque Int16Array demandée, et bloque toute demande démesurée avant qu'elle soit faite.
async function observer(action) {
  const Native = globalThis.Int16Array;
  let largest = 0;
  globalThis.Int16Array = new Proxy(Native, { construct(target, args) {
    if (typeof args[0] === 'number') { largest = Math.max(largest, args[0]); if (args[0] > 4 << 20) throw new RangeError('allocation démesurée'); }
    return Reflect.construct(target, args);
  } });
  try { return { result: await action(), largest }; } catch (error) { return { error, largest }; } finally { globalThis.Int16Array = Native; }
}

const recevoir = () => { const packets = []; return { packets, options: { onPcm: buffer => packets.push(buffer.byteLength / 2), onProgress: () => {} } }; };

test('une fréquence impossible (1 Hz) est refusée sans réserver de mémoire ni chercher un autre décodeur', async () => {
  const { packets, options } = recevoir();
  const { error, largest } = await observer(() => convertir(wav({ rate: 1, bytes: 1 << 20 }), options));
  assert.match(error?.message || '', /endommagé/);
  assert.equal(packets.length, 0);
  assert.ok(largest < 1 << 20, `demande de ${largest} échantillons`);
});

test('voies, fréquence trop haute et alignement faux : même refus clair', async () => {
  for (const header of [{ rate: 44100, channels: 0, align: 2 }, { rate: 5_000_000 }, { rate: 44100, channels: 40 }, { rate: 44100, channels: 2, align: 3 }]) {
    const { packets, options } = recevoir();
    const { error } = await observer(() => convertir(wav({ ...header, bytes: 4096 }), options));
    assert.match(error?.message || '', /endommagé/, JSON.stringify(header));
    assert.equal(packets.length, 0);
  }
});

test('un vrai WAV stéréo 44,1 kHz est converti en 16 kHz, par paquets bornés', async () => {
  const { packets, options } = recevoir();
  const { error, largest } = await observer(() => convertir(wav({ rate: 44100, channels: 2, seconds: 3 }), options));
  assert.equal(error, undefined);
  const total = packets.reduce((sum, n) => sum + n, 0);
  // Le filtre garde ses derniers échantillons en attente : quelques millisecondes manquent à la fin.
  assert.ok(Math.abs(total - 48000) < 128, `${total} échantillons pour 3 s`);
  assert.ok(largest <= 1 << 20 && packets.every(n => n <= 1 << 20));
});

test('une basse fréquence légitime (8 kHz, sur-échantillonnée) garde des paquets bornés', async () => {
  const { packets, options } = recevoir();
  const { error } = await observer(() => convertir(wav({ rate: 8000, seconds: 70 }), options));
  assert.equal(error, undefined);
  assert.ok(packets.length > 1 && packets.every(n => n <= 1 << 20), packets.join(','));
  assert.ok(Math.abs(packets.reduce((sum, n) => sum + n, 0) - 70 * 16000) < 128);
});

// 8 décembre : un MP4 nommé .mp3 (sortie de visio) était lu comme un MP3 et refusé. Le contenu décide.
test('le format se lit dans les premiers octets, pas dans le nom', () => {
  const head = (...values) => { const b = new Uint8Array(12); values.forEach((v, i) => { b[i] = typeof v === 'string' ? v.charCodeAt(0) : v; }); return b; };
  const text = (at, word, b = new Uint8Array(12)) => { [...word].forEach((c, i) => { b[at + i] = c.charCodeAt(0); }); return b; };
  assert.equal(formatReel(text(4, 'ftyp')), 'mp4');
  assert.equal(formatReel(text(4, 'mdat')), 'mp4');
  assert.equal(formatReel(text(8, 'WAVE', text(0, 'RIFF'))), 'wav');
  assert.equal(formatReel(text(0, 'ID3')), 'mp3');
  assert.equal(formatReel(head(0xff, 0xfb, 0x90)), 'mp3');
  assert.equal(formatReel(head(0xff, 0xf1, 0x50)), 'bloc');
  assert.equal(formatReel(text(0, 'OggS')), 'bloc');
  assert.equal(formatReel(head(0x1a, 0x45, 0xdf, 0xa3)), 'bloc');
  assert.equal(formatReel(new Uint8Array(12).fill(7)), null);
});

test('un WAV nommé .mp3 est converti comme un WAV', async () => {
  const { packets, options } = recevoir();
  const named = new File([await wav({ rate: 16000, seconds: 2 }).arrayBuffer()], 'Entretien fictif.mp3', { type: 'audio/mpeg' });
  const { error } = await observer(() => convertir(named, options));
  assert.equal(error, undefined);
  assert.ok(Math.abs(packets.reduce((sum, n) => sum + n, 0) - 32000) < 128);
});
