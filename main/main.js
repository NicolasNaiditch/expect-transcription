// Expect Transcription enregistre le son ou prépare un fichier, puis le transcrit sur cet ordinateur. Aucun compte, aucun envoi
// d'enregistrement ; seul le téléchargement explicite d'un modèle utilise le réseau.
const fs = require('node:fs');
const path = require('node:path');
const { Readable } = require('node:stream');
const { app, BrowserWindow, dialog, ipcMain, Notification, powerSaveBlocker, protocol, session, shell } = require('electron');
const library = require('./library');
const recorder = require('./recorder');
const models = require('./models');
const transcriber = require('./transcriber');
const diarizer = require('./diarizer');
const speakerEdits = require('./speaker-edits');
const { TranscriptionQueue } = require('./transcription-queue');
const { analyse } = require('./transcription-pipeline');
const capture = require('./capture');
const indicator = require('./indicator');

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } },
  { scheme: 'media', privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true } }
]);
const ORIGIN = 'app://transcrire';
// L'origine d'un schéma maison n'est pas calculée par URL (« null ») : on compare protocole et hôte.
const fromOrigin = value => { try { const url = new URL(value); return url.protocol === 'app:' && url.host === 'transcrire'; } catch { return false; } };
const RENDERER = path.join(__dirname, '..', 'renderer');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json' };
// Développement seulement : données isolées et page d'ouverture, pour essayer l'app sans toucher
// au dossier Documents ni ouvrir le studio (qui demande l'accès à l'écran). Ignoré dans le paquet.
const DEV_DATA = !app.isPackaged && process.env.TRANSCRIRE_DONNEES;
const DEV_PAGE = !app.isPackaged && /^[a-z]+$/.test(process.env.TRANSCRIRE_PAGE || '') ? process.env.TRANSCRIRE_PAGE : '';
if (DEV_DATA) {
  app.setPath('documents', path.join(DEV_DATA, 'Documents'));
  app.setPath('userData', path.join(DEV_DATA, 'Application Support'));
}
// Une seule instance : la seconde s'arrête net, sans toucher à la bibliothèque de la première.
const primary = app.requestSingleInstanceLock();
if (!primary) app.exit(0);
// Windows : sans l'identifiant des raccourcis posés par l'installeur, les notifications ne s'affichent pas et l'app
// épinglée s'ouvre dans un second bouton de la barre des tâches.
if (process.platform === 'win32') app.setAppUserModelId('fr.expectpatient.transcription');

