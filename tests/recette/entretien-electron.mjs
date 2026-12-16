// Vrai processus Electron sur Mac. Seuls le signal du micro et le choix des fichiers sont fournis par l’essai.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { parseArgs } from 'node:util';
import assert from 'node:assert/strict';

const app = path.resolve(import.meta.dirname, '..', '..');
const { values } = parseArgs({options: Object.fromEntries(['donnees','out','scene','modeles'].map(key => [key,{type:'string'}]))});
const data = path.resolve(values.donnees), out = path.resolve(values.out);
const scene = path.resolve(values.scene), ref = JSON.parse(fs.readFileSync(path.join(scene,'reference.json')));
assert.equal(ref.name,'reserve-deux-voix');
assert.equal(new Set(ref.turns.map(turn => turn.speaker)).size,2);
for (const dir of [data,out]) {
  if (fs.existsSync(dir) && fs.readdirSync(dir).length) throw Error('Choisissez un dossier d’essai neuf : ' + dir);
  fs.mkdirSync(dir,{recursive:true});
}
fs.mkdirSync(path.join(data,'Documents'));
const models = path.join(data,'Application Support/modeles');
fs.mkdirSync(models,{recursive:true});
const sha = data => createHash('sha256').update(data).digest('hex');
const catalog = JSON.parse(fs.readFileSync(path.join(app,'modeles.json')));
for (const model of [catalog.modeles.find(m => m.id === 'rapide'),catalog.detection_parole,...catalog.locuteurs]) {
  const file = path.join(models,model.fichier);
  fs.copyFileSync(path.join(values.modeles,model.fichier),file);
  assert.equal(sha(fs.readFileSync(file)),model.sha256);
  fs.writeFileSync(file+'.sha256',model.sha256+'\n');
}
const audio = path.join(scene,'voix.wav');
const encode = args => execFileSync('ffmpeg',['-v','error','-nostdin','-i',audio,...args,'pipe:1'],{maxBuffer:8000000}).toString('base64');
const pcm = encode(['-ar','16000','-ac','1','-c:a','pcm_s16le','-f','s16le']);
const webm = encode(['-ac','1','-c:a','libopus','-f','webm']);
const report = {scene:ref.name, sha256:sha(fs.readFileSync(audio)), duree_s:ref.seconds, checks:[], fichiers:[]};
function check(label, result) {
  report.checks.push({label,ok:Boolean(result)});
  assert.ok(result,label);
}
const { _electron } = await import(process.env.PLAYWRIGHT_CORE);
const launch = () => _electron.launch({executablePath:path.join(app,'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'),
  args:[app], cwd:app, env:{...process.env,TRANSCRIRE_DONNEES:data,TRANSCRIRE_PAGE:'enregistrements'}});
