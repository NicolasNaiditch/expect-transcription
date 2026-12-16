// Essai dans le vrai Electron, sur des données fictives isolées (TRANSCRIRE_DONNEES), sans ouvrir le studio
// et sans réseau : reprise de la bibliothèque et des modèles de la version 0.1 (Transcrire), lecture par
// media://, transcription whisper.cpp, texte anonymisé, dépôt d'un M4A (conversion WebCodecs), d'un MP3
// (lu tel quel par le moteur) et, avec --long, d'une séance de deux heures (temps et mémoire).
//   node tests/recette/essai-electron.mjs --donnees <dossier neuf> --audio <WAV fictif 16 kHz> --modeles <dossier des ggml vérifiés> --out <dossier> [--long <WAV long>] [--locuteurs <WAV fictif à plusieurs voix>] [--kit-imports <kit de fiabilisation>]
// Mac seulement (afconvert, ffmpeg, ffprobe) ; playwright-core comme pour la recette navigateur.
// Angle mort : ni capture d'écran ou de son (autorisations et vrai bureau), ni paquet signé, ni Windows.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const app = path.resolve(import.meta.dirname, '..', '..');
const args = process.argv.slice(2), get = name => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : null; };
const data = path.resolve(get('donnees')), out = path.resolve(get('out')), audio = path.resolve(get('audio')), models = path.resolve(get('modeles'));
const long = get('long') ? path.resolve(get('long')) : null;
if (fs.existsSync(data) && fs.readdirSync(data).length) throw new Error('Dossier de données non vide : en choisir un neuf.');
fs.mkdirSync(out, { recursive: true });
const catalog = JSON.parse(fs.readFileSync(path.join(app, 'modeles.json'), 'utf8'));
const small = catalog.modeles.find(model => model.id === 'rapide');

// Version 0.1 : un enregistrement dans Documents/Transcrire, les modèles dans …/Transcrire/modeles.
const id = '2026-11-02 15h00 — Essai fictif';
const oldFolder = path.join(data, 'Documents', 'Transcrire', id);
fs.mkdirSync(oldFolder, { recursive: true });
execFileSync('ffmpeg', ['-v', 'error', '-nostdin', '-t', '60', '-i', audio, '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', path.join(oldFolder, 'audio-16k.wav')]);
execFileSync('ffmpeg', ['-v', 'error', '-nostdin', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=15', '-i', path.join(oldFolder, 'audio-16k.wav'), '-t', '60',
  '-c:v', 'libvpx', '-b:v', '600k', '-c:a', 'libopus', path.join(oldFolder, 'enregistrement.webm')]);
fs.writeFileSync(path.join(oldFolder, 'infos.json'), JSON.stringify({ id, titre: 'Essai fictif', cree: new Date().toISOString(), etat: 'enregistre', source: 'ecran', sons: { ordinateur: true, micro: true }, duree_s: 60 }, null, 2));
const oldModels = path.join(data, 'Transcrire', 'modeles');
fs.mkdirSync(oldModels, { recursive: true });
// Les modèles du repérage des locuteurs, s'ils sont dans le dossier d'essai : l'app les reprend comme les autres.
const speakerModels = catalog.locuteurs.filter(item => fs.existsSync(path.join(models, item.fichier)));
for (const item of [small, catalog.detection_parole, ...speakerModels]) {
  fs.copyFileSync(path.join(models, item.fichier), path.join(oldModels, item.fichier));
  fs.writeFileSync(path.join(oldModels, item.fichier + '.sha256'), item.sha256 + '\n');
}

