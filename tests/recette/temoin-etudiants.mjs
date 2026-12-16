// Exerce les mêmes gestes devant les sources de travail et leur témoin, avec leurs propres API simulées.
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import fs from 'node:fs/promises';
import {existsSync} from 'node:fs';
import path from 'node:path';
const arg = name => process.argv[process.argv.indexOf('--'+name)+1];
const current = path.resolve(import.meta.dirname,'..','..');
const old = path.resolve(arg('temoin')), fixture = path.resolve(arg('audio')), out = path.resolve(arg('out'));
const {chromium}=await import(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const browser=await chromium.launch({args:['--autoplay-policy=no-user-gesture-required']});
const report={};

async function inspect(app) {
  const running=spawn(process.execPath,[[path.join(app,'tests/recette/recette-navigateur.mjs'),path.join(app,'tests/recette-navigateur.mjs')].find(file=>existsSync(file)),'--serve','--audio',fixture],{
    env:{...process.env,EXPECT_RECETTE_PORT:'8797'},stdio:['ignore','pipe','pipe']
  });
  const context=await browser.newContext({viewport:{width:390,height:844},colorScheme:'light'});
  const page=await context.newPage(), origin='http://127.0.0.1:8797';
  const checks={};
  try {
    await Promise.race([once(running.stdout,'data'),once(running,'exit').then(()=>{throw Error('Serveur de recette indisponible');})]);
    for (let attempt=0;attempt<80;attempt++) {
      if (running.exitCode!==null) throw Error('Serveur de recette arrêté : '+String(running.stderr.read()));
      try {const ready=await fetch(origin);if(ready.ok)break;} catch {}
      await new Promise(resolve=>setTimeout(resolve,50));
    }
    await page.goto(origin);await page.click('#conditions-yes');
    await page.click('#presentation-next');
    checks.premiere_ouverture= /propose Précis/.test(await page.innerText('#presentation-body'));
    await page.click('#presentation-skip');await page.waitForSelector('#start');
    checks.studio_son_seul=(await page.locator('button[data-image],#image-sources').count())===0;
    checks.accord_enseignant=(await page.innerText('.consent')).includes('enseignant');
    await page.click('#start');await page.waitForSelector('.studio[data-state=enregistrement]');await page.waitForTimeout(1400);await page.click('#stop');
    await page.waitForURL(/termine$/);await page.waitForSelector('#transcript-body');
    checks.depart_fin_de_prise=await page.locator('#cancel-transcription').isVisible();
    if (checks.depart_fin_de_prise) {
      await page.click('#cancel-transcription');await page.waitForSelector('#transcribe');
      await page.click('#transcribe');await page.waitForSelector('#segments li');
      checks.arret_reprise=await page.evaluate(()=>window.__recette.transcriptions?.length===2);
    } else checks.arret_reprise=false;
    await page.goto(origin+'/?scenario=depot&conditions=lues#/fichier');await page.waitForSelector('#file-input',{state:'attached'});
    await page.setInputFiles('#file-input',fixture);await page.waitForURL(/termine$/);await page.waitForSelector('#transcript-body');
    checks.depart_fin_de_depot=await page.locator('#cancel-transcription').isVisible();
    if (checks.depart_fin_de_depot) await page.waitForSelector('#segments li');
    await page.click('[data-route=modeles]');await page.waitForSelector('[data-model=rapide]');
    checks.mesure= /environ 12 min/.test(await page.locator('[data-model=rapide]').innerText()) && /Pas encore mesuré/.test(await page.locator('[data-model=precis]').innerText());
    checks.reglages_trois_modeles=await page.locator('[data-model]').evaluateAll(els=>els.map(e=>e.dataset.model).join(',')==='precis,rapide,leger');
    const id='2026-10-28 10h02 — Cours d’épidémiologie, séance 4';
    await page.goto(origin+'/?conditions=lues#/enregistrement/'+encodeURIComponent(id));await page.waitForSelector('#segments .passage');
    const word=page.locator('.timed-word').nth(3);
    checks.ecouter_au_mot=await word.count()===1;
    if(checks.ecouter_au_mot) {
      const t=Number(await word.getAttribute('data-seek'));await word.click();
      await page.waitForFunction(t=>{const v=document.querySelector('#video');return !v.paused && Math.abs(v.currentTime-t)<1;},t);
    }
    await page.locator('.passage').first().dblclick();
    checks.corriger_par_double_clic=await page.locator('.passage textarea').isVisible();
    if(checks.corriger_par_double_clic) {
      await page.locator('.passage textarea').fill('Texte corrigé en séance.');await page.click('#find');
      await page.waitForFunction(()=>document.querySelector('.passage').textContent==='Texte corrigé en séance.');
    }
    checks.voix_apres_lecture=await page.locator('.record-voices > summary').isVisible();
    if(checks.voix_apres_lecture) {
      await page.click('.record-voices > summary');
      await page.uncheck('[data-show-unassigned]');await page.waitForFunction(()=>!document.querySelector('#segments').textContent.includes('Excusez-moi'));
      await page.check('[data-show-unassigned]');await page.waitForFunction(()=>document.querySelector('#segments').textContent.includes('Excusez-moi'));
      await page.click('.voice-count > summary');await page.locator('[data-voice-count]').first().selectOption('2');await page.click('#recount');
      await page.waitForSelector('#cancel-transcription');await page.waitForSelector('#segments li');
      checks.compter_sans_retranscrire=await page.evaluate(()=>window.__recette.transcriptions.at(-1).options.voix_seules===true);
    } else checks.compter_sans_retranscrire=false;
    checks.non_attribue=await page.locator('#segments .speaker').allTextContents().then(names=>names.includes('Non attribué'));
    const widths=await page.locator('#segments .turn-body').evaluateAll(nodes=>nodes.map(node=>node.getBoundingClientRect().width));
    checks.largeur_non_attribue=checks.non_attribue && Math.min(...widths)>230 && Math.max(...widths)-Math.min(...widths)<2;
    await page.click('#record-more');checks.versions_dans_le_menu=await page.getByRole('menuitem',{name:'Versions précédentes'}).isVisible();
    return checks;
  } finally {
    await context.close();
    if(running.exitCode===null && running.signalCode===null) {const ended=once(running,'exit'); running.kill();await ended;}
  }
}
try {
  report.temoin=await inspect(old);
  report.etudiant=await inspect(current);
  const keys=Object.keys(report.etudiant);
  report.differences=keys.filter(k=>report.etudiant[k] && !report.temoin[k]).length;
  report.total=keys.length;
  await fs.writeFile(out,JSON.stringify(report,null,2)+'\n');
  console.log(report.differences+'/'+report.total+' changements observés');
  if (report.differences!==keys.length) process.exitCode=1;
} finally {await browser.close();}
