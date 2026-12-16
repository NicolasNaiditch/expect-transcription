// Exécuter aussi sur le témoin 0.2.9 en donnant son dossier app dans EXPECT_ETUDIANT_APP.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const electron = require('./stubs/electron');
const load = Module._load;
Module._load = function (id, ...args) { return id === 'electron' ? electron : load.call(this, id, ...args); };
const app = process.env.EXPECT_ETUDIANT_APP || path.resolve(__dirname, '..');
const main = name => require(path.join(app, 'main', name));
const models = main('models'), library = main('library');
const fiche = title => library.create({title, source:'son', sounds:{micro:true}, image:false});
const segments = [
  {id:'a', debut:0, fin:8, texte:'Le cours commence.', locuteur:'v1'},
  {id:'b', debut:8, fin:10, texte:'Intervention brève.', locuteur:'v2'},
  {id:'c', debut:10, fin:11, texte:'Question isolée.'}
];
const voices = [{id:'v1', nom:'Voix 1', groupe:'voix'},{id:'v2', nom:'Voix 2', groupe:'voix'}];

test.after(() => fs.rmSync(electron.__base, {recursive:true, force:true}));

test('le catalogue propose Précis, Rapide, Léger, avec le modèle léger vérifié', () => {
  assert.deepEqual(models.catalog.modeles.map(m=>m.id), ['precis','rapide','leger']);
  const light = models.catalog.modeles[2];
  assert.equal(light.octets,59707625);
  assert.equal(light.sha256,'422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898');
});
for (const [platform, arm, go, expected] of [
  ['darwin',true,3.4,'leger'], ['darwin',true,3.6,'rapide'], ['darwin',true,7.999,'rapide'],
  ['darwin',true,8,'precis'], ['win32',false,3.4,'leger'], ['win32',false,3.6,'rapide'],
  ['win32',false,3.83,'rapide'], ['win32',false,16,'rapide'], ['win32',true,3.4,'leger'], ['win32',true,3.6,'rapide']
]) test(platform + ' ' + (arm?'ARM':'x64') + ' ' + go + ' Go propose ' + expected, () => {
  assert.equal(models.recommendation({memoire_octets:go*2**30, plateforme:platform, puce_apple:platform==='darwin' && arm}).id,expected);
});

test('la mesure est locale et durable, propre au modèle, au nombre de pistes et aux calculs complets', async () => {
  const {id} = fiche('Mesures');
  assert.deepEqual((await models.status()).modeles.find(m=>m.id==='rapide').vitesses,[]);
  for (const [seconds, calculation, tracks] of [[59,200,1],[60,60,1],[180,181,2],[60,NaN,1]]) {
    models.recordSpeed('rapide',seconds,{calcul_s:calculation,pistes:tracks});
  }
  await library.trash(id);
  const infos = await models.status(), speed = infos.modeles.find(m=>m.id==='rapide');
  assert.deepEqual(speed.vitesses,[{pistes:1, minutes:60, lent:false, n:1},{pistes:2, minutes:60, lent:true, n:1}]);
  assert.equal(speed.plus_leger,'leger');
  assert.deepEqual(infos.modeles.find(m=>m.id==='precis').vitesses,[]);
  assert.equal(library.preferences().vitesses.rapide.length,2);
});
test('le choix personnel installé garde la priorité au prochain lancement', async () => {
  const {dossier}=await models.status();
  for (const model of models.catalog.modeles) {
    // Fichiers creux. Le vrai contrôle du contenu est testé dans l’essai Electron.
    const dest=path.join(dossier,model.fichier);
    fs.closeSync(fs.openSync(dest,'w'));fs.truncateSync(dest,model.octets);fs.writeFileSync(dest+'.sha256',model.sha256);
  }
  models.choose('rapide');
  delete require.cache[require.resolve(path.join(app,'main','models'))];
  assert.equal(main('models').preferred().id,'rapide');
});

