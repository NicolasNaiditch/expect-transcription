// Nombre de personnes indiqué : sherpa-onnx rendait souvent une voix de moins que les classes demandées (banc du
// 15 décembre 2026). L'app redemande avec une classe de plus, jusqu'à trois, et garde la première réponse qui montre
// assez de voix qui durent. Moteur simulé ici : aucune vraie diarisation.
//   node --test tests/nombre-de-voix.test.cjs
const Module = require('node:module');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const stub = require('./stubs/electron');
const calls = [];
let answer = () => '';
const fakeChild = { spawn(binary, args) {
  const classes = Number((args.find(a => a.startsWith('--clustering.num-clusters=')) || '=0').split('=')[1]);
  calls.push(classes);
  const child = new EventEmitter();
  child.stdout = new PassThrough(); child.stderr = new PassThrough(); child.kill = () => {};
  setImmediate(() => { child.stdout.end(answer(classes)); child.stderr.end(); setImmediate(() => child.emit('close', 0)); });
  return child;
} };
// Le binaire de repérage n'existe que sur un poste où le moteur a été préparé : ici, le diarizer le croit présent.
const realFs = require('node:fs');
const fakeFs = { ...realFs, existsSync: file => /sherpa-onnx-offline-speaker-diarization/.test(String(file)) || realFs.existsSync(file) };
const load = Module._load;
Module._load = function (request, parent, ...rest) {
  if (request === 'electron') return stub;
  if (request === 'node:child_process') return fakeChild;
  if (request === 'node:fs' && parent && /diarizer\.js$/.test(parent.filename)) return fakeFs;
  return load.call(this, request, parent, ...rest);
};
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const diarizer = require('../main/diarizer');

const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'voix-'));
const wav = path.join(folder, 'son.wav');
fs.writeFileSync(wav, '');
const models = { segmentation: path.join(folder, 'seg.onnx'), empreinte: path.join(folder, 'emb.onnx') };
// n voix de 20 s chacune, plus une miette de 2 s.
const speakers = n => Array.from({ length: n }, (_, i) => `${i * 20}.000 -- ${i * 20 + 20}.000 speaker_0${i}`).join('\n') + `\n${n * 20}.000 -- ${n * 20 + 2}.000 speaker_0${n}\n`;

test('le nombre indiqué est tenu : une classe de plus quand le moteur perd une voix', async () => {
  calls.length = 0;
  answer = classes => speakers(classes - 1); // le moteur rend une voix de moins, plus une miette
  const turns = await diarizer.diarize(wav, models, 3);
  assert.deepEqual(calls, [3, 4]);
  assert.equal(new Set(turns.filter(t => t.fin - t.debut >= 8).map(t => t.voix)).size, 3);
});

test('une seule passe quand le moteur rend déjà le nombre indiqué ; aucune en automatique', async () => {
  calls.length = 0;
  answer = classes => speakers(classes || 2);
  await diarizer.diarize(wav, models, 2);
  await diarizer.diarize(wav, models, 0);
  await diarizer.diarize(wav, models, 1);
  assert.deepEqual(calls, [2, 0, 1]);
});

test('au plus trois classes de plus ; sinon la réponse qui montre le plus de voix', async () => {
  calls.length = 0;
  answer = classes => speakers(Math.min(classes, 4) - 2);
  const turns = await diarizer.diarize(wav, models, 5);
  assert.deepEqual(calls, [5, 6, 7, 8]);
  assert.equal(new Set(turns.filter(t => t.fin - t.debut >= 8).map(t => t.voix)).size, 2);
});

test('un nombre impossible est refusé avant tout lancement', async () => {
  calls.length = 0;
  await assert.rejects(diarizer.diarize(wav, models, 17), /Nombre de voix invalide/);
  await assert.rejects(diarizer.diarize(wav, models, 1.5), /Nombre de voix invalide/);
  assert.deepEqual(calls, []);
});
