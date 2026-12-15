const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const Module=require('node:module'),load=Module._load;
Module._load=function(request,...args){return request==='electron'?require('./stubs/electron'):load.call(this,request,...args);};
const realDiarizer=require('../main/diarizer');
const {analyse}=require('../main/transcription-pipeline');

test('deux ASR successifs conservent les chevauchements et les identités des deux sources',async t=>{
 const folder=fs.mkdtempSync(path.join(os.tmpdir(),'analyse-pistes-'));t.after(()=>fs.rmSync(folder,{recursive:true,force:true}));
 const sequence=[];let active=0;
 const transcriber={run:async({audio})=>{assert.equal(active++,0);const side=path.basename(audio,'.wav');sequence.push('ASR:'+side);await new Promise(resolve=>setTimeout(resolve,2));active--;return {segments:[{debut:2,fin:8,texte:side}]};}};
 const diarizer={THRESHOLD:.7,splitTracks:()=>{},assign:realDiarizer.assign,diarize:async(audio,_models,count)=>{sequence.push('voix:'+path.basename(audio,'.wav')+':'+count);return [{debut:2,fin:8,voix:0}];}};
 const out=await analyse({tracks:{stereo:'fictif'},folder,transcriber,diarizer,model:'fictif',speakers:{},counts:{ordinateur:3,micro:2},progress:()=>{}});
 assert.deepEqual(sequence,['ASR:ordinateur','voix:ordinateur:3','ASR:micro','voix:micro:2']);
 assert.deepEqual(out.segments.map(s=>s.locuteur),['o1','m1']);assert.deepEqual(out.segments.map(s=>s.debut),[2,2]);assert.equal(out.locuteurs.length,2);
 assert.equal(fs.readdirSync(folder).length,0);
});
test('seul au micro contourne seulement le repérage de la pièce ; échec nettoie les copies',async t=>{
 const folder=fs.mkdtempSync(path.join(os.tmpdir(),'analyse-echec-'));t.after(()=>fs.rmSync(folder,{recursive:true,force:true}));
 const sides=[];const diarizer={THRESHOLD:.7,assign:realDiarizer.assign,splitTracks:()=>{},diarize:async(audio)=>{sides.push(path.basename(audio));return [{debut:0,fin:4,voix:9}];}};
 const args={tracks:{stereo:'fictif'},folder,model:'fictif',speakers:{},solo:true,diarizer,transcriber:{run:async()=>({segments:[{debut:0,fin:4,texte:'Fictif'}]})},progress:()=>{}};
 const out=await analyse(args);assert.deepEqual(sides,['ordinateur.wav']);assert.equal(out.locuteurs.length,2);
 await assert.rejects(analyse({...args,transcriber:{run:async()=>{throw Error('Échec simulé');}}}));assert.equal(fs.readdirSync(folder).length,0);
});
test('sans repérage disponible, aucune personne unique n’est inventée à partir de sa seule source',async t=>{
 const folder=fs.mkdtempSync(path.join(os.tmpdir(),'analyse-sans-voix-'));t.after(()=>fs.rmSync(folder,{recursive:true,force:true}));
 const result=await analyse({tracks:{audio:'fictif.wav'},folder,model:'fictif',transcriber:{run:async()=>({segments:[{debut:0,fin:4,texte:'Deux personnes peuvent parler ici.'}]})},diarizer:realDiarizer,progress:()=>{}});
 assert.equal(result.locuteurs.length,0);assert.equal(result.segments[0].locuteur,undefined);assert.equal(result.segments[0].provenance,'voix');
});

test('changer seulement les voix réutilise l’ASR brut ; audio, modèle ou résultat altéré invalident la reprise',async t=>{
 const folder=fs.mkdtempSync(path.join(os.tmpdir(),'analyse-reprise-'));t.after(()=>fs.rmSync(folder,{recursive:true,force:true}));
 const audio=path.join(folder,'source.wav');fs.writeFileSync(audio,'source entièrement fictive');
 let calls=0,voices=0;
 const args={tracks:{audio},folder,model:'fictif',speakers:{},asrIdentity:{model:'modèle-1',vad:'vad-1'},
  transcriber:{run:async()=>{calls++;return {segments:[{debut:0,fin:2,texte:'Je refuse.'}]};}},
  diarizer:{...realDiarizer,diarize:async()=>{voices++;return [{debut:0,fin:2,voix:0}];}},progress:()=>{}};
 const first=await analyse(args);
 const second=await analyse({...args,counts:{voix:2},reuse:first.asr_sources});
 assert.equal(calls,1);assert.equal(voices,2);assert.equal(second.segments[0].texte,'Je refuse.');
 assert.equal(second.speaker_diagnostics.sources[0].requested,2);assert.equal(second.speaker_diagnostics.sources[0].review,true);
 await analyse({...args,asrIdentity:{model:'modèle-2',vad:'vad-1'},reuse:first.asr_sources});assert.equal(calls,2);
 first.asr_sources.voix.result.segments[0].texte='Correction non brute';
 await analyse({...args,reuse:first.asr_sources});assert.equal(calls,3);
 fs.appendFileSync(audio,' changé');await analyse({...args,reuse:second.asr_sources});assert.equal(calls,4);
});

test('seul au micro : un passage qui recopie l’ordinateur reste à vérifier, sans voix ni suppression',async t=>{
 const folder=fs.mkdtempSync(path.join(os.tmpdir(),'analyse-echo-solo-'));t.after(()=>fs.rmSync(folder,{recursive:true,force:true}));
 const remote='Nous avançons sur le budget de mars avec la commission.';
 const transcriber={run:async({audio})=>path.basename(audio,'.wav')==='ordinateur'
   ?{segments:[{debut:1,fin:4,texte:remote}]}
   :{segments:[{debut:1.2,fin:4,texte:'nous avançons sur le budget de mars avec la commission'},
               {debut:2,fin:3,texte:'Je ne suis pas d’accord.'},
               {debut:7.5,fin:10,texte:'Nous avançons sur le budget de mars, je répète.'}]}};
 const diarizer={THRESHOLD:.7,splitTracks:()=>{},assign:realDiarizer.assign,diarize:async()=>[{debut:0,fin:5,voix:0}]};
 const out=await analyse({tracks:{stereo:'fictif'},folder,transcriber,diarizer,model:'fictif',speakers:{},solo:true,progress:()=>{}});
 const micro=out.segments.filter(s=>s.provenance==='micro');
 assert.equal(micro.length,3);
 const echo=micro.find(s=>s.debut===1.2);
 assert.equal(echo.echo_possible,true);assert.equal(echo.locuteur,undefined);assert.equal(echo.attribution,'a_verifier');
 assert.ok(micro.find(s=>s.debut===2).locuteur,'L’interruption pendant l’ordinateur garde la voix du micro');
 assert.ok(micro.find(s=>s.debut===7.5).locuteur,'Une répétition décalée n’est pas un écho');
});
