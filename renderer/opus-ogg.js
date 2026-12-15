// Copie compressée d'un fichier déposé sans compression (WAV, FLAC) : Opus dans un fichier Ogg, écrit au fil
// de la préparation, depuis le même son 16 kHz mono que la transcription. La parole y tient en 24 kbit/s,
// soit environ 11 Mo par heure au lieu de 115 Mo à 16 kHz et 635 Mo pour un WAV de qualité CD.
// Encodeur Opus de Chromium (WebCodecs), conteneur Ogg écrit ici (RFC 3533 et RFC 7845).
const RATE = 16000, BITRATE = 24000, PAGE_PACKETS = 50, PRESKIP = 312;
const CONFIG = { codec: 'opus', sampleRate: RATE, numberOfChannels: 1, bitrate: BITRATE };

const TABLE = new Uint32Array(256).map((_, n) => {
  let c = n << 24;
  for (let k = 0; k < 8; k += 1) c = c & 0x80000000 ? (c << 1) ^ 0x04c11db7 : c << 1;
  return c >>> 0;
});
function crc(bytes) {
  let c = 0;
  for (const byte of bytes) c = ((c << 8) ^ TABLE[((c >>> 24) ^ byte) & 0xff]) >>> 0;
  return c;
}

const ascii = text => Uint8Array.from(text, char => char.charCodeAt(0));

function page(packets, { granule, sequence, flags, serial }) {
  const lacing = [];
  for (const packet of packets) {
    let n = packet.length;
    while (n >= 255) { lacing.push(255); n -= 255; }
    lacing.push(n);
  }
  const size = packets.reduce((sum, packet) => sum + packet.length, 0);
  const out = new Uint8Array(27 + lacing.length + size), view = new DataView(out.buffer);
  out.set(ascii('OggS'));
  out[5] = flags;
  view.setBigUint64(6, BigInt(granule), true);
  view.setUint32(14, serial, true);
  view.setUint32(18, sequence, true);
  out[26] = lacing.length;
  out.set(lacing, 27);
  let at = 27 + lacing.length;
  for (const packet of packets) { out.set(packet, at); at += packet.length; }
  view.setUint32(22, crc(out), true);
  return out;
}

function head(preskip) {
  const out = new Uint8Array(19), view = new DataView(out.buffer);
  out.set(ascii('OpusHead'));
  out[8] = 1; out[9] = 1;
  view.setUint16(10, preskip, true);
  view.setUint32(12, RATE, true);
  return out;
}

function tags() {
  const vendor = ascii('Expect Transcription'), out = new Uint8Array(16 + vendor.length), view = new DataView(out.buffer);
  out.set(ascii('OpusTags'));
  view.setUint32(8, vendor.length, true);
  out.set(vendor, 12);
  return out;
}

export async function compressionPossible() {
  try { return typeof AudioEncoder === 'function' && (await AudioEncoder.isConfigSupported(CONFIG)).supported; } catch { return false; }
}

/** Reçoit le PCM 16 bits 16 kHz mono par `push`, rend les pages Ogg par `onBytes` ; `finish` dit si tout a été écrit. */
export class CompresseurOpus {
  constructor(onBytes) {
    this.onBytes = onBytes;
    this.serial = crypto.getRandomValues(new Uint32Array(1))[0];
    this.sequence = 0;
    this.samples = 0;
    this.granule = 0;
    this.preskip = PRESKIP;
    this.pending = [];
    this.failed = null;
    this.started = false;
    this.encoder = new AudioEncoder({ output: (chunk, meta) => this.packet(chunk, meta), error: error => { this.failed = error; } });
    this.encoder.configure(CONFIG);
  }

  // Les en-têtes attendent le premier paquet : l'encodeur y donne son retard réel (pré-saut).
  headers(meta) {
    const description = meta?.decoderConfig?.description;
    if (description) {
      const bytes = new Uint8Array(ArrayBuffer.isView(description) ? description.buffer : description);
      if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 8)) === 'OpusHead') this.preskip = bytes[10] | (bytes[11] << 8);
    }
    this.emit([head(this.preskip)], 0, 0x02);
    this.emit([tags()], 0, 0);
    this.granule = this.preskip;
    this.started = true;
  }

  packet(chunk, meta) {
    if (!this.started) this.headers(meta);
    const bytes = new Uint8Array(chunk.byteLength);
    chunk.copyTo(bytes);
    this.granule += Math.round((chunk.duration || 20000) * 48 / 1000);
    this.pending.push({ bytes, granule: this.granule });
    // Une page pleine part, mais le dernier paquet reste : la page de fin en a toujours un.
    if (this.pending.length > PAGE_PACKETS) {
      const full = this.pending.splice(0, PAGE_PACKETS);
      this.emit(full.map(item => item.bytes), full.at(-1).granule, 0);
    }
  }

  emit(packets, granule, flags) {
    this.onBytes(page(packets, { granule, sequence: this.sequence, flags, serial: this.serial }));
    this.sequence += 1;
  }

  push(buffer) {
    if (this.failed) return;
    const pcm = new Int16Array(buffer);
    if (!pcm.length) return;
    const data = new AudioData({ format: 's16', sampleRate: RATE, numberOfChannels: 1, numberOfFrames: pcm.length, timestamp: Math.round(this.samples * 1e6 / RATE), data: pcm });
    this.samples += pcm.length;
    try { this.encoder.encode(data); } catch (error) { this.failed = error; } finally { data.close(); }
  }

  // Dernière page : sa position s'arrête à la fin réelle du son, le décodeur retire le rembourrage de l'encodeur.
  async finish() {
    try { if (!this.failed) await this.encoder.flush(); } catch (error) { this.failed = error; }
    try { this.encoder.close(); } catch {}
    if (this.failed || !this.started) return false;
    this.emit(this.pending.map(item => item.bytes), Math.min(this.granule, this.preskip + this.samples * 3), 0x04);
    this.pending = [];
    return true;
  }

  cancel() {
    this.failed = this.failed || new Error('arrêt');
    try { this.encoder.close(); } catch {}
  }
}
