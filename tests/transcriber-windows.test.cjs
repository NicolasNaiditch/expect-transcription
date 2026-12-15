const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),Module=require('node:module'),{EventEmitter}=require('node:events');
const {wavHeader}=require('../main/recorder');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'asr-windows-')),audio=path.join(dir,'audio.wav');
process.env.TRANSCRIRE_VAD_CLI=path.join(dir,'whisper-vad-speech-segments');fs.writeFileSync(process.env.TRANSCRIRE_VAD_CLI,'fixture');
process.env.TRANSCRIRE_WHISPER_CLI=path.join(dir,'whisper-cli');fs.writeFileSync(process.env.TRANSCRIRE_WHISPER_CLI,'fixture');
fs.writeFileSync(audio,Buffer.concat([wavHeader(50*32000),Buffer.alloc(50*32000)]));
let hold=null,spawns=[];
const original=Module._load;
Module._load=function(name,...args){
 if(name==='electron')return {app:{isPackaged:false}};
 if(name==='node:child_process')return {spawn:(file,args,{cwd})=>{
  const child=new EventEmitter();child.stdout=new EventEmitter();child.stderr=new EventEmitter();child.stdout.setEncoding=child.stderr.setEncoding=()=>{};
  const vad=path.basename(file).includes('vad-speech');spawns.push(vad?'vad':'asr');
  child.kill=()=>queueMicrotask(()=>child.emit('close',null));
  queueMicrotask(()=>{
   if(hold===(vad?'vad':'asr'))return;
   if(vad)child.stdout.emit('data','Detected 2 speech segments:\nSpeech segment 0: start = 100.00, end = 300.00\nSpeech segment 1: start = 4000.00, end = 4200.00\n');
   else{const base=path.resolve(cwd,args[args.indexOf('-of')+1]);fs.writeFileSync(base+'.json',JSON.stringify({transcription:[{offsets:{from:0,to:1500},text:' Non, pas encore. '}]}));child.stderr.emit('data','progress = 50%');}
   child.emit('close',0);
  });return child;
 }};
 return original.call(this,name,...args);
};
const transcriber=require('../main/transcriber');Module._load=original;
const catalog=require('../modeles.json');
const args={audio,source:'micro',base:path.join(dir,'result'),model:path.join(dir,catalog.modeles.find(m=>m.id==='rapide').fichier),vad:path.join(dir,'vad.bin'),onProgress:()=>{}};

test('phrases répétées dans deux fenêtres : toutes conservées, vraie origine horaire, temporaires retirés',async()=>{
 spawns=[];hold=null;const progress=[];const promise=transcriber.run({...args,onProgress:value=>progress.push(value)});
 assert.equal(transcriber.active(),true);assert.throws(()=>transcriber.run(args),/déjà/);
 const result=await promise;assert.deepEqual(spawns,['vad','asr','asr']);assert.equal(result.segments.length,2);
 assert.deepEqual(result.segments.map(s=>s.debut),[1,40]);assert.equal(result.text.match(/Non/g).length,2);
 assert(progress.every((v,i)=>v>=0&&v<=100&&(!i||v>=progress[i-1])));assert.equal(progress.at(-1),100);
 assert.equal(transcriber.active(),false);assert(!fs.readdirSync(dir).some(n=>n.startsWith('.speech-windows-')));
});

for(const phase of ['vad','asr'])test('annulation pendant '+phase+' : verrou libéré et original intact',async()=>{
 hold=phase;spawns=[];const before=fs.readFileSync(audio),promise=transcriber.run(args);
 while(!spawns.includes(phase))await new Promise(resolve=>setTimeout(resolve,1));
 assert.equal(transcriber.cancel(),true);await assert.rejects(promise,error=>error.cancelled);
 assert.equal(transcriber.active(),false);assert.deepEqual(fs.readFileSync(audio),before);assert(!fs.readdirSync(dir).some(n=>n.startsWith('.speech-windows-')));
});

test('annulation au premier retour d’avancement : aucun moteur lancé',async()=>{
 hold=null;spawns=[];const promise=transcriber.run({...args,onProgress:()=>transcriber.cancel()});
 await assert.rejects(promise,error=>error.cancelled);assert.deepEqual(spawns,[]);assert.equal(transcriber.active(),false);
});

test('bibliothèque atteinte par un lien : les chemins natifs utilisent le vrai dossier',async()=>{
 hold=null;spawns=[];const alias=dir+'-alias';fs.symlinkSync(dir,alias,'dir');
 try{const result=await transcriber.run({...args,audio:path.join(alias,'audio.wav'),base:path.join(alias,'result')});assert.equal(result.segments.length,2);assert.deepEqual(spawns,['vad','asr','asr']);}
 finally{fs.rmSync(alias);}
});

test('Précis conserve son décodage VAD validé : pas de généralisation d’une stratégie régressive',async()=>{
 hold=null;spawns=[];
 const result=await transcriber.run({...args,model:path.join(dir,catalog.modeles.find(m=>m.id==='precis').fichier)});
 assert.deepEqual(spawns,['asr']);assert.equal(result.speech_windows,undefined);assert.equal(transcriber.active(),false);
});

test('Rapide ordinateur et import conservent leur décodage validé ; seuls les micros séparés changent',async()=>{
 hold=null;
 for(const source of ['ordinateur','voix',undefined]){spawns=[];const result=await transcriber.run({...args,source});assert.deepEqual(spawns,['asr']);assert.equal(result.speech_windows,undefined);}
});