let electron, page, id;
const detail = () => page.evaluate(id=>window.transcrire.detail(id),id);
const openRecord = () => page.evaluate(id=>{ location.hash='#/enregistrement/'+encodeURIComponent(id); },id);
const first = () => page.locator('#segments .passage').first();
const edit = async text => { await first().dblclick(); await first().locator('textarea').fill(text); };
const cache = info => sha(JSON.stringify(info.transcription.asr_sources));
const words = info => info.transcription.segments.map(s => [s.id,s.debut,s.fin,s.texte]);
try {
  electron = await launch();
  page = await electron.firstWindow();
  page.setDefaultTimeout(25000);
  await page.locator('#conditions-yes').click();
  await page.locator('#presentation-skip').click();
  id = await page.evaluate(async ({pcm,webm}) => {
    const api=window.transcrire;
    await api.choisirModele('rapide');
    const {id}=await api.commencer({titre:'Entretien fictif au micro',micro:true,sonOrdinateur:false});
    api.surEtatTranscription(e=>{ if(e.id===id) window.__travail=e.travail; });
    const bytes=base64=>Uint8Array.from(atob(base64),c=>c.charCodeAt(0)).buffer;
    api.envoyerAudio(id,bytes(pcm)); api.envoyerVideo(id,bytes(webm));
    await api.terminer(id);
    return id;
  },{pcm,webm});
  await page.waitForFunction(()=>['termine','erreur'].includes(window.__travail),null,{polling:200,timeout:150000});
  const initial = await detail();
  check('Départ automatique, micro seul, une piste archivée',initial.travail==='termine' && initial.archive_audio?.channels===1 && initial.sons.micro && !initial.sons.ordinateur);
  report.voix_automatiques = initial.transcription.locuteurs.length;
  report.tours = ref.turns.map(turn => {
    const durations = new Map();
    for (const row of initial.transcription.segments) {
      const overlap=Math.min(row.fin,turn.end)-Math.max(row.debut,turn.start);
      if (row.locuteur && overlap>0) durations.set(row.locuteur,(durations.get(row.locuteur)||0)+overlap);
    }
    return {voix_attendue:turn.speaker,debut_s:turn.start,fin_s:turn.end,voix_dominante:[...durations].sort((a,b)=>b[1]-a[1])[0]?.[0] || null};
  });
  const [a,b,c,d]=report.tours.map(turn=>turn.voix_dominante);
  check('Deux voix automatiques, dans le bon ordre sur les quatre interventions',report.voix_automatiques===2 && a && b && a!==b && a===c && b===d);
  await openRecord();
  await page.waitForFunction(()=>document.querySelector('#video')?.readyState>=1);
  const word=page.locator('.timed-word').nth(12);
  const stamp=Number(await word.getAttribute('data-seek')), label=(await word.innerText()).trim();
  await word.dblclick();
  const field=page.getByRole('textbox',{name:'Corriger ce passage'});
  const caret=await field.evaluate((el,label)=>({offset:el.selectionStart,start:el.value.indexOf(label)}),label);
  await page.waitForFunction(t=>{const v=document.querySelector('#video');return !v.seeking && Math.abs(v.currentTime-t)<0.15;},stamp);
  check('Le lecteur réel rejoint le mot double-cliqué, curseur dans le mot',stamp>0 && caret.start>=0 && caret.offset>=caret.start && caret.offset<=caret.start+label.length);
  await field.fill('paroles en cours de réécoute');
  await page.locator('#play').click();
  await page.waitForFunction(t=>{const v=document.querySelector('#video');return !v.paused && v.currentTime>t+0.15;},stamp);
  await page.locator('#play').click();
  check('La réécoute fait avancer le vrai média et garde le brouillon',await field.inputValue()==='paroles en cours de réécoute');
  report.reecoute={mot:label,horaire_s:stamp,apres_lecture_s:await page.locator('#video').evaluate(v=>v.currentTime)};
  await field.press('Escape');
  await page.locator('[data-vue=anonyme]').click();
  await page.locator('[data-vue=complet]').click();
  const email = 'entretien@exemple.fr';
  const buttons = {txt:'#export',docx:'#export-word',srt:'#export-srt'};
  const labels = {txt:'le jeudi matin',docx:'le jeudi midi',srt:'le jeudi soir'};
  const finalText='le jeudi suivant';
  for (const mode of ['complet','anonyme']) {
    if (mode==='anonyme') {
      await edit(finalText+' '+email);
      await page.locator('[data-vue=anonyme]').click();
      await page.locator('#segments.anonymous').waitFor();
      check('Vue anonymisée déjà ouverte recalculée', (await first().innerText()).includes(finalText) && !(await first().innerText()).includes(email));
    }
    for (const [format,button] of Object.entries(buttons)) {
      const marker=mode==='anonyme' ? finalText : labels[format];
      if (mode==='complet') await edit(marker+' '+email);
      const file=path.join(out,mode+'.'+format);
      await electron.evaluate(({dialog},dest)=>{dialog.showSaveDialog=async()=>({canceled:false,filePath:dest});},file);
      await page.locator(button).click();
      await page.waitForFunction(file=>document.querySelector('#notice')?.textContent.includes(file),file);
      const content=format==='docx' ? execFileSync('unzip',['-p',file,'word/document.xml'],{encoding:'utf8'}) : fs.readFileSync(file,'utf8');
      check(mode+' '+format+' contient la dernière correction et traite le courriel comme affiché',content.includes(marker) && content.includes(email)===(mode==='complet'));
      if (format==='srt') {
        const cues=[...content.matchAll(/^(\d\d):(\d\d):(\d\d),(\d{3}) --> (\d\d):(\d\d):(\d\d),(\d{3})$/gm)];
        const ms=(h,m,s,f)=>((Number(h)*60+Number(m))*60+Number(s))*1000+Number(f);
        assert.deepEqual(cues.map(c=>[ms(...c.slice(1,5)),ms(...c.slice(5,9))]),initial.transcription.segments.map(s=>[Math.round(s.debut*1000),Math.round(s.fin*1000)]));
        check('Tous les horaires SRT '+mode+' correspondent aux passages',cues.length>0);
      }
      report.fichiers.push({nom:path.basename(file),octets:fs.statSync(file).size,sha256:sha(fs.readFileSync(file))});
    }
  }
  await page.locator('[data-vue=complet]').click();
  await page.locator('[data-text-history=undo]').click();
  await page.waitForFunction(t=>document.querySelector('.passage')?.textContent.includes(t),labels.srt);
  await page.locator('[data-text-history=redo]').click();
  await page.waitForFunction(t=>document.querySelector('.passage')?.textContent.includes(t),finalText);
  check('Annuler puis rétablir revient à la correction exportée', (await first().innerText()).includes(finalText));
  await page.evaluate(async id=>{
    window.__reuse=0;
    const off=window.transcrire.surProgressionTranscription(p=>{if(p.id===id && p.etape==='texte_conserve') window.__reuse++;});
    try { await window.transcrire.transcrire(id,'rapide',{voix_seules:true,counts:{voix:2}}); } finally { off(); }
  },id);
  const two=await detail();
  report.voix_nombre_connu=two.transcription.locuteurs.length;
  check('Nouveau repérage de deux voix sur la même piste avec les mots bruts réutilisés',report.voix_nombre_connu===2 && await page.evaluate(()=>window.__reuse)===1 && cache(two)===cache(initial));
  check('La correction survit au nouveau repérage',two.transcription.segments[0].texte===finalText+' '+email);
  const original=two.transcription.segments[0], target=two.transcription.locuteurs.find(v=>v.id!==original.locuteur).id;
  await first().click({button:'right'});
  await page.getByRole('menuitem',{name:/Modifier le locuteur/}).click();
  await page.locator('#voice-assign').selectOption(target);
  await page.locator('[data-assign] [type=submit]').click();
  await page.locator('.speaker-editor [role=status]').filter({hasText:'Modification conservée'}).waitFor();
  await page.locator('.speaker-editor [data-close]').click();
  const assigned=await detail();
  check('Le passage change de voix et garde son texte et ses horaires',assigned.transcription.segments[0].locuteur===target && JSON.stringify(words(assigned))===JSON.stringify(words(two)) && cache(assigned)===cache(initial));
  const versions=await page.evaluate(id=>window.transcrire.versions(id),id);
  await page.evaluate(({id,version})=>window.transcrire.restaurerVersion(id,version),{id,version:initial.transcription.version});
  check('La version automatique antérieure conserve ses corrections',versions.some(v=>v.version===initial.transcription.version) && (await detail()).transcription.segments[0].texte===finalText+' '+email);
  await electron.close(); electron=await launch(); page=await electron.firstWindow(); await page.waitForLoadState();
  const reopened=await detail(), results=await page.evaluate(t=>window.transcrire.chercher(t),finalText);
  check('Après redémarrage, la bibliothèque retrouve le texte corrigé et le moteur garde ses mots',results.some(r=>r.id===id) && reopened.transcription.segments[0].texte===finalText+' '+email && cache(reopened)===cache(initial));
  report.asr_sha256=cache(reopened);
} catch (error) {
  report.erreur=error.stack;
  process.exitCode=1;
} finally {
  fs.writeFileSync(path.join(out,'resultats.json'),JSON.stringify(report,null,2)+'\n');
  console.log(report.erreur || (report.checks.length+' vérifications réussies.'));
  if (report.erreur && electron) await electron.evaluate(({app})=>app.exit(1)).catch(()=>{});
  await electron?.close();
}
