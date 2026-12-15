// Binaires sans lesquels le paquet ne transcrit pas : main/transcriber.js lit les deux premiers (empreinte de toute
// transcription, détecteur de parole compris), main/diarizer.js les suivants. Contrôlés par preparer-moteur.mjs.
import fs from 'node:fs';
import path from 'node:path';

export const REQUIS = {
  mac: ['whisper-cli', 'whisper-vad-speech-segments', 'sherpa-onnx-offline-speaker-diarization', 'libonnxruntime.dylib'],
  win: ['whisper-cli.exe', 'whisper-vad-speech-segments.exe', 'sherpa-onnx-offline-speaker-diarization.exe', 'onnxruntime.dll']
};

/** Noms requis absents (ou vides) de `dossier`, pour `plateforme` (mac ou win). */
export function manquants(plateforme, dossier) {
  return REQUIS[plateforme].filter(name => {
    try { return !fs.statSync(path.join(dossier, name)).size; } catch { return true; }
  });
}