// Fichiers à déposer : un M4A (AAC, comme un mémo vocal), un MP3, et la séance longue.
const media = path.join(data, 'à déposer');
fs.mkdirSync(media);
const m4a = path.join(media, 'Mémo vocal fictif.m4a'), mp3 = path.join(media, 'Interview fictive.mp3');
// L'encodeur AAC d'Apple (celui des mémos vocaux) veut un son à 44,1 kHz : on y passe d'abord.
const toAac = (input, output, rate) => {
  const wav = output + '.wav';
  execFileSync('ffmpeg', ['-v', 'error', '-nostdin', '-y', '-i', input, '-ar', '44100', '-ac', '2', wav]);
  execFileSync('afconvert', ['-f', 'm4af', '-d', 'aac', '-b', String(rate), wav, output]);
  fs.rmSync(wav);
};
toAac(audio, m4a, 96000);
execFileSync('ffmpeg', ['-v', 'error', '-nostdin', '-i', audio, '-c:a', 'libmp3lame', '-b:a', '64k', mp3]);
const seconds = file => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString());
let longM4a = null;
if (long) {
  const list = path.join(media, 'liste.txt'), wav = path.join(media, 'seance-2h.wav');
  const repeat = Math.ceil(7200 / seconds(long));
  fs.writeFileSync(list, Array.from({ length: repeat }, () => `file '${long.replace(/'/g, "'\\''")}'`).join('\n'));
  execFileSync('ffmpeg', ['-v', 'error', '-nostdin', '-f', 'concat', '-safe', '0', '-i', list, '-t', '7200', wav]);
  longM4a = path.join(media, 'Séance de deux heures.m4a');
  toAac(wav, longM4a, 96000);
  fs.rmSync(wav);
}

