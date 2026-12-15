// Les appels du moteur sont relevés à l'endroit où il serait lancé.
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const test = require('node:test');
const { wavHeader, RATE } = require('../main/recorder');
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'transcriber-result-test-'));
const engine = path.join(base, 'fake-engine');
fs.writeFileSync(engine, 'not executable');
process.env.TRANSCRIRE_WHISPER_CLI = engine;
let response;
const invocations = [];
const originalLoad = Module._load;
Module._load = function (name, ...args) {
  if (name === 'electron') return { app: { isPackaged: false } };
  if (name === 'node:child_process') return { spawn: (_file, args, {cwd}) => {
    invocations.push(args);
    const child = new EventEmitter();
    child.stderr = new EventEmitter();
    child.stderr.setEncoding = () => {};
    queueMicrotask(() => {
      fs.writeFileSync(path.resolve(cwd,args[args.indexOf('-of')+1])+'.json', response);
      child.emit('close', 0);
    });
    return child;
  } };
  return originalLoad.call(this, name, ...args);
};
const transcriber = require('../main/transcriber');
const { analyse } = require('../main/transcription-pipeline');
const { catalog } = require('../main/models');
Module._load = originalLoad;
test.after(()=>fs.rmSync(base,{recursive:true,force:true}));
const run = () => transcriber.run({ audio: path.join(base, 'audio.wav'), base: path.join(base, 'result'), model: path.join(base, 'model.bin'), onProgress: () => {} });

test('une sortie moteur invalide est refusée sans faire tomber le processus principal ; la suivante fonctionne', { timeout: 3000 }, async () => {
  for (const raw of ['{"transcription":', '{"transcription":{}}', '{"transcription":[{"text":null}]}']) {
    response = raw;
    await assert.rejects(run(), /résultat.*invalide/i);
    assert.equal(transcriber.active(), false);
  }
  response = JSON.stringify({ transcription: [{ offsets: { from: 1000, to: 2500 }, text: ' Une phrase fictive. ' }] });
  const result = await run();
  assert.deepEqual(result.segments, [{ debut: 1, fin: 2.5, texte: 'Une phrase fictive.' }]);
});

const audio = path.join(base,'entretien-fictif.wav');
function writePcm(frames) {
  fs.writeFileSync(audio,wavHeader(frames*2));
  fs.truncateSync(audio,44+frames*2);
}
function analyseMono(origin, modelId, options={}) {
  const model=catalog.modeles.find(m=>m.id===modelId);
  return analyse({tracks:{audio}, folder:base, origin, model:path.join(base,model.fichier),
    vad:path.join(base,'vad.bin'), transcriber, diarizer:{diagnostics:()=>({})}, progress:()=>{},
    asrIdentity:{model:model.sha256,engine:'moteur du test'}, ...options});
}
test('seul un fichier déposé avec Rapide à partir de dix minutes reçoit -mc 0',async()=>{
  const limit=600*RATE;
  response=JSON.stringify({transcription:[]});
  for (const [origin,model,frames,expected] of [
    ['fichier','rapide',limit-1,false], ['fichier','rapide',limit,true], ['fichier','rapide',limit+1,true],
    ['fichier','precis',limit,false], ['fichier','leger',limit,false], ['enregistrement','rapide',limit,false],
    [undefined,'rapide',limit,false]
  ]) {
    writePcm(frames);
    invocations.length=0;
    const saved=await analyseMono(origin,model);
    assert.equal(invocations.length,1);
    const args=invocations[0], at=args.indexOf('-mc');
    assert.deepEqual(at<0 ? [] : args.slice(at,at+2), expected ? ['-mc','0'] : [], [origin,model,frames].join(' '));
    assert.equal(saved.asr_sources.voix.fingerprint.max_context,expected ? 0 : undefined);
  }
});

test('la durée du WAV déposé détermine le seuil avant le rééchantillonnage', async () => {
  const { convertir } = await import('../renderer/conversion.js');
  response = JSON.stringify({transcription: []});
  for (const frames of [600 * RATE - 1, 600 * RATE]) {
    writePcm(frames);
    const file = new File([fs.readFileSync(audio)], 'entretien.wav');
    let preparedFrames = 0;
    const sourceDuration = await convertir(file, {
      onPcm: packet => { preparedFrames += packet.byteLength / 2; }, onProgress: () => {}
    });
    assert.equal(sourceDuration, frames / RATE);
    writePcm(preparedFrames);
    invocations.length = 0;
    const saved = await analyseMono('fichier', 'rapide', {sourceDuration});
    assert.equal(invocations.length, 1);
    assert.equal(invocations[0].includes('-mc'), frames === 600 * RATE);
    assert.equal(saved.asr_sources.voix.fingerprint.max_context, frames === 600 * RATE ? 0 : undefined);
  }
});

test('un ancien texte reste réutilisable pour les voix et un recalcul complet adopte le réglage demandé',async()=>{
  writePcm(600*RATE);
  const result=text=>JSON.stringify({transcription:[{offsets:{from:1000,to:2600},text}]});
  response=result(' Paroles avant le réglage.');
  const previous=await analyseMono('enregistrement','rapide');
  const reuse=previous.asr_sources;
  response=result(' Paroles après le réglage.');
  invocations.length=0;
  const voices=await analyseMono('fichier','rapide',{reuse,voicesOnly:true});
  assert.equal(invocations.length,0);
  assert.deepEqual(voices.asr_sources,reuse);
  const fresh=await analyseMono('fichier','rapide',{reuse});
  assert.equal(invocations.length,1);
  assert.equal(fresh.segments[0].texte,'Paroles après le réglage.');
  const again=await analyseMono('fichier','rapide',{reuse:fresh.asr_sources});
  assert.equal(invocations.length,1);
  assert.deepEqual(again.asr_sources,fresh.asr_sources);
});