// Décision du 9 décembre, après l'essai de Nicolas sur un PC de 8 Go : Précis n'est plus proposé là où le processeur
// calcule seul, et le repli ne prend plus le premier modèle installé (Précis) mais le conseillé, puis les plus légers.
test('ordre de repli : le conseillé, puis les plus légers, jamais Précis sans puce Apple', () => {
  assert.deepEqual(models.fallbackOrder('rapide',false).map(m=>m.id),['rapide','leger']);
  assert.deepEqual(models.fallbackOrder('leger',false).map(m=>m.id),['leger','rapide']);
  assert.deepEqual(models.fallbackOrder('precis',true).map(m=>m.id),['precis','rapide','leger']);
  assert.deepEqual(models.fallbackOrder('rapide',true).map(m=>m.id),['rapide','leger','precis']);
});
test('sur un PC, Précis installé ne sert plus : Léger par défaut, choix et transcription refusés', async t => {
  const platform = Object.getOwnPropertyDescriptor(process,'platform');
  t.after(() => Object.defineProperty(process,'platform',platform));
  const {dossier}=await models.status();
  for (const model of models.catalog.modeles) for (const file of [model.fichier, model.fichier+'.sha256']) fs.rmSync(path.join(dossier,file),{force:true});
  for (const model of models.catalog.modeles.filter(m=>m.id!=='rapide')) {
    const dest=path.join(dossier,model.fichier);
    fs.closeSync(fs.openSync(dest,'w'));fs.truncateSync(dest,model.octets);fs.writeFileSync(dest+'.sha256',model.sha256);
  }
  library.updatePreferences({modele:'precis'});
  Object.defineProperty(process,'platform',{...platform,value:'win32'});
  assert.equal(models.preferred().id,'leger');
  assert.equal(models.usable('precis'),false);
  assert.throws(()=>models.choose('precis'),/pas proposé ici/);
  await assert.rejects(models.download('precis',()=>{}),/pas proposé ici/);
  const infos=await models.status();
  assert.equal(infos.defaut,'leger');
  assert.equal(infos.modeles.find(m=>m.id==='precis').propose,false);
  assert.equal(infos.modeles.find(m=>m.id==='rapide').propose,true);
  Object.defineProperty(process,'platform',platform);
  if (process.platform==='darwin' && process.arch==='arm64') assert.equal(models.preferred().id,'precis');
  library.updatePreferences({modele:null});
});

