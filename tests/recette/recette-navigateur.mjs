import {createRequire} from 'node:module';
import { verifierCorrections } from './lecture-corrections.mjs';
const speakerEdits=createRequire(import.meta.url)('../../main/speaker-edits.js');
// Recette de l'interface d'Expect Transcription dans Chromium, avec l'API simulée (tests/recette/mock-api.js).
//   node tests/recette/recette-navigateur.mjs --serve            sert l'interface fictive sur 127.0.0.1:8797
//   node tests/recette/recette-navigateur.mjs --out <dossier> --audio <WAV fictif> [--webm <WEBM fictif de 30 s>]
//                                                       parcours, captures 390/1280 clair/sombre, assertions
// Demande playwright-core (npm i -D playwright-core, ou PLAYWRIGHT_CORE=<chemin de son index.mjs>).
// Angle mort : ni Electron, ni capture réelle, ni autorisations système, ni moteur de transcription.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const app = path.resolve(import.meta.dirname, '..', '..');
const renderer = path.join(app, 'renderer');
const PORT = Number(process.env.EXPECT_RECETTE_PORT || 8797), BASE = `http://127.0.0.1:${PORT}`;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.wav': 'audio/wav', '.json': 'application/json' };
const args = process.argv.slice(2), get = (name, fallback) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : fallback; };
const fixture = get('audio', path.join(os.tmpdir(), 'absent.wav'));

function serve() {
  return http.createServer(async (request, response) => {
    const url = new URL(request.url, BASE);
    if (url.pathname === '/__speakers') {
      try {
        let body = '';
        for await (const chunk of request) { body += chunk; if (body.length > 2e6) throw Error('Trop long'); }
        const {value, command, correction, edits, visible} = JSON.parse(body);
        const result = command ? speakerEdits.edit(value, command) : speakerEdits.project(value);
        const textEdits = createRequire(import.meta.url)('../../main/text-edits.js');
        const next = correction ? textEdits.change(result.segments, edits, correction) : edits;
        const reading = speakerEdits.reading(textEdits.apply(result, next), visible !== false);
        response.writeHead(200, {'Content-Type':'application/json'});
        return response.end(JSON.stringify({value:result, model:speakerEdits.model(result), reading, edits:next}));
      } catch (error) {
        response.writeHead(400, {'Content-Type':'application/json'});
        return response.end(JSON.stringify({error:error.message}));
      }
    }
    if (url.pathname === '/__mock.js') {
      const models = JSON.parse(fs.readFileSync(path.join(app,'modeles.json'),'utf8')).modeles;
      response.writeHead(200, {'Content-Type':'text/javascript'});
      return response.end('window.__catalogueEtudiant = '+JSON.stringify(models)+';\n'+fs.readFileSync(path.join(app,'tests','recette','mock-api.js'),'utf8'));
    }
    if (url.pathname === '/__fixture/cours.wav') return send(response, fixture, request.headers.range);
    const file = path.normalize(path.join(renderer, url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname)));
    if (!file.startsWith(renderer)) { response.writeHead(404); return response.end(); }
    if (file.endsWith('index.html')) {
      const html = fs.readFileSync(file, 'utf8').replace('<script src="app.js" type="module"></script>', '<script src="/__mock.js"></script><script src="app.js" type="module"></script>');
      response.writeHead(200, { 'Content-Type': 'text/html' }); return response.end(html);
    }
    send(response, file);
  }).listen(PORT, '127.0.0.1');
}

