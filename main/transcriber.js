// whisper.cpp tourne dans un processus séparé : la mémoire est rendue à la fin, l'arrêt est immédiat.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app } = require('electron');
const { parseWhisper } = require('./word-timing');
const speech = require('./speech-windows');

let job = null;
let windowJob = null;

// Dans l'app installée, le moteur est celui du paquet, et lui seul ; l'environnement ne peut pas le changer.
function binary() {
  const name = process.platform === 'win32' ? 'whisper-cli.exe' : 'whisper-cli';
  if (app.isPackaged) {
    const packaged = path.join(process.resourcesPath, 'bin', name);
    if (!fs.existsSync(packaged)) throw new Error('Le moteur de transcription est absent de cette installation. Réinstallez l’application.');
    return packaged;
  }
  const candidates = [
    process.env.TRANSCRIRE_WHISPER_CLI,
    // En développement : là où scripts/preparer-moteur.mjs dépose le moteur vérifié.
    path.join(__dirname, '..', 'vendor', process.platform === 'win32' ? 'win' : 'mac', 'bin', name)
  ].filter(Boolean);
  const found = candidates.find(candidate => fs.existsSync(candidate));
  if (!found) throw new Error('Le moteur de transcription est absent de cette installation. Réinstallez l’application.');
  return found;
}

function vadBinary() {
  const name=process.platform==='win32'?'whisper-vad-speech-segments.exe':'whisper-vad-speech-segments';
  const candidates=app.isPackaged?[path.join(process.resourcesPath,'bin',name)]:[process.env.TRANSCRIRE_VAD_CLI,path.join(__dirname,'..','vendor',process.platform==='win32'?'win':'mac','bin',name)].filter(Boolean);
  const file=candidates.find(file=>fs.existsSync(file));
  if(!file)throw Error('Le composant de détection de parole est absent. Réinstallez l’application ; le son est conservé.');
  return file;
}

function threads() {
  return Math.max(2, Math.min(8, os.cpus().length - 1));
}

function plainText(segments) {
  return segments.map(segment => segment.texte).join('\n') + '\n';
}

// Environnement réduit au nécessaire : rien de ce que l'utilisateur ou un autre programme aurait mis
// (GGML_*, DYLD_*, NODE_*…) n'atteint le moteur.
function environment() {
  const keep = process.platform === 'win32' ? ['SystemRoot', 'windir', 'TEMP', 'TMP', 'USERPROFILE'] : ['HOME', 'TMPDIR', 'LANG'];
  return Object.fromEntries(keep.filter(name => process.env[name]).map(name => [name, process.env[name]]));
}

// Le moteur tourne dans le dossier de l'enregistrement et reçoit des chemins relatifs : sous Windows, un
// titre ou un nom d'utilisateur hors de la page de code du système resterait sinon illisible pour lui.
function decode({ audio, base, model, vad, max_context: maxContext, onProgress }) {
  if (job) throw new Error('Une transcription est déjà en cours.');
  // /var peut être /private/var ; la bibliothèque peut aussi être un lien.
  // Le programme natif reçoit le vrai cwd : calculer ses chemins depuis celui-ci.
  const cwd = fs.realpathSync(path.dirname(audio)), rel = file => path.relative(cwd,path.join(fs.realpathSync(path.dirname(file)),path.basename(file)));
  const args = ['-m', rel(model), '-f', rel(audio), '-l', 'fr', '-t', String(threads()), '-pp', '-oj', '-ml', '1', '-sow', '-of', rel(base)];
  if (vad) args.push('--vad', '-vm', rel(vad));
  if (maxContext === 0) args.push('-mc', '0');
  return new Promise((resolve, reject) => {
    const child = spawn(binary(), args, { cwd, env: environment(), stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    job = { child, cancelled: false };
    let tail = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', text => {
      tail = (tail + text).slice(-4000);
      for (const match of text.matchAll(/progress\s*=\s*(\d+)%/g)) onProgress(Math.min(99, Number(match[1])));
    });
    child.on('error', error => { job = null; reject(error); });
    child.on('close', code => {
      const cancelled = job?.cancelled;
      job = null;
      if (cancelled) return reject(Object.assign(new Error('Transcription arrêtée. Vous pourrez la relancer.'), { cancelled: true }));
      if (code !== 0 || !fs.existsSync(base + '.json')) {
        const memory = /out of memory|failed to allocate|bad_alloc/i.test(tail);
        // Windows : 0xC0000135, une bibliothèque du moteur manque (runtime Visual C++ retiré ou bloqué).
        const missingLibrary = process.platform === 'win32' && (code === 0xC0000135 || code === -0x3FFFFECB);
        return reject(Object.assign(new Error(memory
          ? 'La mémoire disponible ne suffit pas pour ce modèle. Votre son est conservé.'
          : missingLibrary
            ? 'Un composant Windows du moteur de transcription manque. Réinstallez Expect Transcription ; le fichier audio est conservé.'
            : 'La transcription n’a pas abouti. Le fichier audio est conservé ; vous pouvez réessayer.'), { memoire: memory }));
      }
      // Une sortie tronquée ou mal formée ne doit pas lever une exception hors
      // de la promesse et fermer toute l'application (callback d'événement).
      try {
        const raw = JSON.parse(fs.readFileSync(base + '.json', 'utf8'));
        const result = parseWhisper(raw);
        const total = /whisper_print_timings:\s*total time\s*=\s*([\d.]+) ms/.exec(tail);
        const load = /whisper_print_timings:\s*load time\s*=\s*([\d.]+) ms/.exec(tail);
        if (total && load) result.calcul_s = (Number(total[1]) - Number(load[1])) / 1000;
        fs.rmSync(base + '.json', { force: true });
        resolve(result);
      } catch {
        reject(new Error('Le résultat du moteur est invalide ou incomplet. Le fichier audio est conservé ; vous pouvez réessayer.'));
      }
    });
  });
}