let window = null;
let recordingId = null;
let convertingId = null;
// Préparation d'un fichier déposé dont une écriture a été refusée (disque plein) : elle ne sera pas finalisée.
let conversionFailed = null;
const IMPORT_FAILED = 'Le disque a refusé une partie du son : déposez de nouveau le fichier.';
let processingId = null;
let quitting = false;
let hiddenWorkSaid = false;
// Seules ces pages s'ouvrent, dans le navigateur de l'ordinateur ; le courriel des suggestions est
// construit ici, jamais repris de l'interface.
const RELEASES = 'https://github.com/NicolasNaiditch/expect-transcription/releases/latest';
const EXTERNAL = new Set(['https://www.expectpatient.com/', 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000042193566', RELEASES]);
const CONTACT = 'nicolas.naiditch@expectpatient.com';
const SYSTEMS = { darwin: 'Mac', win32: 'Windows', linux: 'Linux' };

function send(channel, value) {
  if (window && !window.isDestroyed()) window.webContents.send(channel, value);
}

function show() {
  if (!window) return;
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}

// L'interface est servie depuis le paquet, sous une origine stable et sécurisée (modules et AudioWorklet).
function serveApp(request) {
  const url = new URL(request.url);
  let file;
  try { file = path.normalize(path.join(RENDERER, decodeURIComponent(url.pathname))); } catch { return new Response(null, { status: 400 }); }
  if (url.hostname !== 'transcrire' || !file.startsWith(RENDERER + path.sep) || !fs.existsSync(file) || !TYPES[path.extname(file)]) {
    return new Response(null, { status: 404 });
  }
  return new Response(fs.readFileSync(file), { headers: { 'Content-Type': TYPES[path.extname(file)], 'Content-Security-Policy': "frame-ancestors 'none'", 'X-Content-Type-Options': 'nosniff' } });
}

// Lecture des enregistrements par plages d'octets, limitée au dossier de la bibliothèque.
function serveMedia(request) {
  const url = new URL(request.url);
  let file, type;
  try {
    const [id, key] = url.pathname.slice(1).split('/').map(decodeURIComponent);
    if (url.hostname !== 'enregistrement' || !['video', 'audio', 'source'].includes(key)) throw new Error();
    file = library.file(id, key);
    if (!fs.existsSync(file)) throw new Error();
    type = key === 'video' ? 'video/webm' : key === 'audio' ? 'audio/wav' : library.IMPORTS[path.extname(file).toLowerCase()];
  } catch {
    return new Response(null, { status: 404 });
  }
  const total = fs.statSync(file).size;
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') || '');
  if (!range) {
    return new Response(Readable.toWeb(fs.createReadStream(file)), { status: 200, headers: { 'Content-Type': type, 'Content-Length': String(total), 'Accept-Ranges': 'bytes' } });
  }
  const start = range[1] ? Number(range[1]) : Math.max(0, total - Number(range[2]));
  const end = range[1] && range[2] ? Math.min(Number(range[2]), total - 1) : total - 1;
  if (start >= total || start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${total}` } });
  return new Response(Readable.toWeb(fs.createReadStream(file, { start, end })), {
    status: 206,
    headers: { 'Content-Type': type, 'Content-Length': String(end - start + 1), 'Content-Range': `bytes ${start}-${end}/${total}`, 'Accept-Ranges': 'bytes' }
  });
}

// Si l'interface tombe pendant une capture ou une préparation, les fichiers sont fermés et gardés,
// puis l'interface est rechargée : rien ne reste caché derrière le verrou d'instance unique.
function recover() {
  for (const id of [recordingId, convertingId].filter(Boolean)) {
    // Une préparation qui attendait la file n'a encore ouvert aucun fichier : sa fiche est quand même marquée.
    let result = null;
    try { result = recorder.finish(id); } catch {}
    try {
      library.update(id, id === recordingId
        ? { etat: 'interrompu', ...(result ? { duree_s: result.duree_s } : {}), note: 'L’interface s’est arrêtée pendant l’enregistrement. Le fichier conservé peut être relu et transcrit.' }
        : { etat: 'interrompu', note: 'La préparation du son a été interrompue. Déposez de nouveau le fichier pour la reprendre.' });
    } catch {}
  }
  recordingId = null;
  convertingId = null;
  updatePower(); queue.resume();
  indicator.update(window, null);
}

function createWindow() {
  window = new BrowserWindow({
    width: 1180, height: 820, minWidth: 380, minHeight: 560, title: 'Expect Transcription', show: false,
    backgroundColor: '#f6f7fa',
    webPreferences: { preload: path.join(__dirname, '..', 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false }
  });
  // Pas de fuite d'adresse réseau par WebRTC : l'app n'en a pas l'usage.
  window.webContents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp');
  window.once('ready-to-show', () => window.show());
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (EXTERNAL.has(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', (event, url) => { if (!url.startsWith(ORIGIN + '/')) event.preventDefault(); });
  window.webContents.on('render-process-gone', () => {
    recover();
    if (window && !window.isDestroyed()) window.webContents.reload();
  });
  // Pendant une capture, fermer la fenêtre la cache : l'enregistrement continue, le témoin reste visible.
  window.on('close', event => {
    if (!quitting && (recordingId || convertingId || processingId || transcriber.active())) {
      event.preventDefault();
      window.hide();
      // Pendant un enregistrement, le témoin reste visible ; pendant une transcription, rien ne le serait sans ce mot.
      if (!recordingId && !hiddenWorkSaid && Notification.isSupported()) {
        hiddenWorkSaid = true;
        const note = new Notification({ title: 'Expect Transcription', body: 'La transcription continue, fenêtre fermée. Vous serez prévenu quand le texte sera prêt ; pour revenir, rouvrez Expect Transcription.' });
        note.on('click', show);
        note.show();
      }
    }
  });
  window.on('closed', () => { window = null; });
  window.loadURL(`${ORIGIN}/index.html` + (DEV_PAGE ? `#/${DEV_PAGE}` : ''));
}

function guardSession() {
  const ses = session.defaultSession;
  // Le micro et la capture d'écran, pour l'interface de l'app seulement ; jamais la caméra.
  ses.setPermissionRequestHandler((contents, permission, callback, details) => {
    const audioOnly = permission !== 'media' || (details.mediaTypes || []).every(type => type === 'audio');
    callback(['media', 'display-capture'].includes(permission) && audioOnly && fromOrigin(details.requestingUrl || contents.getURL()));
  });
  ses.setPermissionCheckHandler((_contents, permission, origin, details) =>
    ['media', 'display-capture'].includes(permission) && !(permission === 'media' && details?.mediaType === 'video') && fromOrigin(origin));
  // L'interface ne charge que ce que sert l'app ; le téléchargement des modèles part du processus principal.
  ses.webRequest.onBeforeRequest((details, callback) => {
    const local = /^(app|media|data|blob|devtools):/.test(details.url);
    callback({ cancel: Boolean(details.webContentsId) && !local });
  });
  capture.install(ses);
}

// Chaque message doit venir de l'interface de l'app, jamais d'un autre cadre.
const fromApp = event => fromOrigin(event.senderFrame?.url || '');

function handle(channel, fn) {
  ipcMain.handle(channel, async (event, ...args) => {
    if (!fromApp(event)) return { ok: false, erreur: 'Origine refusée.' };
    try { return { ok: true, valeur: await fn(...args) }; } catch (error) { return { ok: false, erreur: error.message || String(error) }; }
  });
}

// Écriture au fil de l'eau : une erreur (disque plein) arrête proprement au lieu de faire tomber l'app.
// Pendant la préparation d'un fichier déposé, rien n'est « arrêté » : le premier refus est retenu, la suite du son
// est ignorée et la fin de préparation refuse un son amputé (audit du 11 décembre).
function listen(channel, fn) {
  ipcMain.on(channel, (event, ...args) => {
    if (!fromApp(event)) return;
    try { fn(...args); } catch (error) {
      if (channel.startsWith('conversion:')) {
        if (args[0] !== convertingId || conversionFailed === convertingId) return;
        conversionFailed = convertingId;
        send('alerte', (error.code === 'ENOSPC' ? 'Le disque est plein. ' : 'L’écriture du son a échoué. ') + IMPORT_FAILED);
        return;
      }
      send('alerte', error.code === 'ENOSPC' ? 'Le disque est plein : l’enregistrement est arrêté et ce qui a été reçu est conservé.' : 'L’écriture du fichier a échoué : l’enregistrement est arrêté et ce qui a été reçu est conservé.');
      send('commande', 'arreter');
    }
  });
}

let blocker = null;
function updatePower() {
  if (recordingId || processingId) {
    if (blocker === null) blocker = powerSaveBlocker.start('prevent-app-suspension');
  } else if (blocker !== null) {
    powerSaveBlocker.stop(blocker);
    blocker = null;
  }
}

async function runTranscription(id, modele, options, checkCancelled) {
  const counts = {};
  for (const side of ['ordinateur', 'micro', 'voix']) {
    const count = options.counts?.[side] ?? 0;
    if (!Number.isInteger(count) || count < 0 || count > 16) throw new Error('Nombre de voix invalide.');
    counts[side] = count;
  }
  const previous = library.transcript(id);
  const voicesOnly = options.voix_seules === true;
  if (voicesOnly && (!previous?.asr_sources || previous.modele !== modele)) throw new Error('Les mots d’origine de cette transcription sont indisponibles. Le texte est conservé.');
  let tracks;
  processingId = id;
  updatePower();
  try {
    tracks = await library.prepareTracks(id);
    const model = await models.verifiedPath(modele), vad = await models.vadPath(), speakers = await models.speakerPaths();
    checkCancelled();
    const asrIdentity = { model: models.catalog.modeles.find(m=>m.id===modele).sha256,
      vad: vad.chemin ? models.catalog.detection_parole.sha256 : null, engine: voicesOnly ? null : await transcriber.signature() };
    const item = library.update(id, { etat: 'transcription', note: null });
    const { mesure, ...result } = await analyse({ tracks, origin: item.origine, sourceDuration: item.duree_source_s,
      folder: path.dirname(library.file(id, 'json')), model, vad: vad.chemin,
      speakers: speakers.chemins, counts, solo: options.solo === true, transcriber, diarizer,
      asrIdentity, reuse: previous?.asr_sources, voicesOnly, checkCancelled,
      progress: value => { send('transcription:progression', { id, ...value }); window?.setProgressBar(value.pourcentage / 100); } });
    checkCancelled();
    const notes = result.warnings;
    if (vad.ecarte) notes.push('Détection de parole écartée : son fichier avait changé. Relisez les silences.');
    if (speakers.ecarte) notes.push('Repérage des voix écarté : son fichier avait changé.');
    library.saveTranscript(id, { ...result, modele, langue: 'fr', version: require('node:crypto').randomUUID(), cree: new Date().toISOString() }, true, voicesOnly ? (previous.version || 'legacy') : null);
    let kept = library.update(id, { etat: 'transcrit', modele, ...(mesure ? {transcription_s:Math.round(mesure.calcul_s)} : {}), note: notes.join(' ') || null });
    if (mesure) {
      try { models.recordSpeed(modele, kept.duree_s, mesure); }
      catch { kept = library.update(id, { note: 'Le texte est conservé. La mesure de vitesse n’a pas pu être enregistrée.' }); }
    }
    send('transcription:progression',{id,pourcentage:100,etape:'conservation'});
    try { kept = await library.compact(id); }
    catch { kept = library.update(id, { note: [kept.note, 'La compression des pistes a échoué : les WAV sont conservés pour réessayer.'].filter(Boolean).join(' ') }); }
    if (Notification.isSupported() && !window?.isFocused()) {
      const note = new Notification({ title: 'Expect Transcription', body: 'Le texte est prêt.', silent: false });
      note.on('click', show); note.show();
    }
    return kept;
  } catch (error) {
    library.update(id, { etat: previous ? 'transcrit' : 'enregistre', note: error.cancelled ? 'Transcription arrêtée. La version précédente est conservée.' : error.message });
    throw error;
  } finally {try{await library.releaseTracks(id,tracks);}catch{}processingId = null; updatePower(); window?.setProgressBar(-1); }
}

const queue = new TranscriptionQueue({
  run: runTranscription,
  preferred: () => models.preferred()?.id,
  cancel: () => { transcriber.cancel(); diarizer.cancel(); },
  changed(id, travail, error, modele) {
    const changes = { travail, repli_memoire: null };
    if (error?.memoire) {
      const index = models.catalog.modeles.findIndex(model => model.id === modele);
      changes.repli_memoire = models.catalog.modeles[index + 1]?.id || null;
    }
    if (error) changes.note = error.message;
    library.update(id, changes);
    send('transcription:etat', { id, travail });
  }
});
function autoTranscribe(id) {
  queue.add(id).catch(() => {}); // La fiche garde le son et le motif de l’arrêt.
}

function registerIpc() {
  handle('app:infos', () => ({ plateforme: process.platform, version: app.getVersion(), bibliotheque: library.root(), synchro: library.synchro() }));
  handle('app:licences', () => {
    const file = app.isPackaged ? path.join(process.resourcesPath, 'LICENCES-TIERS.txt') : path.join(__dirname, '..', 'vendor', 'LICENCES-TIERS.txt');
    shell.openPath(file);
    return true;
  });
  // Le courriel des suggestions : adresse fixe, objet avec la version et le système, rien d'autre.
  handle('app:ecrire', () => {
    const subject = `Expect Transcription ${app.getVersion()} (${SYSTEMS[process.platform] || process.platform}) : une suggestion`;
    shell.openExternal(`mailto:${CONTACT}?subject=${encodeURIComponent(subject)}`);
    return true;
  });
  handle('capture:sortie', () => capture.audioOutput());
  handle('capture:micro', () => capture.askMicrophone());
  handle('capture:reglages', kind => capture.openSettings(kind));

  handle('enregistrement:commencer', async ({ titre, sonOrdinateur, micro }) => {
    if (recordingId || convertingId) throw new Error('Un enregistrement ou une préparation de fichier est déjà en cours.');
    if (!sonOrdinateur && !micro) throw new Error('Activez le son de l’ordinateur ou le micro.');
    recordingId = 'preparation';
    try {
      await queue.pause(true);
      capture.choose(sonOrdinateur ? await capture.firstScreen() : null);
      const info = library.create({ title: String(titre || 'Enregistrement').slice(0, 120), source: 'son', sounds: { ordinateur: Boolean(sonOrdinateur), micro: Boolean(micro) }, image: false });
      recorder.start(info.id, library.file(info.id, 'video'), library.file(info.id, 'audio'), library.file(info.id, 'pistes'));
      recordingId = info.id;
      updatePower();
      indicator.update(window, { etat: 'enregistrement', duree: 0 });
      return info;
    } catch (error) {
      capture.choose(null); recordingId = null; updatePower(); queue.resume(); throw error;
    }
  });
  listen('enregistrement:video', (id, chunk) => { if (id === recordingId) recorder.appendVideo(id, chunk); });
  listen('enregistrement:audio', (id, chunk) => { if (id === recordingId) recorder.appendAudio(id, chunk); });
  listen('enregistrement:pistes', (id, chunk) => { if (id === recordingId) recorder.appendTracks(id, chunk); });
  // Ce que Chromium dit avoir appliqué au micro (annulation d'écho), relevé pour l'essai avec des enceintes.
  // Valeurs bornées à celles de la norme : l'interface ne peut rien écrire d'autre dans infos.json.
  listen('enregistrement:micro', (id, value) => {
    if (id !== recordingId || !value || typeof value !== 'object') return;
    const mode = item => ['true', 'false', 'all', 'remote-only'].includes(item) ? item : null;
    library.update(id, { annulation_echo: { demande: mode(value.demande), obtenu: mode(value.obtenu),
      modes: (Array.isArray(value.modes) ? value.modes : []).slice(0, 4).map(mode).filter(Boolean) } });
  });
  listen('enregistrement:etat', state => indicator.update(window, recordingId || state?.etat === 'preparation' ? state : null));
  handle('enregistrement:terminer', id => {
    if (id !== recordingId) throw new Error('Aucun enregistrement en cours.');
    const result = recorder.finish(id);
    recordingId = null;
    indicator.update(window, null);
    const info = library.update(id, { etat: 'enregistre', duree_s: result.duree_s });
    updatePower();
    if (result.duree_s > 0) autoTranscribe(id);
    queue.resume();
    return info;
  });
  handle('enregistrement:annuler', async id => {
    if (id !== recordingId) throw new Error('Aucun enregistrement en cours.');
    recorder.finish(id);
    recordingId = null;
    indicator.update(window, null);
    updatePower(); queue.resume();
    await library.trash(id);
    return true;
  });

  // Fichier déposé : copié dans la bibliothèque, puis l'interface en envoie le son préparé (WAV 16 kHz).
  handle('fichier:importer', ({ chemin }) => {
    if (recordingId || convertingId) throw new Error('Terminez d’abord l’enregistrement ou la préparation en cours.');
    return library.importFile(chemin);
  });
  handle('conversion:commencer', async id => {
    if (recordingId || convertingId) throw new Error('Un enregistrement ou une préparation est déjà en cours.');
    const item = library.get(id);
    if (item.origine !== 'fichier' || item.etat !== 'preparation' || item.fichiers.audio) throw new Error('Ce fichier n’attend pas de préparation.');
    // Un WAV ou un FLAC est aussi compressé au passage : l'interface en écrit une copie Opus, à la place du WebM.
    const compresser = library.compressible(id);
    convertingId = id;
    conversionFailed = null;
    try {
      // Une transcription en cours finit d'abord : l'interface le dit, et « Arrêter » abandonne l'attente.
      if (queue.current) send('conversion:attente', { id });
      await queue.pause();
      if (convertingId !== id) throw new Error('La préparation du fichier a été arrêtée.');
      recorder.start(id, compresser ? library.file(id, 'copie') : null, library.file(id, 'audio'));
    } catch (error) {
      if (convertingId === id) convertingId = null;
      if (!convertingId && !recordingId) queue.resume();
      throw error;
    }
    return { compresser };
  });
  listen('conversion:audio', (id, chunk) => { if (id === convertingId && conversionFailed !== id) recorder.appendAudio(id, chunk); });
  listen('conversion:copie', (id, chunk) => { if (id === convertingId && conversionFailed !== id && (chunk instanceof ArrayBuffer || ArrayBuffer.isView(chunk))) recorder.appendVideo(id, chunk); });
  handle('conversion:terminer', (id, options) => {
    if (id !== convertingId) throw new Error('Aucune préparation en cours.');
    const result = recorder.finish(id);
    try {
      if (conversionFailed === id) {
        // Comme une préparation interrompue (library.repair) : le son partiel dérivé est retiré, la fiche le dit,
        // rien ne part en transcription. La copie du fichier déposé et l'original restent.
        for (const name of ['audio', 'copie']) { try { fs.rmSync(library.file(id, name), { force: true }); } catch {} }
        library.update(id, { etat: 'interrompu', duree_s: 0, note: IMPORT_FAILED });
        throw new Error(IMPORT_FAILED);
      }
      if (result.duree_s < 1) throw new Error('Aucun son n’a pu être tiré de ce fichier.');
      library.adoptCopy(id, options?.copie === true && result.octets_video > 0);
      const source = options?.duree_source_s;
      const measured = Number.isFinite(source) && source > 0 && Math.abs(source - result.duree_s) <= 1;
      const info = library.update(id, { etat: 'enregistre', duree_s: result.duree_s, note: null,
        ...(measured ? { duree_source_s: source } : {}) });
      autoTranscribe(id);
      return info;
    } finally { convertingId = null; conversionFailed = null; queue.resume(); }
  });
  handle('conversion:abandonner', async id => {
    if (id === convertingId) {
      convertingId = null;
      // Pendant l'attente de la file, aucun fichier n'est encore ouvert.
      try { recorder.finish(id); } catch {}
      queue.resume();
    }
    const item = library.get(id);
    if (item.origine === 'fichier' && item.etat === 'preparation') await library.trash(id);
    return true;
  });

  handle('transcription:lancer', ({ id, modele, options = {} }) => {
    const chosen = options.voix_seules ? library.transcript(id)?.modele : modele;
    if (!models.catalog.modeles.some(model => model.id === chosen)) throw new Error('Modèle de transcription inconnu.');
    if (!options.voix_seules && !models.usable(chosen)) throw new Error('Ce modèle n’est pas proposé sur cet ordinateur : choisissez-en un autre dans les Réglages.');
    return queue.add(id, chosen, options);
  });
  handle('transcription:arreter', id => queue.stop(id));
  const editVoices = (id, command) => {
    if (processingId || id === recordingId || id === convertingId) throw new Error('Attendez la fin du traitement avant de corriger les voix.');
    const current = library.transcript(id);
    if (!current) throw new Error('Aucune transcription à corriger.');
    return library.saveTranscript(id, speakerEdits.edit(current, command));
  };
  handle('transcription:locuteurs', (id, noms) => editVoices(id, { type: 'rename', names: noms }));
  handle('transcription:modifier-locuteurs', editVoices);
  handle('transcription:versions', id => library.versions(id));
  handle('transcription:version', (id, version) => {
    if (processingId || recordingId || convertingId) throw new Error('Attendez la fin du traitement.');
    const previous = library.versions(id).find(item => item.version === version);
    if (!previous) throw new Error('Version inconnue.');
    const restored=library.saveTranscript(id, { ...previous, version: require('node:crypto').randomUUID() }, true, previous.version || 'legacy');
    library.update(id,{modele:previous.modele});return restored;
  });

  handle('bibliotheque:liste', () => library.list());
  handle('bibliotheque:chercher', query => library.search(query));
  handle('bibliotheque:profil', id => library.peaks(id));
  handle('bibliotheque:detail', id => {
    const raw = library.transcript(id);
    return { ...library.get(id), transcription: library.readable(id, raw), voix: raw ? speakerEdits.model(raw) : null };
  });
  handle('transcription:non-attribue', visible => library.showUnassigned(visible));
  handle('transcription:corriger', (id, command) => {
    if (id === processingId) throw new Error('Attendez la fin du traitement avant de corriger les mots.');
    return library.editText(id, command);
  });
  handle('bibliotheque:renommer', (id, titre) => library.update(id, { titre: String(titre).trim().slice(0, 120) || 'Enregistrement' }));
  handle('bibliotheque:corbeille', async id => {
    if (id === recordingId || id === convertingId || id === processingId) throw new Error('Arrêtez d’abord l’enregistrement ou la préparation.');
    queue.stop(id);
    await library.trash(id);
    return true;
  });
  handle('bibliotheque:afficher', id => { if (id) library.reveal(id); else shell.openPath(library.root()); return true; });
  // Le texte anonymisé et les sous-titres sont calculés dans l'interface ; rien n'est écrit ailleurs que là
  // où la personne le choisit. Une version anonymisée ne porte jamais le titre, souvent un nom.
  handle('bibliotheque:exporter', async (id, options = {}) => {
    const info = library.get(id), source = library.file(id, 'text');
    if (!fs.existsSync(source)) throw new Error('Aucune transcription à exporter.');
    const format = ['srt', 'docx'].includes(options.format) ? options.format : 'txt', anonymous = Boolean(options.anonyme);
    // Le document Word est écrit par l'interface : un ZIP borné, qui commence comme un ZIP.
    const word = format === 'docx' ? Buffer.from(options.donnees instanceof ArrayBuffer || ArrayBuffer.isView(options.donnees) ? options.donnees : []) : null;
    if (word && (word.length < 22 || word.length > 50e6 || word.readUInt32LE(0) !== 0x04034b50)) throw new Error('Document Word à exporter invalide.');
    if (!word && (anonymous || format === 'srt') && typeof options.texte !== 'string') throw new Error('Texte à exporter manquant.');
    const stamp = new Date(info.cree).toISOString().slice(0, 10);
    const name = anonymous ? `Transcription anonymisée ${stamp}.${format}` : `${info.titre}.${format}`;
    const choice = await dialog.showSaveDialog(window, {
      title: format === 'srt' ? 'Exporter les sous-titres' : anonymous ? 'Exporter le texte anonymisé' : 'Exporter la transcription',
      defaultPath: path.join(app.getPath('documents'), name.replace(/[\\/:*?"<>|]/g, ' ')),
      filters: [{ srt: { name: 'Sous-titres SubRip', extensions: ['srt'] }, docx: { name: 'Document Word', extensions: ['docx'] }, txt: { name: 'Texte', extensions: ['txt'] } }[format]]
    });
    if (choice.canceled || !choice.filePath) return null;
    if (word) fs.writeFileSync(choice.filePath, word);
    else fs.writeFileSync(choice.filePath, typeof options.texte === 'string' ? options.texte : library.transcriptText(id));
    return choice.filePath;
  });

  handle('modeles:etat', () => models.status());
  handle('modeles:choisir', id => models.choose(id));
  handle('modeles:telecharger', async id => {
    const result = await models.download(id, progress => send('modeles:progression', progress));
    queue.pump();
    return result;
  });
  handle('modeles:pause', () => { models.pause(); return true; });
  handle('modeles:importer', async id => {
    const choice = await dialog.showOpenDialog(window, { title: 'Choisir le modèle et, si besoin, ses compléments', properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Modèle et compléments', extensions: ['bin', 'onnx'] }] });
    if (choice.canceled) return models.status();
    const result = await models.importFile(id, choice.filePaths);
    queue.pump();
    return result;
  });
  handle('modeles:retirer', id => models.remove(id));
  handle('indicateur:icones', icons => { indicator.setIcons(icons); return true; });
  // Quitter sans confirmation n'est permis qu'une fois l'enregistrement fermé.
  listen('app:quitter', () => { if (!recordingId && !convertingId) { quitting = true; app.quit(); } });
}

// Le dossier Documents refusé (macOS, Accès contrôlé aux dossiers de Windows, OneDrive indisponible) laissait l'app
// ouverte sans fenêtre, et un nouveau clic ne faisait rien. On le dit, on propose le réglage, on réessaie.
async function openLibrary() {
  for (;;) {
    try { library.migrate(); library.repair(recorder.fixWav); return true; }
    catch (error) {
      const mac = process.platform === 'darwin';
      const { response } = await dialog.showMessageBox({
        type: 'warning', title: 'Expect Transcription', buttons: ['Réessayer', 'Ouvrir le réglage', 'Quitter'], defaultId: 0, cancelId: 2,
        message: 'Expect Transcription ne peut pas écrire dans votre dossier Documents.',
        detail: (mac
          ? 'macOS a refusé l’accès. Dans Réglages Système › Confidentialité et sécurité › Fichiers et dossiers, autorisez « Dossier Documents » pour Expect Transcription, puis cliquez sur Réessayer.'
          : 'Windows protège ce dossier (Sécurité Windows › Protection contre les ransomwares › Dispositif d’accès contrôlé aux dossiers), ou OneDrive ne l’a pas encore rendu disponible. Autorisez Expect Transcription, puis cliquez sur Réessayer.')
          + `\n\nDétail : ${error.code || error.message}`
      });
      if (response === 2) return false;
      if (response === 1) await shell.openExternal(mac ? 'x-apple.systempreferences:com.apple.preference.security?Privacy_FilesAndFolders' : 'windowsdefender://ransomwareprotection').catch(() => {});
    }
  }
}

app.on('second-instance', show);
app.on('activate', () => { if (primary) (window ? show() : createWindow()); });

app.on('before-quit', event => {
  if (quitting || (!recordingId && !processingId && !transcriber.active())) { quitting = true; return; }
  event.preventDefault();
  show();
  const recording = Boolean(recordingId);
  const answer = dialog.showMessageBoxSync(window, {
    type: 'warning', buttons: [recording ? 'Revenir à l’enregistrement' : 'Laisser la transcription continuer', recording ? 'Arrêter, conserver le fichier et quitter' : 'Arrêter la transcription et quitter'],
    defaultId: 0, cancelId: 0, message: recording ? 'Un enregistrement est en cours.' : 'Une transcription est en cours.',
    detail: recording ? 'Le fichier sera conservé dans votre dossier Expect Transcription.' : 'Le fichier audio est conservé ; vous pourrez relancer la transcription.'
  });
  if (answer !== 1) return;
  if (recording) {
    send('commande', 'arreter-et-quitter');
  } else {
    transcriber.cancel();diarizer.cancel();
    quitting = true;
    app.quit();
  }
});

app.on('window-all-closed', () => { if (!recordingId) app.quit(); });

app.whenReady().then(async () => {
  if (!primary) return;
  protocol.handle('app', serveApp);
  protocol.handle('media', serveMedia);
  if (!(await openLibrary())) { quitting = true; app.quit(); return; }
  indicator.bind({ show, command: value => { show(); send('commande', value); } });
  guardSession();
  registerIpc();
  createWindow();
});