// Lecteur toujours à l'écran et texte qui suit la voix, sur un cours long (scénario « lecture-longue »).
async function lectureSuivie(page, profile, check, shot, overflow) {
  const id = encodeURIComponent('2026-10-28 10h02 — Cours d’épidémiologie, séance 4');
  await page.goto(`${BASE}/?scenario=lecture-longue&conditions=lues#/enregistrement/${id}`); await page.waitForSelector('#segments .passage');
  await page.waitForFunction(() => document.querySelector('#video').readyState >= 1);
  const inView = () => page.evaluate(() => { const box = document.querySelector('.player').getBoundingClientRect(); return box.top >= 0 && box.bottom <= innerHeight + 1; });
  const current = () => page.evaluate(() => {
    const passage = document.querySelector('.passage[aria-current]'), player = document.querySelector('.player').getBoundingClientRect();
    const box = passage?.getBoundingClientRect();
    return { id: passage?.dataset.segment, above: box ? box.top >= 0 && box.bottom <= player.top : false, spoken: document.querySelector('.timed-word.spoken')?.textContent || '', follow: !document.querySelector('#follow').hidden };
  });
  check(await inView(), `${profile} lecteur à l’écran à l’ouverture`);
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight / 2));
  check(await inView(), `${profile} lecteur à l’écran au milieu du texte`);
  await page.evaluate(() => scrollTo(0, 0));
  await page.click('#play');
  await page.evaluate(() => { document.querySelector('#video').currentTime = 120; });
  await page.waitForFunction(() => document.querySelector('.passage[aria-current]')?.getBoundingClientRect().top > 0 && document.querySelector('.timed-word.spoken'), null, { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(900);
  const followed = await current();
  check(followed.above && followed.spoken.trim(), `${profile} le texte suit la voix : passage lu au-dessus du lecteur, mot lu marqué`, JSON.stringify(followed));
  check(await inView(), `${profile} lecteur à l’écran pendant la lecture`);
  await shot('03d-lecture-suivie');
  await page.evaluate(() => scrollTo(0, 0));
  const first = (await current()).id;
  await page.waitForFunction(id => document.querySelector('.passage[aria-current]')?.dataset.segment && document.querySelector('.passage[aria-current]').dataset.segment !== id, first, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(600);
  const away = await current();
  check(await page.evaluate(() => scrollY) === 0 && away.follow, `${profile} remonté dans le texte : jamais ramené de force, « Revenir au passage lu » proposé`);
  await page.click('#follow'); await page.waitForTimeout(900);
  check((await current()).above, `${profile} « Revenir au passage lu » ramène au passage dit`);
  const words = await page.evaluate(() => [...document.querySelectorAll('.timed-word')].every(word => !word.hasAttribute('data-end') || Number(word.dataset.end) > Number(word.dataset.seek)));
  check(words, `${profile} seuls les mots qui ont une durée peuvent être marqués`);
  await page.evaluate(() => document.querySelector('#video').pause());
  check(!(await overflow()), `${profile} aucun débordement en lecture suivie`);
}

function send(response, file, range) {
  if (!fs.existsSync(file)) { response.writeHead(404); return response.end(); }
  const total = fs.statSync(file).size, type = TYPES[path.extname(file)] || 'application/octet-stream';
  const match = /bytes=(\d+)-(\d*)/.exec(range || '');
  if (match) {
    const start = Number(match[1]), end = match[2] ? Number(match[2]) : total - 1;
    response.writeHead(206, { 'Content-Type': type, 'Content-Range': `bytes ${start}-${end}/${total}`, 'Content-Length': end - start + 1, 'Accept-Ranges': 'bytes' });
    return fs.createReadStream(file, { start, end }).pipe(response);
  }
  response.writeHead(200, { 'Content-Type': type, 'Content-Length': total, 'Accept-Ranges': 'bytes' });
  fs.createReadStream(file).pipe(response);
}

if (args.includes('--serve')) { serve(); console.log(`Interface fictive : ${BASE}/?scenario=`); }
else {
  const out = path.resolve(get('out', path.join(app, '.build', 'recette-navigateur')));
  fs.mkdirSync(out, { recursive: true });
  const server = serve();
  const { chromium } = await import(process.env.PLAYWRIGHT_CORE || 'playwright-core');
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const checks = [], errors = [];
  const check = (ok, label, detail = '') => { checks.push({ ok: Boolean(ok), label, detail }); if (!ok) console.error('ÉCHEC', label); };
  const webm = get('webm', null);
  for (const width of [390, 1280]) for (const theme of ['light', 'dark']) {
    const profile = `${width}-${theme}`;
    const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 860 }, colorScheme: theme });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(`${profile}: ${error.message}`));
    page.on('console', message => { if (message.type() === 'error' && !/Failed to load resource/.test(message.text())) errors.push(`${profile} console: ${message.text()}`); });
    const shot = name => page.screenshot({ path: path.join(out, `${name}-${profile}.png`), fullPage: true });
    const relecture = () => verifierCorrections(page, BASE, (ok, label) => check(ok, profile + ' ' + label),
      name => page.screenshot({path: path.join(out, `${name}-${profile}.png`)}));
    if (args.includes('--corrections')) {
      await relecture();
      await context.close();
      continue;
    }
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    // Texte de chaque bouton visible contre son propre fond (couleurs pleines) : au moins 4,5:1.
    const buttons = (where) => page.evaluate(() => {
      const rgb = value => (value.match(/[\d.]+/g) || []).map(Number);
      const lum = ([r, g, b]) => [r, g, b].map(c => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }).reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
      return [...document.querySelectorAll('.btn, .record-start, .record-stop')].filter(el => el.offsetParent && el.textContent.trim()).map(el => {
        const style = getComputedStyle(el), fg = rgb(style.color), bg = rgb(style.backgroundColor);
        if (bg.length === 4 && bg[3] === 0) return null;
        const a = lum(fg), b = lum(bg);
        return { label: el.textContent.trim().slice(0, 30), ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) };
      }).filter(item => item && item.ratio < 4.5);
    }).then(bad => check(!bad.length, `${profile} boutons lisibles : ${where}`, bad.map(item => `${item.label} ${item.ratio.toFixed(2)}`).join(', ')));

    // Premier lancement : les conditions, rien de coché d'avance.
    await page.goto(`${BASE}/?scenario=`); await page.waitForSelector('#conditions[open]');
    check(await page.locator('#conditions input:checked').count() === 0, `${profile} conditions sans case cochée d’avance`);
    await shot('00-conditions');
    await page.click('#conditions-yes');
    // Puis la présentation : pourquoi les modèles, pourquoi les autorisations, avec les vraies tailles.
    await page.waitForSelector('#presentation[open]');
    const step = async () => page.evaluate(() => ({ kicker: document.querySelector('#presentation-step').textContent, text: document.querySelector('#presentation-body').textContent, focus: document.activeElement?.id }));
    let seen = await step();
    check(seen.kicker.endsWith('1 sur 3') && seen.focus === 'presentation-title' && /deux choses/.test(seen.text), `${profile} présentation : premier écran, focus sur son titre`);
    await page.waitForTimeout(300);
    await shot('00b-presentation-1');
    await page.click('#presentation-next'); seen = await step();
    check(/propose Précis \(574 Mo\)/.test(seen.text) && /puce graphique/.test(seen.text) && /34,3 Mo/.test(seen.text) && /0,9 Mo/.test(seen.text) && /Modèles sur cet ordinateur : Rapide/.test(seen.text), `${profile} présentation : chaque téléchargement, sa taille et sa raison`);
    await page.waitForTimeout(300);
    await shot('00c-presentation-2');
    await page.click('#presentation-next'); seen = await step();
    check(/Autorisez l’audio du système/.test(seen.text) && (await page.textContent('#presentation-next')) === 'Commencer', `${profile} présentation : les autorisations du système, puis Commencer`);
    await buttons('présentation');
    await page.waitForTimeout(300);
    await shot('00d-presentation-3');
    await page.click('#presentation-next');
    await page.waitForSelector('#ribbon');
    check(!(await page.locator('#presentation[open]').count()) && await page.evaluate(() => localStorage.getItem('presentation') === '1'), `${profile} présentation vue une fois, puis fermée`);
    check(await page.evaluate(() => document.activeElement?.tagName === 'H1'), `${profile} focus sur le titre après les conditions`);
    check(await page.locator('button[data-image], #image-sources, #source-grid').count() === 0, `${profile} le son seul est le choix par défaut`);
    check((await page.textContent('.consent')).includes('l’accord de l’enseignant'), `${profile} rappel du consentement près du bouton`);
    await buttons('studio');
    await shot('01-studio-son');

    await page.click('#start');
    await page.waitForSelector('.studio[data-state="enregistrement"]');
    check(await page.evaluate(() => document.activeElement?.id === 'stop'), `${profile} focus sur Arrêter après le départ`);
    await page.waitForTimeout(3200);
    const during = await page.evaluate(() => ({ ...window.__recette }));
    check(during.image === false && during.audio > 32000 && during.video > 0, `${profile} son seul : WebM audio et WAV écrits (${during.video} o / ${during.audio} o)`);
    check(during.pistes === 2 * during.audio && during.micro?.demande, `${profile} ordinateur et micro : deux pistes alignées sur le mélange, mode d’annulation d’écho relevé`, `${during.pistes} o de pistes pour ${during.audio} o de mélange`);
    check(await page.evaluate(() => { const c = document.querySelector('#ribbon'); return c.width > 0 && c.getContext('2d').getImageData(c.width - 8, c.height / 2, 1, 1).data[3] > 0; }), `${profile} le ruban se remplit à droite`);
    check(!(await overflow()), `${profile} aucun débordement pendant l’enregistrement`);
    await shot('02-enregistrement-son');
    await page.click('#pause'); await page.waitForTimeout(300);
    const paused = await page.evaluate(() => window.__recette.audio); await page.waitForTimeout(1500);
    check(await page.evaluate(() => window.__recette.audio) - paused <= 16000, `${profile} rien d’écrit pendant la pause`);
    await page.evaluate(() => window.__commande('reprendre')); await page.waitForTimeout(400);
    check((await page.textContent('#state-chip')) === 'Enregistrement en cours', `${profile} reprise depuis le témoin système`);
    await page.click('[data-route="enregistrements"]'); await page.waitForTimeout(1300);
    check(await page.isVisible('#live') && /Enregistrement \d\d:\d\d/.test(await page.textContent('#live')), `${profile} témoin visible dans l’en-tête hors du studio`);
    await page.click('#live'); await page.waitForSelector('.studio[data-state="enregistrement"]');
    await page.click('#stop');
    await page.waitForURL(/termine$/);
    await page.waitForSelector('#cancel-transcription');
    check(await page.locator('#count-ordinateur, #count-micro, #transcribe').count() === 0 && await page.evaluate(()=>window.__recette.transcriptions.length===1), `${profile} départ automatique après la prise, sans question`);
    await shot('02b-transcription-automatique');
    await page.click('#cancel-transcription'); await page.waitForSelector('#transcribe');
    check(await page.isVisible('#play'), `${profile} arrêt volontaire, son conservé et relance proposée`);
    await page.click('#transcribe'); await page.waitForSelector('#segments li');
    await shot('03-texte-pret');
    const beforeVoices=await page.locator('#segments .reading').allTextContents();
    await page.click('.record-voices > summary');
    await page.click('.voice-count > summary');
    await page.selectOption('#count-ordinateur','2');await page.selectOption('#count-micro','1');
    await shot('02c-nombre-de-personnes');
    await page.click('#recount');
    await page.waitForSelector('#cancel-transcription');await page.waitForSelector('#segments li');
    check(await page.evaluate(()=>{const o=window.__recette.transcriptions.at(-1).options;return o.voix_seules && o.counts.ordinateur===2 && o.solo;}), `${profile} le nombre corrigé relance seulement le repérage des voix`);
    check(JSON.stringify(beforeVoices)===JSON.stringify(await page.locator('#segments .reading').allTextContents()), `${profile} paroles conservées après correction du nombre`);
    check(await page.isVisible('#player-ribbon') && await page.locator('#video').evaluate(video => video.offsetWidth <= 1), `${profile} lecteur sans image : le ruban remplace l’écran noir`);
    check(/gardé pour une nouvelle transcription/.test(await page.textContent('.files')) && !/deux sons gardés séparés/.test(await page.textContent('.files')) && /Retrait de l’écho au micro : active/.test(await page.textContent('.files')), `${profile} fichiers : son de travail retiré après le texte, annulation d’écho dite`);
    await buttons('enregistrement');
    const voix = await page.locator('#segments .speaker').allTextContents();
    check(voix.join('|') === 'Ordinateur 1|Non attribué|Ordinateur 1', `${profile} locuteurs : un nom à chaque prise de parole`, voix.join('|'));
    const timedWord=page.locator('.timed-word').nth(3), startAt=Number(await timedWord.getAttribute('data-seek'));
    await timedWord.click(); await page.waitForFunction(t=>{const player=document.querySelector('#video');return player && !player.paused && Math.abs(player.currentTime-t)<1;},startAt);
    check(true,`${profile} le clic écoute depuis le mot choisi`);
    const passage=page.locator('.passage').first(), original=await passage.innerText();
    await passage.dblclick();await page.locator('.passage textarea').fill('Phrase corrigée en séance.');
    await shot('03c-corriger');await page.click('#find');
    await page.waitForFunction(()=>document.querySelector('.passage')?.textContent==='Phrase corrigée en séance.');
    await page.click('[data-text-history=undo]');await page.waitForFunction(t=>document.querySelector('.passage')?.textContent===t,original);
    check(true,`${profile} double-clic pour corriger, clic ailleurs pour valider, annulation`);
    await page.click('.record-voices > summary');await page.uncheck('[data-show-unassigned]');
    await page.waitForFunction(()=>!document.querySelector('#segments').textContent.includes('Excusez-moi'));
    await page.click('#export-srt');await page.waitForFunction(()=>window.__recette.exports?.at(-1)?.format==='srt');
    check(!/Excusez-moi|Non attribué/.test(await page.evaluate(()=>window.__recette.exports.at(-1).texte)),`${profile} « Non attribué » masqué dans la lecture et les sous-titres`);
    await page.check('[data-show-unassigned]');await page.waitForFunction(()=>document.querySelector('#segments').textContent.includes('Excusez-moi'));
    check(await page.locator('#segments .speaker').allTextContents().then(x=>x.includes('Non attribué')),`${profile} passages sans nom à nouveau visibles`);
    await page.evaluate(()=>{window.__recette.exports=[];});await page.click('#name-speakers');
    await page.fill('#voice-name-o1', 'Professeure');
    await shot('03a-voix-a-nommer');
    await page.click('.speaker-editor [data-names] [type=submit]');
    await page.waitForFunction(() => document.querySelector('#segments .speaker')?.textContent === 'Professeure');
    check((await page.locator('#segments .speaker').allTextContents()).join('|') === 'Professeure|Non attribué|Professeure', `${profile} voix renommée partout dans le texte`);
    await page.fill('#voice-name-m1', 'Professeure');await page.click('.speaker-editor [data-names] [type=submit]');
    await page.waitForFunction(()=>document.querySelectorAll('#segments .speaker').length===3);
    check(await page.locator('.speaker-editor input[name]').count()===2,`${profile} homonymes conservés`);
    await page.locator('[data-merge]').locator('..').locator('summary').click();await page.selectOption('#voice-from','m1');await page.selectOption('#voice-target','o1');await page.locator('[data-merge] input[type=checkbox]').check();await page.click('[data-merge] [type=submit]');
    await page.waitForFunction(()=>document.querySelectorAll('.speaker-editor input[name]').length===1);check(await page.locator('#segments .speaker').count()===1,`${profile} regroupement explicite affiché`);
    await page.click('.speaker-editor [data-undo]');await page.waitForFunction(()=>document.querySelectorAll('.speaker-editor input[name]').length===2);check(await page.locator('#segments .speaker').count()===3,`${profile} regroupement annulé, identités retrouvées`);

    await page.click('.speaker-editor [data-close]');
    await page.click('#copy');
    check(await page.evaluate(() => window.__recette.copies.length) === 1, `${profile} texte copié avec les voix`);
    await page.evaluate(() => { window.__recette.copies = []; });
    await shot('03b-voix-nommees');

    await page.click('[data-vue="anonyme"]');
    const masked = await page.evaluate(() => ({ marks: document.querySelectorAll('#segments mark.masque').length, text: document.querySelector('#segments').textContent }));
    check(masked.marks >= 4 && masked.text.includes('[PERSONNE 1]') && !/Kowalski|Thomas|06 12/.test(masked.text) && /Parkinson/.test(masked.text), `${profile} texte anonymisé : noms et coordonnées masqués, maladie gardée`, `${masked.marks} masques`);
    check(!/Professeure/.test(masked.text) && /Ordinateur 1/.test(masked.text), `${profile} version anonymisée : jamais le nom donné à une voix`);
    await page.click('#copy'); await page.click('#export');await page.waitForFunction(()=>window.__recette.exports?.at(-1)?.format==='txt');await page.click('#export-srt');await page.waitForFunction(()=>window.__recette.exports?.at(-1)?.format==='srt');
    const anonymous = await page.evaluate(() => ({ copies: window.__recette.copies.length, exports: window.__recette.exports }));
    check(anonymous.exports?.every(item => !/Professeure/.test(item.texte)) && /Ordinateur 1 : /.test(anonymous.exports?.[0]?.texte || ''), `${profile} exports anonymisés : voix sous leur nom générique`);
    check(anonymous.copies === 1 && anonymous.exports?.[0]?.anonyme && anonymous.exports[0].format === 'txt' && /^Texte anonymisé automatiquement\n/.test(anonymous.exports[0].texte) && !/Enregistrement du/.test(anonymous.exports[0].texte), `${profile} export anonymisé sans le titre de l’enregistrement`);
    const srt = anonymous.exports?.[1];
    check(srt?.format === 'srt' && srt.anonyme && /^1\n00:00:00,500 --> 00:00:09,000\n/.test(srt.texte) && !/Kowalski/.test(srt.texte), `${profile} sous-titres SRT anonymisés, horaires au millième`);
    await page.click('#export-word');await page.waitForFunction(()=>window.__recette.exports?.at(-1)?.format==='docx');
    const word = await page.evaluate(() => window.__recette.exports.at(-1));
    check(word?.format === 'docx' && word.anonyme && word.zip && word.octets > 2000, `${profile} document Word anonymisé exporté`, `${word?.octets} o`);
    // Constat G01 (10 décembre 2026) : le menu « … » de la page n'exporte que la version affichée.
    await page.click('#record-more');
    const menuAnon = await page.evaluate(() => [...document.querySelectorAll('#context-menu [role="menuitem"]')].map(b => b.textContent).filter(t => /^Exporter/.test(t)));
    check(menuAnon.length === 2 && menuAnon.every(t => /anonymisé/.test(t)), `${profile} menu « … » en vue anonymisée : exports anonymisés seulement`, menuAnon.join(' | '));
    await page.click(`#context-menu [role="menuitem"]:text-is("Exporter le texte anonymisé (Word)…")`);
    await page.waitForFunction(n => window.__recette.exports.length > n, anonymous.exports.length + 1);
    const menuWord = await page.evaluate(() => window.__recette.exports.at(-1));
    check(menuWord?.format === 'docx' && menuWord.anonyme === true, `${profile} Word du menu « … » anonymisé comme l’écran`);
    await page.click('.mapping summary');
    await shot('04-texte-anonymise');

    // Déposer un fichier : un WAV lu tel quel, un WEBM converti en WAV 16 kHz.
    await page.goto(`${BASE}/?scenario=#/fichier`); await page.waitForSelector('#dropzone');
    await shot('06-deposer');
    const beforeWav = await page.evaluate(() => window.__recette.audio);
    const previousJobs = await page.evaluate(() => window.__recette.transcriptions?.length || 0);
    await page.setInputFiles('#file-input', { name: 'Interview fictive.wav', mimeType: 'audio/wav', buffer: fs.readFileSync(fixture) });
    await page.waitForURL(/termine$/, { timeout: 30000 });
    await page.waitForSelector('#cancel-transcription');
    check(await page.evaluate(()=>window.__recette.transcriptions.length) === previousJobs+1 && !(await page.locator('#count-voix').count()), `${profile} dépôt transcrit automatiquement sans question préalable`);
    const wavSeconds = (await page.evaluate(() => window.__recette.audio) - beforeWav) / 32000;
    check((await page.textContent('.arrival')).includes('Fichier rangé') && wavSeconds > 190, `${profile} WAV déposé, relu par l’app et préparé en entier`, `${wavSeconds.toFixed(1)} s`);
    // Le WAV est rangé compressé : un Ogg Opus que Chromium relit, de la même durée, dix fois plus léger.
    const copy = await page.evaluate(async () => {
      const parts = window.__recette.copie || [], bytes = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
      let at = 0; for (const part of parts) { bytes.set(part, at); at += part.length; }
      const text = new TextDecoder('latin1').decode(bytes.slice(0, 200));
      let last = 0; for (let i = bytes.length - 27; i >= 0; i -= 1) if (bytes[i] === 0x4f && bytes[i + 1] === 0x67 && bytes[i + 2] === 0x67 && bytes[i + 3] === 0x53) { last = i; break; }
      let seconds = 0;
      try { seconds = (await new OfflineAudioContext(1, 1, 48000).decodeAudioData(bytes.buffer.slice(0))).duration; } catch {}
      return { complete: window.__recette.copieComplete, octets: bytes.length, ogg: text.startsWith('OggS') && text.includes('OpusHead') && text.includes('OpusTags'), fin: bytes[last + 5] === 4, seconds };
    });
    check(copy.complete && copy.ogg && copy.fin && Math.abs(copy.seconds - wavSeconds) < 0.1 && copy.octets < wavSeconds * 32000 / 8, `${profile} WAV rangé en Ogg Opus relisible, même durée, au moins huit fois plus léger`, `${(copy.octets / 1024).toFixed(0)} ko pour ${copy.seconds.toFixed(2)} s`);
    await page.waitForSelector('#segments li');
    await page.click('.record-voices > summary');await page.click('.voice-count > summary');
    check(await page.inputValue('#count-voix')==='0' && !(await page.locator('#count-ordinateur').count()),`${profile} nombre du fichier deviné et modifiable après lecture`);
    await page.click('[data-route=modeles]');await page.waitForSelector('[data-model=rapide] .model-speed');
    check(/environ 12 min/.test(await page.innerText('[data-model=rapide] .model-speed')) && /Pas encore mesuré/.test(await page.innerText('[data-model=leger] .model-speed')), `${profile} mesure affichée pour le seul modèle utilisé`);
    await shot('10b-mesure');
    if (webm) {
      await page.goto(`${BASE}/?scenario=#/fichier`); await page.waitForSelector('#dropzone');
      const before = await page.evaluate(() => window.__recette.audio);
      // Dépôt pendant une transcription : « En attente », puis « En préparation » dès que la préparation avance.
      await page.evaluate(() => {
        const api = window.transcrire, real = api.commencerConversion;
        let wait = null;
        api.surAttenteConversion = fn => { wait = fn; return () => { wait = null; }; };
        api.commencerConversion = async (...args) => { wait?.({ id: args[0] }); await new Promise(resolve => setTimeout(resolve, 400)); return real(...args); };
        window.__vus = [];
        new MutationObserver(() => {
          const kicker = document.querySelector('#import-state .kicker'), bar = document.querySelector('#import-state progress');
          if (kicker && bar) window.__vus.push(`${kicker.textContent}|${bar.value}`);
        }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
      });
      await page.setInputFiles('#file-input', { name: 'Visio fictive.webm', mimeType: 'video/webm', buffer: fs.readFileSync(webm) });
      await page.waitForSelector('#import-state progress');
      await shot('07-conversion');
      await page.waitForURL(/termine$/, { timeout: 30000 });
      const vus = await page.evaluate(() => window.__vus.map(line => { const [kicker, value] = line.split('|'); return { attente: kicker.startsWith('En attente'), avance: Number(value) > 0 }; }));
      check(vus.some(v => v.attente) && vus.some(v => !v.attente && v.avance) && !vus.some(v => v.attente && v.avance), `${profile} dépôt en attente : le surtitre passe à « En préparation » quand la préparation avance`);
      const written = await page.evaluate(() => window.__recette.audio) - before;
      check(written > 28 * 32000 && written < 32 * 32000, `${profile} WEBM converti en WAV 16 kHz (30 s attendues)`, `${(written / 32000).toFixed(1)} s`);
    }

    const cours = encodeURIComponent('2026-10-28 10h02 — Cours d’épidémiologie, séance 4');
    await page.goto(`${BASE}/?scenario=lecture&conditions=lues#/enregistrement/${cours}`);
    await page.waitForSelector('#segments .reading');await page.waitForFunction(()=>document.querySelector('#video').readyState>=1);
    const widths=await page.locator('#segments .turn-body').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().width));
    check(widths.length===3 && Math.min(...widths)>230 && Math.max(...widths)-Math.min(...widths)<2, `${profile} « Non attribué » occupe la même largeur de lecture que les voix nommées`);
    await shot('03d-lecture-du-cours');

    // Mes enregistrements : chercher dans les textes, filtrer, renommer, sélectionner.
    await page.goto(`${BASE}/?scenario=#/enregistrements`); await page.waitForSelector('.record');
    const all = await page.locator('.record').count();
    await page.fill('#search', 'parkinson'); await page.waitForTimeout(500);
    check(await page.locator('.record-extract').count() >= 1, `${profile} recherche dans les textes avec extrait`);
    await page.fill('#search', ''); await page.waitForTimeout(400);
    await page.click('[data-filtre="atranscrire"]');
    check(await page.locator('.record').count() < all, `${profile} filtre « À transcrire »`);
    await page.click('[data-filtre="tous"]');
    await buttons('liste');
    await shot('08-liste');
    await page.locator('.record .more').first().click(); await page.waitForSelector('#context-menu:not([hidden])');
    await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter');
    await page.waitForSelector('#prompt[open]');
    await page.fill('#prompt-input', 'Séance renommée'); await page.keyboard.press('Enter');
    await page.waitForTimeout(400);
    check((await page.textContent('#records')).includes('Séance renommée'), `${profile} renommer depuis le menu`);
    await page.click('#select');
    await page.locator('.record-check input').nth(0).check(); await page.locator('.record-check input').nth(1).check();
    check((await page.textContent('#selection-count')) === '2 sélectionnés', `${profile} sélection de deux enregistrements`);
    await shot('09-selection');
    await page.click('#selection-trash'); await page.waitForSelector('#confirm[open]');
    check(await page.evaluate(() => document.activeElement?.id === 'confirm-no'), `${profile} Annuler a le focus dans la confirmation`);
    await page.click('#confirm-yes'); await page.waitForTimeout(400);
    check(await page.locator('.record').count() === all - 2, `${profile} deux enregistrements à la corbeille`);
    check(!(await overflow()), `${profile} aucun débordement dans la liste`);

    // La transcription : cet ordinateur, le conseil, le téléchargement.
    await page.goto(`${BASE}/?scenario=vad-ecarte#/modeles`); await page.waitForSelector('[data-complements]');
    check(/détection de la parole manque/.test(await page.textContent('.alert.warn')) && (await page.locator('[data-complements]').boundingBox()).height >= 44, `${profile} détection de la parole écartée : dit, et bouton pour la retélécharger`);
    await page.goto(`${BASE}/?scenario=sans-locuteurs#/modeles`); await page.waitForSelector('[data-complements]');
    check(/repérage des voix n’est pas installé/.test(await page.textContent('.alert.warn')) && /34,3 Mo/.test(await page.textContent('[data-complements]')), `${profile} repérage des locuteurs absent : dit, avec sa taille`);
    await buttons('détection écartée');
    await shot('09-detection-ecartee');
    await page.goto(`${BASE}/?scenario=sans-modele#/modeles`); await page.waitForSelector('[data-download]');
    check(await page.isVisible('.computer') && (await page.textContent('.advice')).includes('Précis'), `${profile} mémoire, processeur, carte graphique et conseil affichés`);
    check((await page.locator('[data-model]').evaluateAll(nodes=>nodes.map(el=>el.dataset.model))).join(',')==='precis,rapide,leger' && (await page.locator('.model-speed').allTextContents()).every(t=>t.includes('Pas encore mesuré')), `${profile} trois modèles en ordre de fidélité et aucun temps inventé`);
    await buttons('modèles');
    await shot('10-modeles');
    await page.click('[data-download="rapide"]');
    await page.waitForSelector('[data-model="rapide"] .chip', { timeout: 8000 });
    await page.click('[data-download="leger"]');await page.waitForSelector('[data-model="leger"] .chip');await page.check('[name=default-model][value="leger"]');
    await page.waitForFunction(async()=> (await window.transcrire.modeles()).choix === 'leger');
    check(await page.locator('[data-model="rapide"] [name="default-model"]').count() === 1, `${profile} modèle installé puis choisissable`);
    // PC où le processeur calcule seul (décision du 9 décembre) : Précis n'est pas proposé ; installé, il ne sert plus.
    await page.goto(`${BASE}/?scenario=pc#/modeles`); await page.waitForSelector('[data-download]');
    check((await page.locator('[data-model]').evaluateAll(nodes=>nodes.map(el=>el.dataset.model))).join(',')==='rapide,leger'
      && (await page.textContent('.advice')).includes('Rapide') && await page.locator('[data-download="rapide"].btn-primary').count() === 1, `${profile} PC sans carte utilisée : Précis absent, Rapide proposé en premier`);
    await page.goto(`${BASE}/?scenario=pc-precis#/modeles`); await page.waitForSelector('[data-model="precis"] [data-remove]');
    check(await page.locator('[data-model="precis"] [name="default-model"]').count() === 0 && /trop lent/.test(await page.textContent('[data-model="precis"]'))
      && await page.isChecked('[data-model="leger"] [name="default-model"]'), `${profile} PC avec Précis installé : seulement « Retirer », Léger utilisé par défaut`);
    check(!(await overflow()), `${profile} PC : aucun débordement`);
    await shot('10b-modeles-pc-precis');

    // Rien d'installé : le bandeau le dit sur chaque page de travail, l'onglet Transcription porte un repère.
    await page.goto(`${BASE}/?scenario=sans-modele&page=bandeau#/enregistrements`); await page.waitForSelector("#setup:not([hidden])");
    check(/Aucun modèle de transcription n’est installé/.test(await page.textContent('#setup')) && /Tout installer \(/.test(await page.textContent('#setup-install'))
      && await page.locator('.header-link[data-manque]').count() === 1 && (await page.getAttribute('.header-link[data-route="modeles"]', 'aria-label')) === 'Réglages, modèle à installer', `${profile} sans modèle : bandeau, bouton et repère sur l’onglet`);
    check(!(await overflow()), `${profile} aucun débordement avec le bandeau`);
    await buttons('bandeau');
    await shot('15-bandeau-sans-modele');
    await page.click('#setup-install');
    await page.waitForURL(/#\/modeles$/);
    await page.waitForSelector('[data-model="precis"] .chip', { timeout: 8000 });
    await page.click('[data-route="enregistrer"]'); await page.waitForTimeout(400);
    check(await page.locator('#setup').isHidden() && await page.locator('.header-link[data-manque]').count() === 0, `${profile} tout installé d’un clic : le bandeau et le repère disparaissent`);
    await page.goto(`${BASE}/?scenario=sans-locuteurs#/enregistrer`); await page.waitForSelector('#setup:not([hidden])');
    check(/repérage des voix n’est pas installé/.test(await page.textContent('#setup')) && /34,3 Mo/.test(await page.textContent('#setup-install')), `${profile} repérage des locuteurs absent : dit sur le studio, avec sa taille`);
    // Première ouverture sans modèle : l'onglet est montré, « Tout installer » est l'action principale.
    await page.evaluate(() => localStorage.removeItem('presentation'));
    await page.goto(`${BASE}/?scenario=sans-modele#/enregistrer`); await page.waitForSelector('#presentation[open]');
    await page.click('#presentation-next'); await page.waitForTimeout(300);
    check(await page.isVisible('#presentation-models') && /Tout installer \(/.test(await page.textContent('#presentation-models')) && (await page.textContent('#presentation-next')) === 'Plus tard'
      && (await page.textContent('.presentation-tabs .here')) === 'Réglages' && /garde vos enregistrements mais ne peut pas en écrire le texte/.test(await page.textContent('#presentation-body')), `${profile} présentation sans modèle : l’onglet désigné, Tout installer en premier`);
    await buttons('présentation sans modèle');
    await shot('00e-presentation-installer');
    await page.click('#presentation-models');
    await page.waitForURL(/#\/modeles$/);
    check(await page.locator('.header-link.attention').count() === 1, `${profile} après Tout installer : page Transcription, onglet signalé`);
    await page.waitForFunction(() => !document.querySelector('.header-link[data-manque]') && !document.querySelector('.header-link.attention'), null, { timeout: 9000 });

    // Fichier déposé dont la préparation a été interrompue : pas de transcription impossible proposée.
    await page.goto(`${BASE}/?scenario=#/enregistrement/${encodeURIComponent('2026-09-02 11h00 — Mémo interrompu')}`); await page.waitForSelector('#transcript-body');
    check(await page.locator('#transcribe').count() === 0 && await page.locator('#transcript-body a[href="#/fichier"]').count() === 1, `${profile} fichier interrompu : redéposer plutôt que transcrire`);

    // Pages d'information.
    await page.goto(`${BASE}/?scenario=#/a-propos`); await page.waitForSelector('.offer');
    check(await page.locator('a[href="https://www.expectpatient.com/"]').count() >= 1, `${profile} page ExpectPatient avec le lien du site`);
    check((await page.textContent('#version')).includes('0.3.0') && await page.locator('#version a[href="https://github.com/NicolasNaiditch/expect-transcription/releases/latest"][target="_blank"]').count() === 1, `${profile} version installée et lien vers les versions publiées`);
    await page.click('footer a[href="#/a-propos/suggestions"]'); await page.waitForTimeout(400);
    check(await page.evaluate(() => Boolean(document.activeElement?.closest('#suggestions'))) && (await page.textContent('#suggestions')).includes('nicolas.naiditch@expectpatient.com'), `${profile} « Une suggestion ? » mène à l’adresse`);
    await page.click('#write-contact');
    check(await page.evaluate(() => window.__recette.etats.includes('ecrire')), `${profile} « Écrire un courriel » passe par l’app`);
    await page.click('#copy-contact');
    check((await page.textContent('#notice')).includes('nicolas.naiditch@expectpatient.com'), `${profile} adresse copiée`);
    await buttons('page ExpectPatient');
    await shot('11b-suggestions');
    check(!(await overflow()), `${profile} aucun débordement page ExpectPatient`);
    await shot('11-a-propos');
    await page.goto(`${BASE}/?scenario=#/mentions/enregistrer`); await page.waitForSelector('.legal');
    check(await page.evaluate(() => document.activeElement?.closest('#enregistrer') !== null), `${profile} le lien « Ce que dit la loi » mène à la bonne rubrique`);
    check(!(await overflow()), `${profile} aucun débordement mentions légales`);
    await shot('12-mentions');

    await page.goto(`${BASE}/?scenario=son-muet`); await page.waitForSelector('#ribbon');
    await page.click('#start'); await page.waitForSelector('.studio[data-state="enregistrement"]');
    await page.waitForTimeout(600);
    check((await page.textContent('#alerts')).includes('n’est pas autorisé'), `${profile} piste muette signalée comme autorisation manquante`);
    check(await page.textContent('#frame-caption') === 'Gardé : votre micro.' && await page.textContent('#studio-kicker') === 'Votre micro', `${profile} son de l’ordinateur refusé : le studio dit que seul le micro est gardé`);
    await shot('14-alerte-son-muet');
    // « Arrêter l’enregistrement » du témoin, pendant qu'une autre page est ouverte.
    await page.evaluate(() => { location.hash = '#/enregistrements'; }); await page.waitForSelector('.record');
    await page.evaluate(() => window.__commande('arreter'));
    check(await page.waitForURL(/termine$/, { timeout: 5000 }).then(() => true, () => false), `${profile} arrêt depuis le témoin hors de la page Enregistrer : le fichier est fermé`);
    await page.evaluate(() => { location.hash = '#/enregistrer'; }); await page.waitForSelector('#start');
    check(await page.getAttribute('.studio', 'data-state') === 'repos', `${profile} après cet arrêt, le studio est prêt pour un nouvel enregistrement`);
    // Constat G02 (10 décembre 2026) : une source perdue est nommée, la dernière perdue arrête la prise et la garde.
    await page.goto(`${BASE}/?scenario=#/enregistrer`); await page.waitForSelector('#start');
    await page.check('#system-audio'); await page.check('#micro');
    await page.click('#start'); await page.waitForSelector('.studio[data-state="enregistrement"]');
    const endTrack = name => page.evaluate(n => { const [, t] = window.__recette.sourcesSynthetiques.filter(([k]) => k === n).at(-1); t.stop(); t.dispatchEvent(new Event('ended')); }, name);
    await endTrack('ordinateur'); await page.waitForTimeout(300);
    const oneLeft = await page.textContent('#alerts');
    check(/Le son de l’ordinateur s’est arrêté\. L’enregistrement continue avec le micro\./.test(oneLeft) && await page.getAttribute('.studio', 'data-state') === 'enregistrement', `${profile} une source perdue : l’alerte nomme celle qui continue`);
    await endTrack('micro');
    const stopped = await page.waitForURL(/termine$/, { timeout: 5000 }).then(() => true, () => false);
    await page.waitForSelector('.arrival');
    const arrival = await page.textContent('.arrival');
    check(stopped && /c’était la seule source de son : l’enregistrement s’est arrêté/.test(arrival) && /Enregistrement conservé/.test(arrival), `${profile} dernière source perdue : prise arrêtée, gardée, raison écrite à l’arrivée`);
    await shot('14b-derniere-source-perdue');
    await page.goto(`${BASE}/?scenario=synchro#/enregistrements`); await page.waitForSelector('.record');
    check((await page.textContent('.page-head')).includes('synchronisé avec OneDrive'), `${profile} Documents synchronisé : l’avertissement est affiché`);
    await page.goto(`${BASE}/?scenario=vide#/enregistrements`); await page.waitForSelector('.empty');
    await shot('13-liste-vide');
    check(!(await overflow()), `${profile} aucun débordement liste vide`);
    await lectureSuivie(page, profile, check, shot, overflow);
    await relecture();
    await context.close();
  }
  await browser.close(); server.close();
  const report = { portee: 'Interface d’Expect Transcription dans Chromium, API et capture simulées ; aucune preuve Electron, matérielle ou moteur.', checks, errors, passed: checks.filter(item => item.ok).length, total: checks.length };
  fs.writeFileSync(path.join(out, 'recette.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(`${report.passed}/${report.total} vérifications, ${errors.length} erreurs JS → ${out}`);
  process.exit(report.passed === report.total && !errors.length ? 0 : 1);
}
