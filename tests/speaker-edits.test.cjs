const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { edit, model } = require('../main/speaker-edits');
const archives = require('../main/source-archive');
const raw = () => ({ segments: [{ debut:0, fin:20, texte:'Présentation', locuteur:'o1' }, { debut:20, fin:24, texte:'Une question', locuteur:'m1' }], locuteurs:[{id:'o1',nom:'Ordinateur 1',groupe:'ordinateur'},{id:'m1',nom:'Micro 1',groupe:'micro'}] });

test('homonymes, regroupement explicite et annulation après réouverture', () => {
  let value=edit(raw(),{type:'rename',names:{o1:'Camille',m1:'Camille'}});
  assert.equal(value.locuteurs.length,2);
  value=edit(value,{type:'merge',from:'m1',target:'o1'});
  assert.equal(value.locuteurs.length,1); assert.equal(value.speaker_review.raw.segments[1].locuteur,'m1');
  value=edit(JSON.parse(JSON.stringify(value)),{type:'undo'});
  assert.equal(value.locuteurs.length,2); assert.equal(value.segments[1].locuteur,'m1');
});
test('créer, attribuer, vider un nom et annuler sans réécrire le moteur', () => {
  let value=edit(raw(),{type:'create',name:'Personne ajoutée',segment_ids:['s00001']});
  assert.equal(value.segments[1].locuteur,'v1');
  value=edit(value,{type:'rename',names:{o1:''}}); assert.equal(value.locuteurs[0].nom,'Ordinateur 1');
  assert.throws(()=>edit(value,{type:'merge',from:'absent',target:'o1'}));
  assert.throws(()=>edit(value,{type:'rename',revision:99,names:{o1:'Autre'}}));
  assert.equal(model(value).voices[0].source,'Ordinateur');
});
test('archive sans perte, flux borné et restitution identique ; altération refusée', async t => {
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'voix-archive-'));t.after(()=>fs.rmSync(folder,{recursive:true,force:true}));
  const wav=path.join(folder,'pistes.wav'), gzip=path.join(folder,'pistes.gz'), out=path.join(folder,'restaure.wav');
  const data=Buffer.alloc(64000*8+44); for(let n=44;n<data.length;n+=2)data.writeInt16LE((n*97)%30000,n);
  fs.writeFileSync(wav,data);
  const manifest=await archives.archive(wav,gzip,2);
  assert.deepEqual(manifest.order,['ordinateur','micro']);
  await archives.restore(gzip,out,manifest);assert.deepEqual(fs.readFileSync(out),data);
  fs.rmSync(out);fs.truncateSync(gzip,50);
  await assert.rejects(archives.restore(gzip,out,manifest));assert.equal(fs.existsSync(out),false);assert.deepEqual(fs.readFileSync(wav),data);
  assert.equal(fs.readdirSync(folder).some(name=>name.endsWith('.part')),false);
});
test('une erreur d’écriture laisse le WAV et la précédente archive utilisables', async t => {
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'voix-echec-'));t.after(()=>fs.rmSync(folder,{recursive:true,force:true}));
  const wav=path.join(folder,'source.wav');fs.writeFileSync(wav,Buffer.alloc(1000));
  await assert.rejects(archives.archive(wav,path.join(folder,'absent','pistes.gz'),2));assert.equal(fs.statSync(wav).size,1000);
});
test('disque plein pendant le flux : source et archive précédente intactes, reprise possible',async t=>{
  const {Writable}=require('node:stream');
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'voix-disque-'));t.after(()=>fs.rmSync(folder,{recursive:true,force:true}));
  const wav=path.join(folder,'audio.wav'),gzip=path.join(folder,'audio.gz');fs.writeFileSync(wav,Buffer.alloc(100000,17));
  const manifest=await archives.archive(wav,gzip,1),before=fs.readFileSync(gzip),original=fs.createWriteStream;
  fs.createWriteStream=()=>new Writable({write(_chunk,_encoding,done){done(Object.assign(Error('Disque plein fictif'),{code:'ENOSPC'}));}});
  try{await assert.rejects(archives.archive(wav,gzip,1),{code:'ENOSPC'});}finally{fs.createWriteStream=original;}
  assert.deepEqual(fs.readFileSync(gzip),before);assert.equal(fs.statSync(wav).size,100000);
  await archives.inspect(gzip,manifest);await archives.archive(wav,gzip,1);
});
test('reprise après interruption : fragment reconnu retiré et archive restaurée à l’identique',async t=>{
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'voix-interruption-'));t.after(()=>fs.rmSync(folder,{recursive:true,force:true}));
  const wav=path.join(folder,'audio.wav'),gzip=path.join(folder,'audio.gz');fs.writeFileSync(wav,Buffer.alloc(320044,31));
  const fragment=gzip+'.12345678-1234-1234-1234-123456789abc.part';fs.writeFileSync(fragment,'flux interrompu');
  const manifest=await archives.archive(wav,gzip,1);assert.equal(fs.existsSync(fragment),false);
  const out=path.join(folder,'reprise.wav');await archives.restore(gzip,out,manifest);assert.deepEqual(fs.readFileSync(out),fs.readFileSync(wav));
});
test('une ancienne transcription est lue sans réécriture ; nouvelles versions et noms restent accessibles',()=>{
  const Module=require('node:module'),load=Module._load;
  Module._load=function(request,...args){return request==='electron'?require('./stubs/electron'):load.call(this,request,...args);};
  let library;try{library=require('../main/library');}finally{Module._load=load;}
  const id=library.create({title:'Versions fictives',source:'son',sounds:{micro:true}}).id;
  const original=JSON.stringify(raw());fs.writeFileSync(library.file(id,'json'),original);
  library.transcript(id);assert.equal(fs.readFileSync(library.file(id,'json'),'utf8'),original);
  const named=edit(library.transcript(id),{type:'rename',names:{o1:'Camille'}});library.saveTranscript(id,named);
  library.saveTranscript(id,{...raw(),version:'nouvelle'},true);
  const versions=library.versions(id);assert.equal(versions.length,1);assert.equal(versions[0].locuteurs[0].nom,'Camille');
  assert.equal(library.transcript(id).locuteurs[0].nom,'Ordinateur 1');
  assert.throws(()=>edit(library.transcript(id),{type:'rename',transcript_version:'legacy',names:{o1:'Ancien nom'}}));
});
