// Vraies IPC + moteurs + conservation, données et sons fictifs uniquement. Aucun studio ouvert.
import fs from 'node:fs';
import path from 'node:path';
const root=path.resolve(import.meta.dirname,'../../..'),app=path.resolve(import.meta.dirname,'..');
const option=(name,fallback)=>{const at=process.argv.indexOf('--'+name);return path.resolve(at<0?fallback:process.argv[at+1]);};
const data=option('donnees',path.join(root,'.build/voix-nommage-20261103/electron-split-data')),out=option('out',path.join(root,'output/playwright/voix-electron-split'));
fs.mkdirSync(out,{recursive:true});
const id='Deux sources fictives',folder=path.join(data,'Documents/Expect Transcription',id);
if(!fs.existsSync(path.join(folder,'pistes-16k.wav')))throw Error('Préparer les deux pistes fictives avant le test.');
const catalog=JSON.parse(fs.readFileSync(path.join(app,'modeles.json'))),models=path.join(data,'Application Support/modeles');fs.mkdirSync(models,{recursive:true});
for(const item of [catalog.modeles.find(m=>m.id==='rapide'),catalog.detection_parole,...catalog.locuteurs]){
 fs.copyFileSync(path.join(root,'.build/grand-public-outils/modeles',item.fichier),path.join(models,item.fichier));fs.writeFileSync(path.join(models,item.fichier+'.sha256'),item.sha256+'\n');
}
const {_electron}=await import(process.env.PLAYWRIGHT_CORE);
const launch=()=>_electron.launch({executablePath:path.join(app,'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'),args:[app],cwd:app,env:{...process.env,TRANSCRIRE_DONNEES:data,TRANSCRIRE_PAGE:'enregistrements'}});
let electron=await launch(),page=await electron.firstWindow();
const report={synthetic_only:true,checks:[],limits:'Electron de développement sur macOS, modèles existants ; ni capture, ni paquet installé, ni Windows.'};
const check=(value,label)=>{report.checks.push({label,ok:Boolean(value)});if(!value)throw Error(label);};
try{
 await page.waitForLoadState();if(await page.locator('#conditions[open]').count())await page.click('#conditions-yes');await page.waitForTimeout(500);if(await page.locator('#presentation[open]').count())await page.click('#presentation-skip');
 let peak=0;const watch=setInterval(async()=>{try{const value=await electron.evaluate(({app})=>app.getAppMetrics().reduce((sum,p)=>sum+p.memory.workingSetSize,0));peak=Math.max(peak,value);}catch{}},100);
 const started=Date.now();await page.evaluate(async id=>{await window.transcrire.transcrire(id,'rapide',{counts:{ordinateur:3,micro:2}});},id);clearInterval(watch);
 report.first_s=(Date.now()-started)/1000;report.electron_peak_mib=peak/1024;
 const first=await page.evaluate(id=>window.transcrire.detail(id),id);
 check(first.transcription.traitement.sources.join(',')==='ordinateur,micro','Deux ASR successifs dans le vrai processus principal');
 check(first.transcription.segments.some(s=>s.provenance==='micro')&&first.transcription.segments.some(s=>s.provenance==='ordinateur'),'Deux provenances conservées');
 check(first.transcription.locuteurs.length>=2,'Identités par source');
 check(first.archive_audio.channels===2&&fs.existsSync(path.join(folder,'pistes.wav.gz'))&&!fs.existsSync(path.join(folder,'pistes-16k.wav')),'Archive stéréo vérifiée avant retrait');
 report.archive_bytes=fs.statSync(path.join(folder,'pistes.wav.gz')).size;
 const names=Object.fromEntries(first.transcription.locuteurs.map(v=>[v.id,'Camille fictive']));
 await page.evaluate(async({id,names})=>window.transcrire.nommerLocuteurs(id,names),{id,names});
 const named=await page.evaluate(id=>window.transcrire.detail(id),id);check(named.transcription.locuteurs.length===first.transcription.locuteurs.length,'Homonymes non fusionnés');
 await page.evaluate(()=>{window.qaProgress=[];window.qaUnlisten=window.transcrire.surProgressionTranscription(value=>qaProgress.push(value));});
 const secondStart=Date.now();await page.evaluate(async id=>window.transcrire.transcrire(id,'rapide',{voix_seules:true,solo:true}),id);report.reprocess_s=(Date.now()-secondStart)/1000;
 const second=await page.evaluate(id=>window.transcrire.detail(id),id);check(second.transcription.locuteurs.every(v=>v.nom!=='Camille fictive'),'Aucun nom transféré sur les voix recalculées');
 check(Object.keys(first.transcription.asr_sources || {}).length===2 && JSON.stringify(first.transcription.asr_sources)===JSON.stringify(second.transcription.asr_sources),'Deux textes ASR bruts réutilisés à l’identique après changement du nombre de voix');
 check(await page.evaluate(()=>qaProgress.filter(p=>p.etape==='texte_conserve').length===2),'Les deux passages ASR sont évités par le vrai IPC');
 const versions=await page.evaluate(id=>window.transcrire.versions(id),id);check(versions.length===1&&versions[0].locuteurs.every(v=>v.nom==='Camille fictive'),'Ancienne transcription et noms accessibles');
 await page.evaluate(async({id,version})=>window.transcrire.restaurerVersion(id,version),{id,version:versions[0].version});
 await electron.close();electron=await launch();page=await electron.firstWindow();await page.waitForLoadState();
 await page.evaluate(async id=>{await window.transcrire.modifierLocuteurs(id,{type:'undo'});location.hash='#/enregistrement/'+encodeURIComponent(id);},id);
 await page.locator('.record-voices > summary').click();await page.locator('#name-speakers').waitFor();const reopened=await page.evaluate(id=>window.transcrire.detail(id),id);check(reopened.transcription.locuteurs.some(v=>v.nom!=='Camille fictive'),'Annulation persistante après fermeture du processus');
 await page.locator('#name-speakers').click();await page.screenshot({path:path.join(out,'electron-nommage.png')});
 const settings=await page.evaluate(()=>window.transcrire.modeles());
 const speed=settings.modeles.find(m=>m.id==='rapide').vitesses;
 check(speed.length===1 && speed[0].n===1 && speed[0].pistes===2,'Une seule mesure à deux pistes après repérage, restauration et redémarrage');
 report.vitesses=speed;
 report.segments=first.transcription.segments.length;report.voices=first.transcription.locuteurs.length;
}catch(error){report.error=error.message;}
finally{await electron.close();fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));}
process.exit(report.error?1:0);