test('Non attribué réunit les brèves et les absences, reste masquable dans le TXT et la recherche, et garde les sources', () => {
  const {id}=fiche('Voix du cours');
  library.saveTranscript(id,{segments,locuteurs:voices,version:'vA'});
  let read=library.readable(id);
  assert.equal(read.non_attribues,2);assert.equal(read.locuteurs.length,1);
  assert.equal(read.segments.filter(s=>s.non_attribue).length,2);
  assert.equal((fs.readFileSync(library.file(id,'text'),'utf8').match(/Non attribué/g)||[]).length,1);
  library.showUnassigned(false);
  assert.deepEqual(library.readable(id).segments.map(s=>s.id),['a']);
  assert.equal(library.search('isolée').length,0);
  assert.equal(library.transcript(id).segments.length,3);
  library.showUnassigned(true);
  assert.equal(library.search('isolée').length,1);
  const edited=main('speaker-edits').edit(library.transcript(id),{type:'rename',names:{v2:'Étudiante'}});
  library.saveTranscript(id,edited);
  assert.equal(library.readable(id).non_attribues,1);
  assert.equal(library.readable(id).locuteurs.find(v=>v.id==='v2').nom,'Étudiante');
  const short=main('speaker-edits').project({segments:[segments[1]],locuteurs:[voices[1]]});
  assert.equal(main('speaker-edits').reading(short,true).non_attribues,0);
});
test('masquer « Non attribué » ne vide jamais le texte quand aucune voix n’a été repérée', () => {
  const {id}=fiche('Voix non repérées');
  library.saveTranscript(id,{segments:[{id:'x',debut:0,fin:30,texte:'Premier passage sans voix.'},{id:'y',debut:30,fin:60,texte:'Second passage sans voix.'}],locuteurs:[],version:'vN'});
  library.showUnassigned(false);
  try {
    const read=library.readable(id);
    assert.deepEqual(read.segments.map(s=>s.id),['x','y']);
    assert.equal(read.non_attribue_masquable,false);
    assert.match(fs.readFileSync(library.file(id,'text'),'utf8'),/Second passage sans voix/);
    assert.equal(library.search('Second passage').length,1);
  } finally { library.showUnassigned(true); }
});
test('la correction des paroles, son annulation et sa restauration survivent à la reprise des voix', () => {
  const {id}=fiche('Corrections');
  const raw={segments,locuteurs:voices,version:'initiale'};
  library.saveTranscript(id,raw);
  const edit = (command,revision,version='initiale')=>library.editText(id,{...command,version,revision});
  edit({type:'edit',id:'a',texte:'Le cours débute.'},0);
  assert.equal(library.readable(id).segments[0].texte,'Le cours débute.');
  assert.equal(library.transcript(id).segments[0].texte,segments[0].texte);
  assert.throws(()=>edit({type:'undo'},0),/changé/);
  edit({type:'undo'},1);assert.equal(library.readable(id).segments[0].texte,segments[0].texte);
  edit({type:'redo'},2);
  assert.throws(()=>library.saveTranscript(id,{...raw,segments:segments.slice(1),version:'sans-ancre'},true,'initiale'),/passage/);
  assert.equal(library.transcript(id).version,'initiale');
  library.saveTranscript(id,{...raw,version:'voix'},true,'initiale');
  assert.equal(library.readable(id).segments[0].texte,'Le cours débute.');
  library.saveTranscript(id,library.versions(id)[0],true);
  assert.equal(library.readable(id).segments[0].texte,'Le cours débute.');
});
test('la correction acquittée correspond au TXT, même après un premier échec d’écriture', () => {
  const {id}=fiche('Entretien fictif');
  library.saveTranscript(id,{segments,locuteurs:voices,version:'essai'});
  const command={type:'edit',id:'a',texte:'Réponse corrigée.',revision:0,version:'essai'};
  const obstacle=path.join(library.get(id).dossier,'transcription.txt.part');
  fs.mkdirSync(obstacle);
  assert.throws(()=>library.editText(id,command));
  assert.equal(library.readable(id).correction.revision,0);
  assert.match(fs.readFileSync(library.file(id,'text'),'utf8'),/Le cours commence/);
  fs.rmdirSync(obstacle);
  const saved=library.editText(id,command);
  assert.deepEqual(saved,library.readable(id));
  assert.equal(saved.segments[0].texte,command.texte);
  assert.deepEqual(library.search(command.texte).map(item=>item.id),[id]);
});
test('réouvrir un passage corrigé conserve ses espaces, retours à la ligne et horaires de mots connus', () => {
  const {id}=fiche('Espaces dans un entretien');
  const mots=[{texte:'Le',debut:1,fin:2},{texte:' cours',debut:2,fin:3},{texte:' commence.',debut:3,fin:4}];
  library.saveTranscript(id,{segments:[{...segments[0],mots}],locuteurs:[voices[0]],version:'essai'});
  const texte='Le    cours\ncommence.';
  library.editText(id,{type:'edit',id:'a',texte,revision:0,version:'essai'});
  const row=library.readable(id).segments[0];
  assert.equal(row.mots.map(m=>m.texte).join(''),texte);
  assert.deepEqual(row.mots.map(m=>[m.debut,m.fin]),mots.map(m=>[m.debut,m.fin]));
});
test('un dépôt vidéo conserve uniquement un son lisible, même sans encodeur Opus', async () => {
  const source=path.join(electron.__base,'Déposé.mp4');
  fs.writeFileSync(source,Buffer.concat([Buffer.from('\0\0\0\x18ftypisom','latin1'),Buffer.alloc(5000)]));
  const {id}=library.importFile(source);
  assert.ok(!fs.readdirSync(library.get(id).dossier).some(name=>name.endsWith('.mp4')));
  const recorder=main('recorder');
  recorder.start(id,null,library.file(id,'audio'));recorder.appendAudio(id,new Int16Array(32000).buffer);recorder.finish(id);
  const info=library.adoptCopy(id,false);
  assert.equal(info.fichier_source,'source.wav');
  assert.equal(fs.readFileSync(library.file(id,'source')).toString('ascii',8,12),'WAVE');
  await library.compact(id);
  assert.ok(fs.existsSync(source) && fs.existsSync(library.file(id,'source')));
});
test('après un arrêt inattendu une fiche en attente se relance seulement à la demande', () => {
  const {id}=fiche('En attente');
  library.update(id,{etat:'enregistre',travail:'en_attente'}); library.repair(()=>0);
  assert.equal(library.get(id).travail,'interrompu');
});
test('file unique, attente du modèle, priorité à la prise, arrêt puis reprise explicite', async () => {
  const {TranscriptionQueue}=main('transcription-queue');
  const events=[],runs=[];let ready=null,finish;
  const queue=new TranscriptionQueue({preferred:()=>ready,changed:(id,state)=>events.push([id,state]),
    cancel:()=>finish(),run:(id, model, options, guard)=>new Promise((resolve,reject)=>{
      runs.push(id);finish=()=>{try{guard();resolve(id);}catch(e){reject(e);}};
    })});
  const first=queue.add('cours');const second=queue.add('mémo');
  assert.deepEqual(runs,[]);assert.ok(events.some(e=>e[1]==='sans_modele'));
  ready='rapide';queue.pump();assert.deepEqual(runs,['cours']);
  await queue.pause(true);assert.deepEqual(runs,['cours']);
  queue.resume();assert.deepEqual(runs,['cours','cours']);
  queue.stop('cours');assert.equal(await first,null);
  assert.deepEqual(runs,['cours','cours','mémo']);finish();assert.equal(await second,'mémo');
  const again=queue.add('cours');finish();assert.equal(await again,'cours');
  assert.ok(events.some(([id,s])=>id==='cours'&&s==='arrete'));
});
test('une reprise des voix vérifie la source et le résultat, ne relance jamais Whisper et ne crée aucune mesure', async () => {
  const {analyse}=main('transcription-pipeline');
  const audio=path.join(electron.__base,'fictif.wav');fs.writeFileSync(audio,'son du test');
  let calls=0;
  const args={tracks:{audio}, folder:electron.__base, model:'rapide', asrIdentity:{model:'empreinte',engine:'ancien'},
    transcriber:{run:async()=>{calls++;return {calcul_s:2.5,segments:[segments[0]]};}},diarizer:main('diarizer'),progress:()=>{}};
  const first=await analyse(args);assert.deepEqual(first.mesure,{calcul_s:2.5,pistes:1});
  const again={...args,reuse:first.asr_sources,voicesOnly:true,asrIdentity:{model:'empreinte',engine:'nouveau'}};
  const rebuilt=await analyse(again);
  assert.equal(rebuilt.mesure,null);assert.equal(calls,1);
  await assert.rejects(analyse({...again,reuse:{}}),/origine/);
  first.asr_sources.voix.result.segments[0].texte='altéré';
  await assert.rejects(analyse(again),/origine/);assert.equal(calls,1);
});

