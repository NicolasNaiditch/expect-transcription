// Même lancement de l’édition de développement et mêmes fichiers fictifs pour les deux versions.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
const opt = name=>path.resolve(process.argv[process.argv.indexOf('--'+name)+1]);
const current=path.resolve(import.meta.dirname,'..'), ancienne=opt('temoin'), temporary=opt('donnees');
const resultFile=opt('out'), audio=opt('audio'), weights=opt('modeles'), binaries=opt('moteurs');
const videoFixture=opt('video');
let videoArchive, compatibility;
const {_electron}=await import(process.env.PLAYWRIGHT_CORE || 'playwright-core');
if(fs.existsSync(temporary)) throw Error('Choisir un nouveau dossier pour les deux bibliothèques fictives.');
fs.mkdirSync(temporary);
const executable=path.join(current,'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron');
async function exercise(app,label) {
  const data=path.join(temporary,label), folder=path.join(data,'Application Support','modeles');
  fs.mkdirSync(folder,{recursive:true});
  const catalog=JSON.parse(fs.readFileSync(path.join(app,'modeles.json')));
  const fast=catalog.modeles.find(m=>m.id==='rapide');
  for(const entry of [fast,catalog.detection_parole,...catalog.locuteurs]) {
    const file=path.join(folder,entry.fichier), source=path.join(weights,entry.fichier);
    fs.copyFileSync(source,file,fs.constants.COPYFILE_FICLONE);
    fs.writeFileSync(file+'.sha256',entry.sha256+'\n');
  }
  if (label==='etudiant' && videoArchive) {
    const dest=path.join(data,'Documents','Expect Transcription',path.basename(videoArchive));
    fs.mkdirSync(path.dirname(dest),{recursive:true});
    fs.cpSync(videoArchive,dest,{recursive:true,mode:fs.constants.COPYFILE_FICLONE});
  }
  const offline = {...process.env,TRANSCRIRE_DONNEES:data,TRANSCRIRE_PAGE:'modeles',
    TRANSCRIRE_WHISPER_CLI:path.join(binaries,'whisper-cli'),TRANSCRIRE_VAD_CLI:path.join(binaries,'whisper-vad-speech-segments')};
  const electron=await _electron.launch({executablePath:executable,cwd:app,args:[app],env:offline});
  const checks={};
  try {
    const page=await electron.firstWindow();
    await page.click('#conditions-yes');await page.click('#presentation-skip');await page.waitForSelector('.advice');
    const config=await page.evaluate(()=>window.transcrire.modeles());
    const expected=os.totalmem()<4*2**30?'leger':process.arch==='arm64'&&os.totalmem()>=8*2**30?'precis':'rapide';
    checks.conseil_de_ce_mac=config.recommande===expected;
    checks.catalogue=config.modeles.map(m=>m.id).join(',')==='precis,rapide,leger';
    async function deposit() {
      await page.click('[data-route=fichier]');await page.locator('#file-input').setInputFiles(audio);
      await page.waitForURL(/termine$/);await page.waitForSelector('#transcript-body');
    }
    if (label==='etudiant' && videoArchive) {
      await page.evaluate(id=>{location.hash='#/enregistrement/'+encodeURIComponent(id);},path.basename(videoArchive));
      await page.waitForFunction(()=>document.querySelector('#video')?.videoWidth>0);
      await page.click('#play');
      await page.waitForFunction(()=>document.querySelector('#video').currentTime>0.1);
      const oldVideo=await page.locator('#video').evaluate(v=>({width:v.videoWidth,height:v.videoHeight,seconds:v.duration,scheme:v.currentSrc.split(':')[0]}));
      compatibility={...oldVideo,fullscreen:await page.locator('#fullscreen').isVisible()};
    }
    await deposit();
    checks.depart_automatique=await page.locator('#cancel-transcription').isVisible();
    if(!checks.depart_automatique) await page.click('#transcribe');
    await page.waitForSelector('#segments li',{timeout:180000});
    if (label==='temoin') {
      await page.click('[data-route=fichier]');await page.locator('#file-input').setInputFiles(videoFixture);
      await page.waitForURL(/termine$/);await page.waitForSelector('#video');
      const id=decodeURIComponent(page.url().split('/enregistrement/')[1].replace(/\/termine$/,''));
      videoArchive=path.join(data,'Documents','Expect Transcription',id);
      if(!JSON.parse(fs.readFileSync(path.join(videoArchive,'infos.json'))).image) throw Error('Vidéo témoin absente');
    }
    const prefs=path.join(data,'Application Support','reglages.json');
    const prefsJSON=fs.existsSync(prefs)?JSON.parse(fs.readFileSync(prefs)):{};
    checks.mesure_durable=Boolean(prefsJSON.vitesses?.rapide?.[0]?.calcul_s);
    // Jeu de mesures lent injecté dans chacun des deux dossiers d’essai, après le relevé réel.
    fs.writeFileSync(prefs,JSON.stringify({...prefsJSON,modele:'rapide',vitesses:{rapide:[{pistes:1,duree_s:60,calcul_s:65}]}}));
    await page.click('[data-route=modeles]');await page.waitForSelector('[data-model=rapide]');
    checks.repli_apres_mesure=await page.locator('[data-fallback=leger]').isVisible();
    const failure=path.join(data,'memoire-fictive.sh');
    fs.writeFileSync(failure,'#!/bin/sh\necho "out of memory" >&2\nexit 1\n',{mode:0o700});
    await electron.evaluate((_,file)=>{process.env.TRANSCRIRE_WHISPER_CLI=file;},failure);
    await deposit();
    if(!checks.depart_automatique) await page.click('#transcribe');
    await page.waitForFunction(()=>/mémoire/i.test(document.querySelector('#transcript-body')?.textContent || document.body.innerText) || /mémoire/i.test(document.querySelector('#notice')?.textContent || ''),{},{timeout:20000}).catch(()=>{});
    checks.repli_apres_memoire=await page.locator('[data-retry-model=leger]').isVisible();
    return checks;
  } finally {await electron.close();}
}
const temoin=await exercise(ancienne,'temoin'), etudiant=await exercise(current,'etudiant');
const total=Object.keys(etudiant).length,differences=Object.keys(etudiant).filter(k=>etudiant[k]&&!temoin[k]).length;
fs.writeFileSync(resultFile,JSON.stringify({temoin,etudiant,differences,total,video_029_reouverte:compatibility},null,2)+'\n');
console.log(differences+'/'+total+' changements dans le processus Electron réel');
if(differences!==total || !compatibility?.fullscreen || compatibility.scheme!=='media')process.exitCode=1;
