// Scénario du C8 canonique avec le serveur de recette locale.
export const nom = 'Édition étudiante 0.3.0, vue et profil demandés';
export default async function (page) {
  const { VUE_ETUDIANT: vue, THEME_ETUDIANT: theme, LARGEUR_ETUDIANT: largeur } = process.env;
  const width = Number(largeur);
  await page.setViewportSize({ width, height: width===390 ? 844 : 860 });
  await page.emulateMedia({ colorScheme:theme });
  await page.waitForFunction(([w,t])=>innerWidth===w && document.documentElement.dataset.theme===t,[width,theme]);
  if (vue === 'presentation') await page.click('#conditions-yes');
  if (vue === 'conditions') {
    await page.locator('#conditions[open]').waitFor();
    const seen = new Set();
    for (let i=0;i<4;i++) {await page.keyboard.press('Tab');seen.add(await page.evaluate(()=>document.activeElement?.id));}
    if (!seen.has('conditions-more') || !seen.has('conditions-yes')) throw Error('Les commandes du dialogue doivent être atteignables avec Tab.');
  }
  if (['voix','nombre','masque'].includes(vue)) await page.click('.record-voices > summary');
  if (vue==='voix') await page.click('#name-speakers');
  if (vue==='nombre') await page.click('.voice-count > summary');
  if (vue==='masque') {
    await page.uncheck('[data-show-unassigned]');
    await page.waitForFunction(()=>!document.querySelector('#segments')?.textContent.includes('Excusez-moi'));
  }
  if (vue==='correction') await page.locator('.passage').first().dblclick();
  // Lecture suivie (scénario « lecture-longue ») : lecteur collé, passage et mot lus marqués, puis pause.
  if (vue==='lecture') {
    await page.click('#play');
    await page.evaluate(()=>{document.querySelector('#video').currentTime=60;});
    await page.waitForFunction(()=>document.querySelector('.timed-word.spoken'));
    await page.evaluate(()=>document.querySelector('#video').pause());
  }
  if (vue==='anonyme') await page.click('[data-vue=anonyme]');
  if (vue==='fichiers') {
    await page.click('#record-more');await page.getByRole('menuitem',{name:'Fichiers',exact:true}).click();
  }
  const selectors={conditions:'#conditions[open]',presentation:'#presentation[open]',studio:'#start',depot:'#dropzone',
    liste:'.record-row',arrivee:'#transcribe',progression:'#cancel-transcription',texte:'#segments .passage',voix:'.speaker-editor[open]',
    nombre:'#recount',masque:'[data-show-unassigned]',correction:'.passage textarea',lecture:'.timed-word.spoken',anonyme:'#segments.anonymous',fichiers:'#record-files',
    modeles:'[data-model=leger]',auteur:'#replay-presentation',mentions:'#enregistrer h2'};
  await page.locator(selectors[vue]).first().waitFor({state:'visible', timeout:8000});
}