test('les deux fins de saisie rangent le son et demandent automatiquement son texte par les IPC du produit', async t => {
  const handlers=new Map(), listeners=new Map(), published=[];
  const noop=()=>{};
  const contents={setWebRTCIPHandlingPolicy:noop,setWindowOpenHandler:noop,on:noop,send:(channel,body)=>published.push({channel,...body})};
  Object.assign(electron.app,{on:noop,requestSingleInstanceLock:()=>true,whenReady:()=>Promise.resolve(),setAppUserModelId:noop});
  Object.assign(electron,{
    BrowserWindow:class {constructor(){this.webContents=contents;} once(){} on(){} loadURL(){} isDestroyed(){return false;}},
    protocol:{registerSchemesAsPrivileged:noop,handle:noop},
    session:{defaultSession:{setPermissionRequestHandler:noop,setPermissionCheckHandler:noop,
      setDisplayMediaRequestHandler:noop,webRequest:{onBeforeRequest:noop}}},
    ipcMain:{handle:(name,fn)=>handlers.set(name,fn),on:(name,fn)=>listeners.set(name,fn)},
    powerSaveBlocker:{start:()=>1,stop:noop}
  });
  const principalModels=main('models');
  let preferredModel=null;
  if (principalModels.preferred) t.mock.method(principalModels,'preferred',()=>preferredModel);
  t.mock.method(main('indicator'),'update',noop);
  main('main');
  await new Promise(resolve=>setImmediate(resolve));
  const event={senderFrame:{url:'app://transcrire/index.html'}};
  const call=async(name,...args)=>{
    const result=await handlers.get(name)(event,...args);
    assert.ok(result.ok,result.erreur);return result.valeur;
  };
  const samples=new Int16Array(32000).buffer;
  await t.test('fin d’enregistrement au micro',async()=>{
    const info=await call('enregistrement:commencer',{titre:'Cours de recette',micro:true,sonOrdinateur:false,image:false});
    listeners.get('enregistrement:audio')(event,info.id,samples);
    await call('enregistrement:terminer',info.id);
    assert.equal(library.get(info.id).travail,'sans_modele');
    assert.ok(library.get(info.id).fichiers.audio>44);
    await call('transcription:arreter',info.id);
    assert.equal(library.get(info.id).travail,'arrete');
  });
  await t.test('fin du dépôt d’un WAV',async()=>{
    const file=path.join(electron.__base,'Source du dépôt.wav');
    const header=Buffer.alloc(64);header.write('RIFF',0);header.write('WAVE',8);fs.writeFileSync(file,header);
    const info=await call('fichier:importer',{chemin:file});
    await call('conversion:commencer',info.id);
    listeners.get('conversion:audio')(event,info.id,samples);
    await call('conversion:terminer',info.id,{copie:false});
    assert.ok(published.some(e=>e.id===info.id && e.travail==='sans_modele'));
    assert.equal(library.get(info.id).fichier_source,'source.wav');
  });
  // Audit du 11 décembre : un bloc refusé par le disque laissait finir la préparation (4 s gardées sur 6) et mettait
  // le son amputé en file. La fin de préparation refuse désormais, et l'alerte ne parle pas d'un enregistrement.
  await t.test('dépôt dont une écriture est refusée : ni son amputé, ni transcription',async st=>{
    const file=path.join(electron.__base,'Dépôt sur disque plein.wav');
    const header=Buffer.alloc(64);header.write('RIFF',0);header.write('WAVE',8);fs.writeFileSync(file,header);
    const info=await call('fichier:importer',{chemin:file});
    await call('conversion:commencer',info.id);
    const block=new Int16Array(32000).fill(100).buffer;
    listeners.get('conversion:audio')(event,info.id,block);
    const write=fs.writeSync;
    st.mock.method(fs,'writeSync',(...args)=>{ if(args[1]?.length===64000){const error=new Error('disque plein');error.code='ENOSPC';throw error;} return write.apply(fs,args); });
    const before=published.length;
    listeners.get('conversion:audio')(event,info.id,block);
    st.mock.restoreAll();
    listeners.get('conversion:audio')(event,info.id,block);
    const alerts=published.slice(before).filter(e=>e.channel==='alerte').map(e=>Object.keys(e).filter(k=>k!=='channel').map(k=>e[k]).join(''));
    assert.equal(alerts.length,1);
    assert.match(alerts[0],/disque est plein.*déposez de nouveau le fichier/);
    assert.doesNotMatch(alerts[0],/enregistrement est arrêté/);
    assert.ok(!published.slice(before).some(e=>e.channel==='commande'));
    const answer=await handlers.get('conversion:terminer')(event,info.id,{copie:false,duree_source_s:6});
    assert.equal(answer.ok,false);
    assert.match(answer.erreur,/Le disque a refusé une partie du son : déposez de nouveau le fichier/);
    const item=library.get(info.id);
    assert.equal(item.etat,'interrompu');
    assert.equal(item.note,'Le disque a refusé une partie du son : déposez de nouveau le fichier.');
    assert.ok(!(item.fichiers.audio>44),'le son partiel est retiré');
    assert.equal(item.fichier_source,'source.wav','la copie du fichier déposé reste');
    await new Promise(resolve=>setImmediate(resolve));
    assert.ok(!published.some(e=>e.id===info.id && e.travail),'rien ne part en transcription');
    // L'interface abandonne ensuite la préparation : la fiche marquée n'est pas mise à la corbeille.
    await call('conversion:abandonner',info.id);
    assert.equal(library.get(info.id).etat,'interrompu');
  });
  await t.test('dépôt pendant une transcription : attente annoncée, « Arrêter » sans fichier resté ouvert',async st=>{
    let release;
    st.mock.method(library,'prepareTracks',()=>new Promise(resolve=>{release=resolve;}));
    preferredModel={id:'rapide'};
    const busy=await call('enregistrement:commencer',{titre:'Cours long',micro:true,sonOrdinateur:false,image:false});
    listeners.get('enregistrement:audio')(event,busy.id,samples);
    await call('enregistrement:terminer',busy.id);
    await new Promise(resolve=>setImmediate(resolve));
    // Le dépôt WAV précédent attendait un modèle : il passe le premier, le cours attend derrière lui.
    const running=published.filter(e=>e.travail==='en_cours').at(-1)?.id;
    assert.ok(running,'une transcription tourne');
    const file=path.join(electron.__base,'Dépôt pendant le cours.wav');
    const header=Buffer.alloc(64);header.write('RIFF',0);header.write('WAVE',8);fs.writeFileSync(file,header);
    const info=await call('fichier:importer',{chemin:file});
    const waiting=handlers.get('conversion:commencer')(event,info.id);
    await new Promise(resolve=>setImmediate(resolve));
    assert.ok(published.some(e=>e.channel==='conversion:attente' && e.id===info.id),'l’attente est annoncée');
    await handlers.get('conversion:abandonner')(event,info.id);
    await call('transcription:arreter',busy.id);
    await call('transcription:arreter',running);
    preferredModel=null;
    release({});
    const answer=await waiting;
    assert.equal(answer.ok,false,'la préparation abandonnée ne démarre pas après la transcription');
    const after=await call('enregistrement:commencer',{titre:'Après le dépôt',micro:true,sonOrdinateur:false,image:false});
    await call('enregistrement:annuler',after.id);
  });
});