function detect(audio,vad,state,duration){
  const cwd=fs.realpathSync(path.dirname(audio)),rel=file=>path.relative(cwd,path.join(fs.realpathSync(path.dirname(file)),path.basename(file))),p=speech.POLICY;
  return new Promise((resolve,reject)=>{
    const child=spawn(vadBinary(),['-f',rel(audio),'-vm',rel(vad),'-np','-vt',String(p.threshold),'-vspd',String(p.min_speech_ms),
      // Cible native souple : ses intervalles parfois plus longs restent
      // intacts. Aucun mot n'est coupé pour imposer 30 secondes côté JS.
      '-vsd',String(p.min_silence_ms),'-vmsd',String(p.max_span_s),'-vp',String(p.pad_ms)],{cwd,env:environment(),stdio:['ignore','pipe','pipe'],windowsHide:true});
    state.child=child;let output='',oversized=false;
    child.stdout.setEncoding('utf8');child.stdout.on('data',text=>{output+=text;if(output.length>1e6){oversized=true;child.kill();}});
    child.stderr.on('data',()=>{});
    child.on('error',reject);
    child.on('close',code=>{
      state.child=null;
      if(state.cancelled)return reject(Object.assign(Error('Transcription arrêtée. Vous pourrez la relancer.'),{cancelled:true}));
      if(code!==0||oversized)return reject(Error('La détection de parole n’a pas abouti. Le son est conservé.'));
      try{resolve(speech.group(speech.parse(output,duration)));}catch(error){reject(error);}
    });
  });
}

async function windowed(args,state){
  const {audio,base,model,vad,onProgress}=args,info=speech.pcm(audio);
  const temporary=fs.mkdtempSync(path.join(path.dirname(base),'.speech-windows-'));
  try{
    onProgress(0);
    if(state.cancelled)throw Object.assign(Error('Transcription arrêtée. Vous pourrez la relancer.'),{cancelled:true});
    const windows=await detect(audio,vad,state,info.duration),segments=[];let coarse=0, calcul=0;
    for(const [index,window] of windows.entries()){
      if(state.cancelled)throw Object.assign(Error('Transcription arrêtée. Vous pourrez la relancer.'),{cancelled:true});
      const clip=path.join(temporary,`window-${index}.wav`);
      await speech.extract(audio,clip,window,()=>state.cancelled);
      if(state.cancelled)throw Object.assign(Error('Transcription arrêtée. Vous pourrez la relancer.'),{cancelled:true});
      const raw=await decode({audio:clip,base:path.join(temporary,`result-${index}`),model,onProgress:value=>onProgress((index+value/100)/windows.length*100)});
      calcul += raw.calcul_s ?? NaN;
      const projected=speech.relocate(raw,window);segments.push(...projected.segments);coarse+=Number(projected.coarse);
      fs.rmSync(clip,{force:true});
    }
    onProgress(100);
    return {segments,text:plainText(segments),calcul_s:Number.isFinite(calcul) ? calcul : null,timing_status:coarse?'mixed-window-segments':'word-segments',
      speech_windows:{count:windows.length,coarse,max_window_s:windows.reduce((max,w)=>Math.max(max,w.end-w.start),0),policy:{...speech.POLICY},original_silences_preserved:true}};
  }finally{fs.rmSync(temporary,{recursive:true,force:true});}
}

function run(args){
  if(job||windowJob)throw Error('Une transcription est déjà en cours.');
  const selected=require('../modeles.json').modeles.find(model=>model.fichier===path.basename(args.model));
  if(!args.vad||args.source!=='micro'||selected?.asr_strategy!=='micro-original-windows')return decode(args);
  const state={child:null,cancelled:false};windowJob=state;
  return windowed(args,state).finally(()=>{windowJob=null;});
}

function cancel() {
  if(windowJob){windowJob.cancelled=true;windowJob.child?.kill();if(job){job.cancelled=true;job.child.kill();}return true;}
  if (!job) return false;
  job.cancelled = true;
  job.child.kill();
  return true;
}

function active() { return Boolean(job||windowJob); }

async function signature() {
  const { sha256 } = require('./models');
  return { binary: await sha256(binary()), decoder: await sha256(__filename),
    parser: await sha256(path.join(__dirname, 'word-timing.js')),
    policy: await sha256(path.join(__dirname, 'attribution.json')), windows:await sha256(path.join(__dirname,'speech-windows.js')),
    vad_binary:await sha256(vadBinary()),catalog:await sha256(path.join(__dirname,'..','modeles.json')),language: 'fr' };
}

module.exports = { run, cancel, active, plainText, signature };