const { _electron } = await import(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const electron = await _electron.launch({
  executablePath: path.join(app, 'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'), args: [app], cwd: app,
  env: { ...process.env, TRANSCRIRE_DONNEES: data, TRANSCRIRE_PAGE: 'modeles' }
});
const page = await electron.firstWindow();
const checks = [], errors = [], measures = {};
const check = (ok, label, detail = '') => { checks.push({ ok: Boolean(ok), label, detail }); console.log(ok ? 'ok  ' : 'ÉCHEC', label, detail); };
page.on('pageerror', error => errors.push(error.message));
page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
await page.setViewportSize({ width: 1180, height: 820 });
await page.evaluate(() => { localStorage.setItem('conditions', '1'); localStorage.setItem('presentation', '1'); });
if (await page.locator('#conditions[open]').count()) await page.click('#conditions-yes');
// La présentation a été vue par la recette : on la passe, comme une personne qui la connaît.
await page.waitForTimeout(500);
if (await page.locator('#presentation[open]').count()) await page.click('#presentation-skip');

const library = path.join(data, 'Documents', 'Expect Transcription'), folder = path.join(library, id), modelDir = path.join(data, 'Application Support', 'modeles');
check(fs.existsSync(path.join(folder, 'infos.json')) && !fs.existsSync(path.join(data, 'Documents', 'Transcrire')), 'bibliothèque de la version 0.1 reprise sous Documents/Expect Transcription');
await page.waitForSelector('[data-model="rapide"]');
check(fs.existsSync(path.join(modelDir, small.fichier + '.sha256')) && await page.locator('[data-model="rapide"] [name="default-model"]').count() === 1, 'modèle déjà reçu repris, sans téléchargement');
const computer = await page.evaluate(() => ({ facts: document.querySelector('.computer-facts')?.textContent || '', advice: document.querySelector('.advice')?.textContent || '' }));
check((await page.locator('.model-speed').allTextContents()).every(t=>t.includes('Pas encore mesuré')), 'aucun temps annoncé avant la première transcription');
check(/Go/.test(computer.facts) && /cœurs/.test(computer.facts) && /utilisée pour la transcription/.test(computer.facts) && /Précis/.test(computer.advice), 'mémoire, processeur, puce graphique lus et conseil donné', computer.facts.replace(/\s+/g, ' ').trim());
await page.screenshot({ path: path.join(out, 'electron-01-modeles.png') });

await page.evaluate(() => { location.hash = '#/enregistrements'; });
await page.waitForSelector('.record');
await page.click('.record-row');
await page.waitForSelector('#video');
await page.waitForFunction(() => document.querySelector('#video').readyState >= 1, null, { timeout: 15000 });
check(await page.evaluate(() => document.querySelector('#video').duration) > 55, 'vidéo de la version 0.1 lue par media://');
let started = Date.now();
await page.click('#transcribe');
await page.waitForSelector('#segments li', { timeout: 180000 });
const real = await page.evaluate(() => ({ passages: document.querySelectorAll('#segments .passage').length, mots: (document.querySelector('#segments')?.innerText.match(/[\p{L}\p{N}]+/gu) || []).length }));
// Une seule voix fictive : depuis la 0.3.4 ses mots de bord ne forment plus de passages « Non attribué » ; on compte le texte.
check(real.passages >= 1 && real.mots >= 30, 'transcription whisper.cpp réelle', `${((Date.now() - started) / 1000).toFixed(1)} s pour 60 s de son · ${real.passages} passages, ${real.mots} mots`);
await page.click('[data-vue="anonyme"]');
const anon = await page.evaluate(() => ({ note: document.querySelector('.anon-note')?.textContent || '', ok: Boolean(document.querySelector('#segments.anonymous')) }));
check(anon.ok && /masqué/.test(anon.note), 'version anonymisée calculée sur une vraie transcription', anon.note.split('.')[0]);
await page.screenshot({ path: path.join(out, 'electron-02-anonymise.png') });

// Dépôt d'un fichier par le même chemin que la fenêtre : un M4A converti, puis un MP3 lu tel quel.
async function deposit(file) {
  await page.evaluate(() => { location.hash = '#/fichier'; });
  await page.waitForSelector('#file-input', { state: 'attached' });
  const start = Date.now();
  await page.setInputFiles('#file-input', file);
  await page.waitForURL(/termine$/, { timeout: 30 * 60000 });
  await page.waitForSelector('#video');
  const elapsed = (Date.now() - start) / 1000;
  const recordId = decodeURIComponent(page.url().split('/enregistrement/')[1].replace(/\/termine$/, ''));
  return { elapsed, dir: path.join(library, recordId) };
}
const expected = seconds(audio);
const nativeReading = await page.evaluate(() => window.transcrire.modeles());
const sample = nativeReading.modeles.find(m => m.id === 'rapide').vitesses[0];
measures.mesure_reelle_60s = sample;
check(sample?.n === 1 && sample.minutes > 0 && sample.pistes === 1, 'première mesure après 60 secondes de son et un vrai passage Whisper', JSON.stringify(sample));

const first = await deposit(m4a);
const wavBytes = fs.existsSync(path.join(first.dir, 'audio-16k.wav')) ? fs.statSync(path.join(first.dir, 'audio-16k.wav')).size - 44 : 0;
check(fs.existsSync(path.join(first.dir, 'source.m4a')) && Math.abs(wavBytes / 32000 - expected) < 0.5, 'M4A copié puis converti en WAV 16 kHz de la bonne durée', `${(wavBytes / 32000).toFixed(2)} s pour ${expected.toFixed(2)} s, en ${first.elapsed.toFixed(1)} s`);

await page.waitForSelector('#segments li', { timeout: 180000 });
check(await page.locator('#segments .passage').count() > 3, 'le M4A déposé est transcrit');
await page.screenshot({ path: path.join(out, 'electron-03-m4a-transcrit.png') });
const second = await deposit(mp3);
const mp3Bytes = fs.existsSync(path.join(second.dir, 'audio-16k.wav')) ? fs.statSync(path.join(second.dir, 'audio-16k.wav')).size - 44 : 0;
check(fs.existsSync(path.join(second.dir, 'source.mp3')) && Math.abs(mp3Bytes / 32000 - expected) < 0.6, 'MP3 copié puis préparé par l’app (le moteur ne lit que son WAV)', `${(mp3Bytes / 32000).toFixed(2)} s en ${second.elapsed.toFixed(1)} s`);

await page.waitForSelector('#segments li', { timeout: 180000 });
check(await page.locator('#segments .passage').count() > 3, 'le MP3 déposé est transcrit');

// Un WAV déposé : rangé en Ogg Opus (copie d'origine retirée), relu par le lecteur de l'app, puis transcrit.
const third = await deposit(audio);
const kept = fs.readdirSync(third.dir), opusBytes = kept.includes('source.opus') ? fs.statSync(path.join(third.dir, 'source.opus')).size : 0;
const played = await page.evaluate(async () => { const video = document.querySelector('#video'); if (!video.duration) await new Promise(resolve => { video.addEventListener('loadedmetadata', resolve, { once: true }); setTimeout(resolve, 5000); }); return video.duration || 0; });
check(opusBytes > 0 && !kept.includes('source.wav') && opusBytes < fs.statSync(audio).size / 8 && Math.abs(played - expected) < 0.5, 'WAV déposé rangé en Ogg Opus, relu par le lecteur de l’app', `${(opusBytes / 1024).toFixed(0)} ko au lieu de ${(fs.statSync(audio).size / 1024).toFixed(0)} ko, ${played.toFixed(2)} s lues pour ${expected.toFixed(2)} s`);

await page.waitForSelector('#segments li', { timeout: 180000 });
check(await page.locator('#segments .passage').count() > 3 && !fs.existsSync(path.join(third.dir, 'audio-16k.wav')), 'le WAV déposé est transcrit, son de travail retiré');

const voices = get('locuteurs');
if (voices && speakerModels.length === catalog.locuteurs.length) {
  // Conversation fictive à plusieurs voix de synthèse : le repérage des locuteurs, en vrai, après la transcription.
  const many = path.join(media, 'Réunion fictive à plusieurs voix.wav');
  fs.copyFileSync(path.resolve(voices), many);
  const fourth = await deposit(many);

  await page.waitForSelector('#segments li', { timeout: 300000 });
  const saved = JSON.parse(fs.readFileSync(path.join(fourth.dir, 'transcription.json'), 'utf8'));
  const shown = await page.locator('#segments .speaker').allTextContents();
  measures.locuteurs = { voix: saved.locuteurs.length, passages: saved.segments.length, affichees: [...new Set(shown)] };
  check(saved.locuteurs.length >= 2 && saved.segments.some(segment => !segment.locuteur) && shown.includes('Non attribué') && shown.length >= 2, 'voix repérées par sherpa-onnx et passages incertains affichés sous Non attribué', `${saved.locuteurs.length} voix pour ${saved.segments.length} passages`);
  check(!fs.existsSync(path.join(fourth.dir, 'audio-16k.wav')) && fs.existsSync(path.join(fourth.dir, 'source.opus')), 'son de travail retiré après le texte, fichier déposé gardé compressé');
  await page.screenshot({ path: path.join(out, 'electron-04-locuteurs.png') });
  // Un homonyme ne réunit plus les voix ; l’annulation reste possible après réouverture.
  await page.locator('.record-voices > summary').click();
  await page.click('#name-speakers');
  for (const input of await page.locator('.speaker-editor input[name]').all()) await input.fill('Personne fictive');
  await page.click('.speaker-editor [data-names] [type=submit]');
  await page.waitForFunction(()=>document.querySelector('.speaker-editor [role=status]')?.textContent.includes('conservée'));
  const named=JSON.parse(fs.readFileSync(path.join(fourth.dir,'transcription.json'),'utf8'));
  check(named.locuteurs.length===saved.locuteurs.length && named.locuteurs.every(v=>v.nom==='Personne fictive'),'homonymes conservés dans le vrai IPC');
  await page.click('.speaker-editor [data-close]');await page.reload();await page.locator('.record-voices > summary').click();await page.locator('#name-speakers').click();
  await page.click('.speaker-editor [data-undo]');
  await page.waitForFunction(()=>document.querySelector('.speaker-editor [role=status]')?.textContent.includes('annulée'));
  const undone=JSON.parse(fs.readFileSync(path.join(fourth.dir,'transcription.json'),'utf8'));
  check(undone.locuteurs.some(v=>v.nom!=='Personne fictive'),'annulation après réouverture dans Electron');
  await page.click('.speaker-editor [data-close]');

}

// Capture terminée par le même pont que le studio. Seules des données PCM du kit entrent dans la bibliothèque.
const pcm=execFileSync('ffmpeg',['-v','error','-i',audio,'-t','18','-ar','16000','-ac','1','-f','s16le','pipe:1']);
const captureId=await page.evaluate(async content=>{
  const api=window.transcrire, item=await api.commencer({titre:'Cours fictif enregistré',sonOrdinateur:false,micro:true});
  const bytes=Uint8Array.from(atob(content), c=>c.charCodeAt(0));
  for (let from=0;from<bytes.length;from+=32000) api.envoyerAudio(item.id,bytes.slice(from,from+32000).buffer);
  await api.terminer(item.id);await api.arreterTranscription(item.id);
  location.hash='#/enregistrement/'+encodeURIComponent(item.id);
  return item.id;
},pcm.toString('base64'));
await page.waitForSelector('#transcribe');
const pausedCapture=await page.evaluate(id=>window.transcrire.detail(id),captureId);
check(pausedCapture.travail==='arrete' && pausedCapture.fichiers.audio>44,'fin de prise fictive par IPC : départ automatique, arrêt et son conservé');
await page.click('#transcribe');await page.waitForSelector('#segments li',{timeout:180000});
check((await page.evaluate(id=>window.transcrire.detail(id),captureId)).travail==='termine','une prise arrêtée se relance en un clic et produit son texte');

const videoImport=await deposit(path.join(folder,'enregistrement.webm'));
await page.waitForSelector('#segments li',{timeout:180000});
const savedFile=JSON.parse(fs.readFileSync(path.join(videoImport.dir,'infos.json')));
const savedStreams=JSON.parse(execFileSync('ffprobe',['-v','error','-show_entries','stream=codec_type','-of','json',path.join(videoImport.dir,savedFile.fichier_source)]));
check(savedStreams.streams.length===1 && savedStreams.streams[0].codec_type==='audio' && !fs.readdirSync(videoImport.dir).some(f=>f.endsWith('.webm')),'vidéo déposée : une seule piste audio dans le fichier conservé, original toujours lisible');

if (get('kit-imports')) {
  const kit = path.resolve(get('kit-imports'));
  const manifest = JSON.parse(fs.readFileSync(path.join(kit, 'manifest.json')));
  if (manifest.synthetic_only !== true) throw Error('Le kit doit contenir exclusivement des sons fictifs.');
  const savedText = dir => JSON.parse(fs.readFileSync(path.join(dir, 'transcription.json')));
  const savedInfo = dir => JSON.parse(fs.readFileSync(path.join(dir, 'infos.json')));
  check([[first.dir, expected], [second.dir, expected], [third.dir, expected], [videoImport.dir, 60]].every(
    ([dir, seconds]) => Math.abs(savedInfo(dir).duree_source_s - seconds) < 0.6
  ), 'durée du son conservée pour les dépôts M4A, MP3, WAV et vidéo');
  for (const [label, dir] of [['mémo court', first.dir], ['prise micro', path.join(library, captureId)]]) {
    const saved = savedText(dir);
    check(saved.modele === 'rapide' && !Object.hasOwn(saved.asr_sources.voix.fingerprint, 'max_context'),
      label + ' avec Rapide : contexte habituel');
  }
  measures.imports_longs = [];
  for (const minutes of [10, 60]) {
    const name = `charge-${minutes}min.wav`, source = path.join(kit, name);
    const hash = createHash('sha256');
    for await (const chunk of fs.createReadStream(source)) hash.update(chunk);
    const sha256 = hash.digest('hex');
    if (sha256 !== manifest.files[name].sha256) throw Error('Le fichier diffère du kit : ' + name);
    const started = Date.now();
    const {dir} = await deposit(source);
    await page.waitForSelector('#segments li', {timeout: 15 * 60000});
    const info = savedInfo(dir), saved = savedText(dir), raw = saved.asr_sources.voix;
    const context = raw.fingerprint.max_context;
    const words = raw.result.segments.reduce((count, row) => count + (row.mots?.length || 0), 0);
    measures.imports_longs.push({fichier: name, sha256, modele: saved.modele, contexte: context,
      duree_source_s: info.duree_source_s, duree_preparee_s: info.archive_audio.duration, depot_au_texte_s: (Date.now() - started) / 1000,
      calcul_whisper_s: raw.result.calcul_s, mots_horodates: words, son_prepare_sha256: raw.fingerprint.audio_sha256, texte_sha256: raw.result_sha256});
    check(info.duree_source_s === minutes * 60 && saved.modele === 'rapide' && context === 0 && raw.result.timing_status === 'word-segments' && words > 0,
      `dépôt de ${minutes} minutes : Rapide transcrit avec -mc 0`, `${words} mots horodatés`);
    if (minutes === 10) {
      const marker = 'Correction manuelle du premier passage fictif.';
      const kept = await page.evaluate(async ({id, marker}) => {
        const api = window.transcrire;
        const {transcription} = await api.detail(id);
        await api.corrigerTexte(id, {type: 'edit', id: transcription.segments[0].id, texte: marker,
          version: transcription.version, revision: transcription.correction.revision});
        let reused = 0;
        const off = api.surProgressionTranscription(p => { if (p.id === id && p.etape === 'texte_conserve') reused++; });
        try { await api.transcrire(id, 'rapide', {voix_seules: true, counts: {voix: 2}}); }
        finally { off(); }
        const current = (await api.detail(id)).transcription;
        return {reused, corrected: current.segments.some(row => row.corrige && row.texte === marker)};
      }, {id: path.basename(dir), marker});
      check(kept.reused === 1 && kept.corrected && savedText(dir).asr_sources.voix.result_sha256 === raw.result_sha256,
        'sur dix minutes, corriger les voix réutilise le texte et conserve le passage corrigé');
    }
  }
}

// Les mesures de la série précédente sont réelles. Deux situations imposées vérifient les replis.
await page.click('[data-route="modeles"]');
const base = catalog.modeles.find(m=>m.id==='leger');
await electron.evaluate(({dialog}, file)=>{ dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]}); },path.join(models,base.fichier));
await page.click('[data-import="leger"]');
await page.waitForSelector('[data-model="leger"] .chip');
const prefsFile=path.join(data,'Application Support','reglages.json');
const prefs=JSON.parse(fs.readFileSync(prefsFile));
measures.temoins_reels=prefs.vitesses;
fs.writeFileSync(prefsFile,JSON.stringify({...prefs,modele:'rapide',vitesses:{...prefs.vitesses,rapide:[{pistes:1,duree_s:60,calcul_s:75}]}}));
await page.reload();
await page.click('[data-fallback="leger"]');
check(await page.isChecked('[name=default-model][value="leger"]') && JSON.parse(fs.readFileSync(prefsFile)).modele==='leger','mesure lente simulée : repli proposé et Léger choisi en un clic');
await page.check('[name=default-model][value="rapide"]');
await page.waitForFunction(async()=> (await window.transcrire.modeles()).choix === 'rapide');
const failure=path.join(data,'memoire-fictive.sh');
fs.writeFileSync(failure,'#!/bin/sh\necho "out of memory" >&2\nexit 1\n',{mode:0o700});
await electron.evaluate((_,file)=>{process.env.TRANSCRIRE_WHISPER_CLI=file;},failure);
const retry=await deposit(mp3);
await page.waitForSelector('[data-retry-model="leger"]');
check(fs.existsSync(path.join(retry.dir,'source.mp3')),'mémoire insuffisante simulée : le fichier déposé est conservé');
await electron.evaluate(()=>{delete process.env.TRANSCRIRE_WHISPER_CLI;});
await page.click('[data-retry-model="leger"]');
await page.waitForSelector('#segments li',{timeout:180000});
check(JSON.parse(fs.readFileSync(path.join(retry.dir,'transcription.json'))).modele==='leger','Réessayer avec Léger produit le texte via le vrai moteur');
if (longM4a) {
  // Mémoire de toute l'app relevée pendant la conversion de la séance de deux heures.
  let peak = 0;
  const watch = setInterval(async () => {
    try { const total = await electron.evaluate(({ app }) => app.getAppMetrics().reduce((sum, item) => sum + item.memory.workingSetSize, 0)); peak = Math.max(peak, total); } catch {}
  }, 500);
  await page.evaluate(() => { localStorage.setItem('modele', 'rapide'); });
  const third = await deposit(longM4a);
  clearInterval(watch);
  const bytes = fs.statSync(path.join(third.dir, 'audio-16k.wav')).size - 44;
  measures.longue = { duree_s: bytes / 32000, conversion_s: third.elapsed, memoire_max_mo: Math.round(peak / 1024) };
  check(Math.abs(bytes / 32000 - 7200) < 2, 'séance de deux heures convertie en entier', `${(bytes / 32000 / 60).toFixed(1)} min en ${third.elapsed.toFixed(0)} s, mémoire max de l’app ${Math.round(peak / 1024)} Mo`);
  await page.click('#cancel-transcription').catch(() => {});
}

check(!errors.length, 'aucune erreur JavaScript', errors.join(' | '));
await electron.close();
const report = { portee: 'Electron 45.2.1 réel, données fictives isolées, sans réseau ; capture non exercée.', checks, measures, passed: checks.filter(item => item.ok).length, total: checks.length };
fs.writeFileSync(path.join(out, 'electron.json'), JSON.stringify(report, null, 2) + '\n');
console.log(`${report.passed}/${report.total}`);
process.exit(report.passed === report.total ? 0 : 1);