// Audit du 11 décembre : la notice Mac compilait et plaçait whisper-cli seul ; sans whisper-vad-speech-segments,
// l'empreinte de toute transcription est refusée. Compilation, notices et préparation portent désormais les deux,
// et la préparation s'arrête en erreur s'il manque un binaire requis. Rien n'est compilé ni téléchargé ici.
test('le moteur Mac se prépare avec le détecteur de parole, et un binaire requis absent arrête la préparation', async t => {
  const read = file => fs.readFileSync(path.join(app, file), 'utf8');
  const { REQUIS } = await import(require('node:url').pathToFileURL(path.join(app, 'scripts', 'binaires-requis.mjs')).href);
  // Les noms requis sont ceux que cherchent le décodeur, le détecteur de parole et le repérage des voix.
  for (const name of REQUIS.mac.filter(name => !name.endsWith('.dylib'))) {
    assert.ok(read('main/transcriber.js').includes(`'${name}'`) || read('main/diarizer.js').includes(`'${name}'`), name);
  }
  const script = read('scripts/compiler-whisper-mac.sh');
  assert.match(script, /--target whisper-cli whisper-vad-speech-segments/);
  assert.match(script, /for tool in whisper-cli whisper-vad-speech-segments/);
  // La notice de construction Mac : docs/construire-mac.md dans le dépôt (README dans les anciennes copies).
  const notices = ['docs/construire-mac.md', 'README.md', '../depot-public/README.md', '../README.md']
    .filter(notice => fs.existsSync(path.join(app, notice)) && /preparer-moteur\.mjs --mac/.test(read(notice)));
  assert.ok(notices.length, 'aucune notice de construction Mac');
  for (const notice of notices) {
    const commands = read(notice).replace(/\\\n\s*/g, ' ').split('\n').filter(line => /preparer-moteur\.mjs --mac/.test(line));
    assert.ok(commands.length, notice);
    for (const line of commands) assert.match(line, /--vad-mac /, notice);
  }
  if (process.platform !== 'darwin') return t.skip('otool est propre à macOS');
  // La préparation, rejouée dans une copie : binaires fictifs (copies de /usr/bin/true), jamais vendor/ du dépôt.
  const { spawnSync } = require('node:child_process');
  const root = fs.mkdtempSync(path.join(electron.__base, 'preparer-'));
  fs.mkdirSync(path.join(root, 'scripts'));
  for (const name of ['preparer-moteur.mjs', 'binaires-requis.mjs']) fs.copyFileSync(path.join(app, 'scripts', name), path.join(root, 'scripts', name));
  const built = path.join(root, 'compile');
  fs.mkdirSync(built);
  for (const name of ['whisper-cli', 'whisper-vad-speech-segments']) fs.copyFileSync('/usr/bin/true', path.join(built, name));
  const run = (...flags) => spawnSync(process.execPath, [path.join(root, 'scripts', 'preparer-moteur.mjs'), ...flags], { encoding: 'utf8' });
  const sansVad = run('--mac', built);
  assert.equal(sansVad.status, 1, sansVad.stderr);
  assert.match(sansVad.stderr, /incomplet.*whisper-vad-speech-segments/);
  const avecVad = run('--mac', built, '--vad-mac', built);
  assert.equal(avecVad.status, 1, 'le repérage des voix manque encore');
  assert.doesNotMatch(avecVad.stderr, /whisper-vad-speech-segments/);
  assert.match(avecVad.stderr, /sherpa-onnx-offline-speaker-diarization, libonnxruntime\.dylib/);
  for (const name of ['sherpa-onnx-offline-speaker-diarization', 'libonnxruntime.dylib']) fs.copyFileSync('/usr/bin/true', path.join(root, 'vendor', 'mac', 'bin', name));
  const complet = run('--mac', built, '--vad-mac', built);
  assert.equal(complet.status, 0, complet.stderr);
  assert.ok(fs.existsSync(path.join(root, 'vendor', 'mac', 'bin', 'whisper-vad-speech-segments')));
});

