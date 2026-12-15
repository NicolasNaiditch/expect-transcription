// Écrit l'enregistrement au fil de l'eau : WebM tel que produit par MediaRecorder (image et son, ou son
// seul), un WAV 16 kHz mono destiné à la transcription et, si l'ordinateur et le micro sont tous deux
// enregistrés, leurs deux pistes dans un WAV 16 kHz stéréo (créé au premier paquet reçu). Un arrêt brutal
// laisse des fichiers relisibles. Sans fichier WebM, seul le WAV est écrit : c'est le cas d'un fichier
// déposé qu'on convertit.
const fs = require('node:fs');

const RATE = 16000;
const sessions = new Map();

function wavHeader(dataBytes, channels = 1) {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0); header.writeUInt32LE(36 + dataBytes, 4); header.write('WAVE', 8);
  header.write('fmt ', 12); header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(RATE, 24); header.writeUInt32LE(RATE * 2 * channels, 28); header.writeUInt16LE(2 * channels, 32); header.writeUInt16LE(16, 34);
  header.write('data', 36); header.writeUInt32LE(dataBytes, 40);
  return header;
}

// Retourne le nombre de trames réellement présentes, après correction de l'en-tête (mono ou stéréo, d'après
// l'en-tête déjà écrit).
function fixWav(file) {
  if (!fs.existsSync(file)) return 0;
  const handle = fs.openSync(file, 'r+');
  try {
    const head = Buffer.alloc(44);
    const read = fs.readSync(handle, head, 0, 44, 0);
    const channels = read === 44 && head.toString('ascii', 0, 4) === 'RIFF' && head.readUInt16LE(22) === 2 ? 2 : 1;
    const frame = 2 * channels, bytes = Math.floor(Math.max(0, fs.fstatSync(handle).size - 44) / frame) * frame;
    fs.writeSync(handle, wavHeader(bytes, channels), 0, 44, 0);
    return bytes / frame;
  } finally { fs.closeSync(handle); }
}

function start(id, videoFile, audioFile, tracksFile = null) {
  if (sessions.size) throw new Error('Un enregistrement est déjà en cours.');
  const audio = fs.openSync(audioFile, 'w');
  fs.writeSync(audio, wavHeader(0));
  sessions.set(id, { video: videoFile ? fs.openSync(videoFile, 'w') : null, audio, audioFile, tracks: null, tracksFile, samples: 0, videoBytes: 0 });
}

function session(id) {
  const value = sessions.get(id);
  if (!value) throw new Error('Aucun enregistrement en cours.');
  return value;
}

function appendVideo(id, chunk) {
  const value = session(id), buffer = Buffer.from(chunk);
  if (value.video === null) return;
  fs.writeSync(value.video, buffer);
  value.videoBytes += buffer.length;
}

function appendAudio(id, chunk) {
  const value = session(id), buffer = Buffer.from(chunk);
  fs.writeSync(value.audio, buffer, 0, buffer.length & ~1);
  value.samples += buffer.length >> 1;
}

// Les deux pistes, entrelacées (ordinateur, micro) : le fichier naît au premier paquet.
function appendTracks(id, chunk) {
  const value = session(id), buffer = Buffer.from(chunk);
  if (!value.tracksFile) return;
  if (value.tracks === null) { value.tracks = fs.openSync(value.tracksFile, 'w'); fs.writeSync(value.tracks, wavHeader(0, 2)); }
  fs.writeSync(value.tracks, buffer, 0, buffer.length & ~3);
}

function finish(id) {
  const value = session(id);
  sessions.delete(id);
  if (value.video !== null) fs.closeSync(value.video);
  fs.closeSync(value.audio);
  if (value.tracks !== null) { fs.closeSync(value.tracks); fixWav(value.tracksFile); }
  const samples = fixWav(value.audioFile);
  return { duree_s: Math.round(samples / RATE), octets_video: value.videoBytes };
}

function active() { return sessions.size > 0; }

module.exports = { start, appendVideo, appendAudio, appendTracks, finish, fixWav, active, RATE, wavHeader };
