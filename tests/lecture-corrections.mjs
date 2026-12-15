// Cours fictif, API IPC simulée. La sauvegarde lente rend l’ordre des gestes observable.
export async function verifierCorrections(page, base, check, capture) {
  const id = '2026-10-28 10h02 — Cours d’épidémiologie, séance 4';
  await page.goto(base + '/?conditions=lues#/enregistrement/' + encodeURIComponent(id));
  const passages = page.locator('#segments .passage');
  const passage = passages.nth(3);
  const editor = page.getByRole('textbox', { name: 'Corriger ce passage' });
  const player = page.locator('#video');
  await page.waitForFunction(() => document.querySelector('#video')?.readyState >= 1);
  await page.evaluate(() => {
    const api = window.transcrire, save = api.corrigerTexte;
    const journal = window.__relecture = { sorties: [] };
    api.corrigerTexte = async (...args) => {
      await new Promise(resolve => setTimeout(resolve, 220));
      if (journal.refus) throw new Error('Écriture refusée pour cet essai.');
      return save(...args);
    };
    navigator.clipboard.writeText = async texte => { journal.sorties.push(texte); };
    api.exporter = async (id, options) => {
      let texte = options.texte;
      if (options.donnees) texte = new TextDecoder().decode(options.donnees);
      if (texte === undefined) {
        // TXT complet : le processus principal prend le texte déjà enregistré.
        const detail = await api.detail(id);
        texte = detail.transcription.segments.map(s => s.texte).join(' ');
      }
      journal.sorties.push(texte);
      return 'export-fictif';
    };
  });
  const word = passage.locator('.timed-word').nth(2);
  const sought = Number(await word.getAttribute('data-seek'));
  const label = (await word.innerText()).trim();
  await page.locator('#seek').fill('5');
  await word.dblclick();
  const caret = await editor.evaluate(el => [el.value, el.selectionStart, el.selectionEnd]);
  const offset = caret[0].indexOf(label);
  check(Math.abs(await player.evaluate(el => el.currentTime) - sought) < 0.1, 'double-clic : son placé sur le mot');
  check(offset >= 0 && caret[1] >= offset && caret[1] <= offset + label.length && caret[1] === caret[2], 'double-clic : curseur sur le mot');
  await editor.fill('Brouillon de réécoute');
  await page.locator('#play').click();
  await page.waitForFunction(() => !document.querySelector('#video').paused);
  await page.locator('#play').click();
  await page.waitForTimeout(300);
  check(await editor.count() === 1 && await editor.inputValue() === 'Brouillon de réécoute', 'écouter puis remettre en pause garde la saisie');
  if (await editor.count()) {
    await editor.scrollIntoViewIfNeeded();
    await editor.focus();
    await capture('relecture-brouillon');
    await editor.press('Escape');
    check(await passage.innerText() === caret[0], 'Échap après réécoute retrouve le texte d’origine');
  }
  await page.locator('[data-vue=anonyme]').click();
  await page.locator('[data-vue=complet]').click();
  const first = passages.first();
  const email = 'entretien@exemple.fr';
  let count = 0;
  for (const [index, command] of ['copy', 'export', 'export-word', 'export-srt'].entries()) {
    const marker = 'jeudi essai ' + index;
    await first.dblclick();
    await editor.fill(marker + ' ' + email);
    await page.locator('#' + command).click();
    await page.waitForFunction(n => window.__relecture.sorties.length > n, count++);
    check((await page.evaluate(() => window.__relecture.sorties.at(-1))).includes(marker), 'premier clic après correction : ' + command);
    await page.waitForFunction(t => document.querySelector('.passage')?.textContent.includes(t), marker);
  }
  await first.dblclick();
  await editor.fill('Dernier jeudi ' + email);
  await page.locator('[data-vue=anonyme]').click();
  await page.waitForSelector('#segments.anonymous');
  const displayed = await page.locator('#segments').innerText();
  check(displayed.includes('Dernier jeudi') && !displayed.includes(email), 'vue anonymisée déjà visitée actualisée au premier clic');
  for (const command of ['copy', 'export', 'export-word', 'export-srt']) {
    await page.locator('#' + command).click();
    await page.waitForFunction(n => window.__relecture.sorties.length > n, count++);
    const sent = await page.evaluate(() => window.__relecture.sorties.at(-1));
    check(sent.includes('Dernier jeudi') && !sent.includes(email), 'texte anonymisé à jour : ' + command);
  }
  await page.locator('[data-vue=complet]').click();
  await first.dblclick();
  await editor.fill('Correction du premier passage.');
  await passages.nth(1).dblclick();
  await passages.nth(1).locator('textarea').fill('Correction du second passage.');
  await passages.nth(1).locator('textarea').press('Control+Enter');
  await page.waitForTimeout(550);
  check(await first.innerText() === 'Correction du premier passage.' && await passages.nth(1).innerText() === 'Correction du second passage.', 'deux corrections successives conservent les deux paroles');
  if (await editor.count()) await editor.press('Escape');
  await first.dblclick();
  await editor.fill('Brouillon après refus.');
  await page.evaluate(() => { window.__relecture.refus = true; });
  await page.locator('#copy').click();
  await page.waitForFunction(() => document.querySelector('#notice')?.textContent.includes('Écriture refusée'));
  check(await editor.count() === 1 && await editor.inputValue() === 'Brouillon après refus.', 'échec de sauvegarde : brouillon conservé');
  check(await page.evaluate(() => window.__relecture.sorties.length) === count, 'échec de sauvegarde : copie suspendue');
  await page.evaluate(() => { window.__relecture.refus = false; });
  await editor.focus();
  await editor.press('Control+Enter');
  await page.waitForFunction(() => document.querySelector('.passage')?.textContent === 'Brouillon après refus.');
  check(true, 'une sauvegarde refusée peut être réessayée');
  await first.dblclick();
  await editor.fill('Si          ce passage\nchange souvent');
  await editor.press('Control+Enter');
  await page.waitForFunction(() => !document.querySelector('.passage textarea'));
  await first.locator('.timed-word').nth(3).dblclick();
  check(await editor.evaluate(el=>el.selectionStart>=el.value.indexOf('change') && el.selectionStart<=el.value.indexOf('change')+'change'.length),
    'réouvrir un texte corrigé : le curseur suit le mot après plusieurs espaces et un saut de ligne');
  await editor.press('Escape');
  await first.dblclick();
  await editor.fill('Réponse à retrouver dans la bibliothèque.');
  await page.evaluate(() => { window.__relecture.refus = true; location.hash = '#/enregistrements'; });
  await page.waitForTimeout(420);
  check(await editor.count() === 1 && await editor.inputValue() === 'Réponse à retrouver dans la bibliothèque.' &&
    (await page.evaluate(() => decodeURIComponent(location.hash))) === '#/enregistrement/' + id,
    'navigation refusée : la fiche conserve son adresse et son brouillon');
  if (await editor.count()) {
    await page.evaluate(() => { window.__relecture.refus = false; });
    await page.locator('.back-link').click();
    await page.locator('.record-row').first().waitFor();
    await page.locator('#search').fill('Réponse à retrouver');
    await page.locator('#records').getByText(/Réponse à retrouver/).waitFor();
    check(await page.locator('.record-row').count() === 1, 'retour à la bibliothèque : la dernière parole est déjà recherchable');
  }
}