// Audit du 11 décembre : insérer un mot donnait la plage du passage entier (10–13 s) à tous ses mots, et un clic sur
// le dernier renvoyait au début du passage. Les mots inchangés gardent leur horaire ; un mot nouveau n'a pas de durée.
test('après une correction, les mots inchangés gardent leur horaire et un mot inséré n’est pas donné pour aligné', () => {
  const textEdits = main('text-edits');
  const row = { id: 's1', provenance: 'voix', debut: 10, fin: 13, texte: 'un deux trois',
    mots: [{ texte: 'un', debut: 10, fin: 11 }, { texte: ' deux', debut: 11, fin: 12 }, { texte: ' trois', debut: 12, fin: 13 }] };
  const corrige = texte => {
    const state = textEdits.change([row], null, { type: 'edit', id: 's1', texte, revision: 0 });
    return textEdits.apply({ segments: [row] }, state).segments[0].mots.map(m => [m.texte.trim(), m.debut, m.fin]);
  };
  assert.deepEqual(corrige('un deux et trois'), [['un', 10, 11], ['deux', 11, 12], ['et', 12, 12], ['trois', 12, 13]]);
  // Un mot remplacé par un seul autre garde l'horaire du mot qu'il remplace.
  assert.deepEqual(corrige('un deux troa'), [['un', 10, 11], ['deux', 11, 12], ['troa', 12, 13]]);
  // Insertion en tête : les mots nouveaux partent du début du passage ; mot retiré : les autres ne bougent pas.
  assert.deepEqual(corrige('alors donc un deux trois'), [['alors', 10, 10], ['donc', 10, 10], ['un', 10, 11], ['deux', 11, 12], ['trois', 12, 13]]);
  assert.deepEqual(corrige('un trois'), [['un', 10, 11], ['trois', 12, 13]]);
  // Le lecteur ne marque comme aligné qu'un mot dont la fin dépasse le début (timedEnd, ADR 0073).
  const aligned = corrige('un deux et trois').filter(([, debut, fin]) => fin > debut).map(([mot]) => mot);
  assert.deepEqual(aligned, ['un', 'deux', 'trois']);
});
