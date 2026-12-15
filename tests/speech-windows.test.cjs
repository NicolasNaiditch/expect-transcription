const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const speech=require('../main/speech-windows'),{wavHeader}=require('../main/recorder');

test('VAD natif en centisecondes : silence valide, sortie tronquée ou incohérente refusée',()=>{
 assert.deepEqual(speech.parse('Detected 0 speech segments:\n',120),[]);
 assert.deepEqual(speech.parse('Detected 1 speech segments:\nSpeech segment 0: start = 100.00, end = 300.00\n',2.98),[{start:1,end:2.98}]);
 // La limite native est indicative : une séquence continue de 57 s existe
 // dans le banc. Ne pas la refuser ni couper un mot pour tenir 30 s.
 assert.deepEqual(speech.parse('Detected 1 speech segments:\nSpeech segment 0: start = 1000.00, end = 6700.00\n',90),[{start:10,end:67}]);
 assert.deepEqual(speech.parse('Detected 2 speech segments:\nSpeech segment 0: start = 100.00, end = 300.00\nSpeech segment 1: start = 4000.00, end = 4200.00\n',50),[{start:1,end:3},{start:40,end:42}]);
 for(const raw of ['','Detected 2 speech segments:\nSpeech segment 0: start = 0.00, end = 300.00\n',
  'Detected 1 speech segments:\nSpeech segment 0: start = 0.00, end = 6000.00\n',
  'Detected 2 speech segments:\nSpeech segment 0: start = 0.00, end = 300.00\nSpeech segment 1: start = 200.00, end = 400.00\n'])assert.throws(()=>speech.parse(raw,50),/invalides/);
});

test('une fenêtre conserve octet pour octet le silence original entre deux phrases identiques',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'speech-original-')),source=path.join(dir,'original.wav'),target=path.join(dir,'clip.wav');
 try{
  const samples=Buffer.alloc(50*32000);for(let i=16000;i<48000;i++)samples.writeInt16LE(i%32000,i*2);samples.copy(samples,10*32000,32000,3*32000);
  fs.writeFileSync(source,Buffer.concat([wavHeader(samples.length),samples]));const before=fs.readFileSync(source);
  const windows=speech.group([{start:1,end:3},{start:10,end:12},{start:40,end:42}]);assert.deepEqual(windows,[{start:1,end:12},{start:40,end:42}]);
  await speech.extract(source,target,windows[0],()=>false);
  assert.deepEqual(fs.readFileSync(target).subarray(44),samples.subarray(32000,12*32000));
  assert.deepEqual(fs.readFileSync(source),before);assert.equal(speech.pcm(target).duration,11);
  await assert.rejects(speech.extract(source,path.join(dir,'cancel.wav'),windows[0],()=>true),error=>error.cancelled);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('horaires natifs hors fenêtre : tout le texte conservé, repère global connu, aucun mot inventé',()=>{
 const result=speech.relocate({text:'Non. Non. Tu peux préciser ?\n',segments:[{debut:0,fin:9,texte:'Non. Non. Tu peux préciser ?'}]},{start:112,end:115});
 assert.equal(result.coarse,true);assert.deepEqual(result.segments,[{debut:112,fin:115,texte:'Non. Non. Tu peux préciser ?',timing_status:'coarse'}]);
 const valid=speech.relocate({text:'Non',segments:[{debut:.2,fin:.5,texte:'Non',mots:[{debut:.2,fin:.5,texte:'Non'}]}]},{start:40,end:42});
 assert.equal(valid.segments[0].mots[0].debut,40.2);assert.equal(valid.segments[0].mots[0].fin,40.5);
});

test('WAV interne incohérent ou stéréo refusé avant copie',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'speech-invalid-')),file=path.join(dir,'source.wav');
 try{fs.writeFileSync(file,Buffer.alloc(10));assert.throws(()=>speech.pcm(file),/incomplet/);fs.writeFileSync(file,wavHeader(0,2));assert.throws(()=>speech.pcm(file),/invalide/);}finally{fs.rmSync(dir,{recursive:true,force:true});}
});
