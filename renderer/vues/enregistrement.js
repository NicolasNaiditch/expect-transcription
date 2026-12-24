import {openSpeakerEditor,playVoiceSample,speakerDiagnosticsHTML} from '../partage/speaker-editor.js';
// Un enregistrement : lecteur (image, ou profil du son), transcription, texte complet ou anonymisé.
import { api, bytes, clock, day, escape, notice, openMenu } from '../ui.js';
import { chosenModel, main, refreshModels, state } from '../etat.js';
import { anonymiser, LIBELLES } from '../anonymisation/anonymiser.js';
import { defaultName, givenNames, plainText, speakerNames, turnsOf } from '../locuteurs.js';
import { dessinerRuban } from '../ruban.js';
import { brancherRecherche } from '../recherche.js';
import { exportText, KIND, recordMenu, transcribable, trash } from './actions.js';
import { afterCorrection, bindPassageReading, commitCorrection } from './correction.js';

// Temps restant extrapolé de l'avancement réel ; rien d'affiché avant 5 % et 15 secondes, trop tôt pour estimer.
export function remaining(job) {
  const elapsed = (Date.now() - job.debut) / 1000;
  if (!job.pourcentage || job.pourcentage < 5 || elapsed < 15) return '';
  const left = elapsed * (100 - job.pourcentage) / job.pourcentage;
  return left < 60 ? ' · moins d’une minute' : ` · il reste environ ${Math.round(left / 60)} min`;
}


const PLURIELS = { personne: ['nom de personne', 'noms de personnes'], lieu: ['lieu', 'lieux'], nom: ['autre nom propre', 'autres noms propres'], courriel: ['courriel', 'courriels'], lien: ['lien', 'liens'], telephone: ['téléphone', 'téléphones'], numero: ['numéro', 'numéros'], adresse: ['adresse', 'adresses'], code_postal: ['code postal', 'codes postaux'], date: ['date ramenée au mois', 'dates ramenées au mois'] };
// Un choix appartient à cet enregistrement ; il ne devient jamais le défaut de la réunion suivante.
const analysisDrafts = new Map();
// « Rechercher les voix » lancé, par enregistrement, avec la version du texte d'avant : la page le dit pendant la
// recherche, puis montre le résultat une fois, seulement si une nouvelle version est arrivée (pas après un arrêt).
const voiceSearches = new Map();

// Ce que le système a dit appliquer au micro pendant l'enregistrement : un relevé, pas une mesure de l'écho.
const ECHO = {
  all: 'active sur tout le son joué par l’ordinateur',
  'remote-only': 'limitée au son des appels passés par l’app',
  true: 'active, avec le réglage du système (le son des autres applications n’est peut-être pas retiré)',
  false: 'désactivée'
};
function echoText(echo) {
  return (ECHO[echo.obtenu] || 'non indiquée par le système')
    + (echo.modes?.includes('all') && echo.obtenu !== 'all' ? ' ; le mode « tout le son de l’ordinateur » était proposé sans être obtenu' : '');
}

// Les voix repérées, à renommer ; dans la version anonymisée, leurs noms génériques seulement.
function speakersHTML(item, models, anonymous) {
  const voices = item.transcription.locuteurs || [];
  if (!voices.length) {
    return anonymous ? '<p class="field-hint">Aucune voix repérée.</p>' : `<button id="name-speakers" class="btn btn-secondary">Nommer les voix</button><p class="field-hint">Aucune voix repérée : vous pouvez en créer et les attribuer aux passages.${models.locuteurs && !models.locuteurs.installe ? ' Le repérage automatique se prépare dans les réglages.' : ''}</p>`;
  }
  if (anonymous) return `<p class="field-hint">${voices.length} voix repérée${voices.length > 1 ? 's' : ''} ; leurs noms ne sont jamais repris dans la version anonymisée.</p>`;
  return `<div class="speaker-toolbar"><button id="name-speakers" class="btn btn-secondary">Nommer les voix</button><span class="field-hint">${voices.length} voix · noms propres à cet enregistrement</span></div>`;
}

const recordMeta = item => `${escape(day(item.cree))} · ${clock(item.duree_s)} · ${bytes(item.octets)} · ${KIND(item)}${item.nom_origine ? ` · ${escape(item.nom_origine)}` : ''}`;

// Ce que contient le dossier ; refait après la transcription, qui retire le son de travail.
const fileListHTML = item => `${item.fichier_source ? `<li>Fichier déposé : ${bytes(item.fichiers.source)}</li>` : `<li>${item.image === false ? 'Son' : 'Vidéo'} : ${bytes(item.fichiers.video)}</li>`}<li>Son pour la transcription : ${item.fichiers.audio > 44 ? bytes(item.fichiers.audio) : item.archive_audio ? 'gardé pour une nouvelle transcription' : item.compacte ? 'les deux sons séparés n’ont pas été gardés' : 'le fichier déposé lui-même'}</li>${item.fichiers.archive ? `<li>Sons séparés de l’ordinateur et du micro, compressés : ${bytes(item.fichiers.archive)}</li>` : ''}${item.fichiers.pistes > 44 ? `<li>Les deux sons gardés séparés, ordinateur et micro : ${bytes(item.fichiers.pistes)}</li>` : ''}${item.annulation_echo ? `<li>Retrait de l’écho au micro : ${escape(echoText(item.annulation_echo))}</li>` : ''}<li>Texte : ${item.fichiers.text ? bytes(item.fichiers.text) : 'pas encore'}</li>`;

// Le pictogramme de personne de l'assistant de réunion, numéroté et coloré par voix.
const PERSON = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="3.5"/><path d="M4.5 21v-2a7.5 7.5 0 0 1 15 0v2"/></svg>';

// Tours de parole, comme dans l'assistant : la voix, l'horaire, puis le texte d'un seul tenant. Chaque phrase
// garde son horaire : un clic l'écoute, et la lecture la souligne.
function passageWords(segment, anonymous) {
  return anonymous
    ? segment.morceaux.map(part => part.masque ? `<mark class="masque" data-categorie="${part.masque}">${escape(part.texte)}</mark>` : escape(part.texte)).join('')
    : (segment.mots?.length ? segment.mots.map(word => `<span class="timed-word" data-seek="${Number(word.debut) || 0}"${timedEnd(word)}>${escape(word.texte)}</span>`).join('') : escape(String(segment.texte).trim()));
}

// Un mot sans durée garde son horaire d'écoute mais n'est jamais surligné comme aligné.
function timedEnd(word) {
  const start = Number(word.debut), end = Number(word.fin);
  return Number.isFinite(start) && Number.isFinite(end) && end > start ? ` data-end="${end}"` : '';
}

function segmentsHTML(segments, anonymous, names = new Map(), voices = []) {
  const order = voices.map(voice => voice.id);
  return turnsOf(segments).map(turn => {
    const name = names.get(turn.locuteur), rank = order.indexOf(turn.locuteur);
    return `<li class="turn" data-start="${turn.debut}">${name ? `<span class="speaker-mark voice-${rank % 6 + 1}" aria-hidden="true">${PERSON}<small>${rank + 1}</small></span>` : ''}<div class="turn-body">
      <div class="turn-heading">${name ? `<h3 class="speaker" data-voix="${escape(turn.locuteur)}">${anonymous ? escape(name) : `<button type="button" class="speaker-name" data-name-voice="${escape(turn.locuteur)}">${escape(name)}</button>`}</h3>` : `<h3 class="speaker">${segments[turn.indices[0]].non_attribue ? 'Non attribué' : turn.indices.every(i => segments[i].echo_possible) ? 'Écho possible de l’ordinateur · à vérifier' : 'Voix à vérifier'}</h3>`}<button class="time" type="button" data-seek="${turn.debut}" aria-label="Écouter ${name ? `${escape(name)} ` : ''}à partir de ${clock(turn.debut)}">${clock(turn.debut)}</button>${anonymous ? '' : `<button class="text-button" data-turn-voices="${turn.indices.map(i=>segments[i].id || 's'+String(i).padStart(5,'0')).join(',')}" aria-label="Modifier le locuteur de ce tour de parole">…</button>`}</div>
      <p class="reading">${turn.indices.map(index => `<span class="passage" data-segment="${escape(segments[index].id || 's'+String(index).padStart(5,'0'))}" data-seek="${Number(segments[index].debut) || 0}">${passageWords(segments[index], anonymous)}</span>`).join(' ')}</p></div></li>`;
  }).join('');
}

function historyHTML(correction) {
  return `${correction?.undo ? '<button class="text-button" data-text-history="undo">Annuler la correction du texte</button>' : ''}
      ${correction?.redo ? '<button class="text-button" data-text-history="redo">Rétablir la correction du texte</button>' : ''}`;
}

function transcriptHTML(item, models, view) {
  if (item.travail === 'en_attente') return '<h2>En attente de transcription</h2><p>Votre enregistrement est conservé. Son tour viendra après l’opération en cours.</p><button class="btn btn-secondary" id="cancel-transcription">Arrêter</button>';
  if (item.travail === 'en_cours' || item.etat === 'transcription' || state.transcribing?.id === item.id) {
    const job = state.transcribing?.id === item.id ? state.transcribing : null, value = job ? job.pourcentage : 0;
    const search = voiceSearches.has(item.id);
    return `<div class="working"><span class="ring" aria-hidden="true"></span><div><p class="kicker">En cours · sur cet ordinateur</p><h2>${search ? 'Recherche des voix' : 'Transcription du son'}</h2>
      <div class="progress"><progress max="100" value="${value}" aria-label="Avancement de la transcription"></progress><span class="progress-word">${value} %${job ? remaining(job) : ''}</span></div>
      <p class="field-hint">${search ? 'Le texte est conservé. Avec un nombre indiqué, l’app peut refaire la recherche plusieurs fois pour trouver toutes les voix. ' : ''}L’ordinateur peut ralentir pendant ce temps. Vous pouvez écouter l’enregistrement ou changer de page.</p>
      <button class="btn btn-secondary" id="cancel-transcription" type="button">${search ? 'Arrêter la recherche' : 'Arrêter la transcription'}</button></div></div>`;
  }
  const fallback = models.modeles.find(other => other.id === item.repli_memoire);
  const retryButton = fallback ? `<button class="btn btn-primary" data-retry-model="${fallback.id}">Réessayer avec ${escape(fallback.nom)}${fallback.installe ? '' : ` · installer ${bytes(fallback.octets)}`}</button>` : '';
  if (item.transcription) {
    const anonymous = view?.mode === 'anonyme', anon = anonymous ? view.anon : null;
    const voiceCount = item.transcription.locuteurs?.length || 0, launched = voiceSearches.get(item.id);
    const searched = !anonymous && launched !== undefined && launched !== item.transcription.version && item.etat === 'transcrit';
    if (searched) voiceSearches.delete(item.id);
    const summary = anonymous ? Object.entries(anon.occurrences).map(([key, count]) => `${count} ${PLURIELS[key][count > 1 ? 1 : 0]}`).join(', ') : '';
    return `<div class="transcript-head"><h2>Le texte</h2>
        <div class="segmented" role="group" aria-label="Version du texte"><button type="button" data-vue="complet" aria-pressed="${!anonymous}">Texte complet</button><button type="button" data-vue="anonyme" aria-pressed="${anonymous}">Texte anonymisé</button></div></div>
      ${anonymous ? `<div class="anon-note"><p><strong>${anon.total ? `${anon.total} passage${anon.total > 1 ? 's' : ''} masqué${anon.total > 1 ? 's' : ''}` : 'Aucun passage masqué'}</strong>${summary ? ` : ${summary}.` : '.'}</p>
        <p>Anonymisation automatique, réglée large et sans relecture : elle peut masquer un mot de trop et laisser passer un nom mal transcrit, ou ce qu’on dit d’une personne qui la fait reconnaître. Relisez avant de coller ce texte dans un service en ligne.</p>
        ${anon.table.length ? `<details class="mapping"><summary>Voir les correspondances</summary><p class="field-hint">Elles restent sur cet ordinateur : ni copiées, ni exportées avec le texte anonymisé.</p>
          <dl>${anon.table.map(entry => `<div><dt>[${LIBELLES[entry.categorie]} ${entry.n}]</dt><dd>${entry.formes.map(escape).join(' · ')}</dd></div>`).join('')}</dl></details>` : ''}</div>` : ''}
      <div class="transcript-tools"><button class="btn btn-primary" id="copy" type="button">${anonymous ? 'Copier le texte anonymisé' : 'Copier le texte'}</button><button class="btn btn-secondary" id="export-word" type="button">Exporter en Word…</button><button class="btn btn-secondary" id="export" type="button">Exporter en TXT…</button><button class="btn btn-secondary" id="export-srt" type="button">Sous-titres (SRT)…</button>
      <label class="visually-hidden" for="find">Chercher dans le texte</label><input id="find" type="search" placeholder="Chercher dans le texte" aria-describedby="find-status"></div>
      <p class="find-status" id="find-status" role="status" aria-live="polite"></p>
      <p class="field-hint">${anonymous ? 'Cliquez sur un horaire pour écouter le passage.' : 'Cliquez sur un mot pour l’écouter. Double-cliquez sur le passage pour le corriger.'}</p>
      ${anonymous ? '' : `<details class="record-voices" ${searched ? 'open' : ''}><summary>Voix${voiceCount ? ` · ${voiceCount} repérée${voiceCount > 1 ? 's' : ''}` : ''}</summary>
        ${searched ? `<p class="alert" role="status"><strong>Recherche faite.</strong> ${searchResult(item, voiceCount)}</p>` : ''}
        ${speakersHTML(item, models, false)}
        ${item.transcription.non_attribues && item.transcription.non_attribue_masquable !== false ? `<label class="radio-row"><input type="checkbox" data-show-unassigned ${item.transcription.non_attribue_visible !== false ? 'checked' : ''}> Afficher « Non attribué » dans le texte et les exports</label>` : ''}
        ${transcribable(item) ? `<details class="voice-count"><summary>Pas le bon nombre de personnes ?</summary>${analysisOptions(item)}<p>Le texte est conservé. Il faudra nommer les nouvelles voix. La version précédente garde ses noms.</p><button class="btn btn-secondary" id="recount">Rechercher les voix</button></details>` : ''}
        ${speakerDiagnosticsHTML(item.transcription.speaker_diagnostics)}</details>`}
      ${anonymous ? '' : `<div data-history-controls>${historyHTML(item.transcription.correction)}</div>`}
      <ol class="segments ${anonymous ? 'anonymous' : ''} ${item.transcription.locuteurs?.length ? 'with-voices' : ''}" id="segments">${segmentsHTML(anonymous ? anon.segments : item.transcription.segments, anonymous, speakerNames(item.transcription, anonymous), item.transcription.locuteurs || [])}</ol>
      ${item.note ? `<p class="alert warn">${escape(item.note)}</p>` : ''}${retryButton}
      <p class="field-hint">Transcrit avec le modèle ${escape(models.modeles.find(model => model.id === (item.transcription.modele || item.modele))?.nom || item.transcription.modele || item.modele || '')}${item.transcription_s ? ` en ${clock(item.transcription_s)}` : ''}.</p>`;
  }
  const model = chosenModel(models);
  if (retryButton) return `<h2>Transcription à relancer</h2><p>${escape(item.note)}</p>${retryButton}`;
  if (!transcribable(item)) {
    return `<h2>Le texte de cet enregistrement</h2>
      <p class="alert">${escape(item.note || 'Le son de ce fichier n’a pas été préparé jusqu’au bout.')}</p>
      <p>Déposez de nouveau le fichier d’origine : il sera préparé puis transcrit. Ce dossier-ci peut aller à la corbeille.</p>
      <div class="buttons"><a class="btn btn-primary" href="#/fichier">Déposer le fichier</a></div>`;
  }
  return `<h2>Le texte de cet enregistrement</h2>
    ${item.note ? `<p class="alert">${escape(item.note)}</p>` : ''}
    ${model ? `<p>La transcription se fait sur cet ordinateur, avec le modèle <strong>${escape(model.nom)}</strong>. Rien n’est envoyé sur Internet.</p>
      <div class="buttons"><button class="btn btn-primary" id="transcribe" type="button">Relancer la transcription</button><a class="text-button" href="#/modeles">Changer de modèle</a></div>`
    : `<p>Le son est conservé. Installez le modèle proposé pour obtenir le texte.</p>
      <div class="buttons"><a class="btn btn-primary" href="#/modeles">Installer un modèle</a></div>`}`;
}

let lastRecordRequest = 0;
export async function renderRecord(id, step) {
  const request = ++lastRecordRequest;
  if (!await commitCorrection()) return;
  const [item, models] = await Promise.all([api.detail(id), refreshModels()]);
  const arrived = (step || location.hash.split('/')[3]) === 'termine';
  const reason = arrived && state.arrivalReason?.id === id ? state.arrivalReason.text : '';
  const key = item.fichiers.video ? 'video' : item.fichier_source ? 'source' : 'audio';
  const picture = Boolean(item.image) && key !== 'audio';
  const peaks = picture ? [] : await api.profil(item.id).catch(() => []);
  if (request !== lastRecordRequest || location.hash.split('/')[2] !== encodeURIComponent(id)) return;
  const previous = main.querySelector('#transcript')?.dataset.id === id ? main.querySelector('#video') : null;
  const position = previous?.currentTime || 0, playing = previous && !previous.paused;
  state.cleanup?.();
  const transcript = `<section class="transcript" id="transcript" data-id="${escape(item.id)}" aria-labelledby="transcript-title"><h2 class="visually-hidden" id="transcript-title">Transcription</h2><div id="transcript-body">${transcriptHTML(item, models)}</div></section>`;
  main.innerHTML = `
  <a class="back-link" href="#/enregistrements">← Mes enregistrements</a>
  ${arrived ? `<div class="arrival${reason ? ' warn' : ''}" role="status">${reason ? `<p>${escape(reason)}</p>` : ''}<strong>${item.origine === 'fichier' ? 'Fichier rangé.' : 'Enregistrement conservé.'}</strong> Il est dans votre dossier Expect Transcription.${chosenModel(models) ? '' : ' Installez un modèle pour obtenir le texte.'}</div>` : ''}
  <header class="record-head"><div><h1>${escape(item.titre)}</h1><p class="record-meta">${recordMeta(item)}</p></div>
    <button class="icon-button more" id="record-more" type="button" aria-haspopup="menu" aria-label="Actions pour cet enregistrement">…</button></header>
  ${picture ? '' : transcript}
  <div class="player ${picture ? 'player-top' : 'player-docked'}" data-picture="${picture}">
    <video id="video" preload="metadata" playsinline src="${api.media(item.id, key)}"></video>
    ${picture ? '' : `<canvas class="ribbon ribbon-player" id="player-ribbon" role="img" aria-label="Profil du son ; cliquez pour aller à un moment."></canvas>`}
    <div class="transport" role="group" aria-label="Lecture">
      <button class="play" id="play" type="button" aria-label="Lire">▶</button>
      <button class="btn btn-secondary" id="back5" type="button" aria-label="Reculer de 5 secondes">−5 s</button>
      <button class="btn btn-secondary" id="fwd5" type="button" aria-label="Avancer de 5 secondes">+5 s</button>
      <label class="visually-hidden" for="seek">Position dans l’enregistrement</label><input id="seek" type="range" min="0" max="0" step="1" value="0">
      <span class="clock" id="clock">00:00 / ${clock(item.duree_s)}</span>
      ${picture ? '<button class="btn btn-secondary" id="fullscreen" type="button">Plein écran</button>' : ''}
      <button class="text-button" id="follow" type="button" hidden>Revenir au passage lu</button>
    </div>
    <p class="field-hint player-status" id="player-status" role="status">Chargement…</p><button class="text-button" id="player-retry" type="button" hidden>Réessayer le lecteur</button>
  </div>
  ${picture ? transcript : ''}
  <section class="files" id="record-files" tabindex="-1" hidden><h2>Fichiers de cet enregistrement</h2>
    <p class="path">${escape(item.dossier)}</p>
    <ul class="file-list">${fileListHTML(item)}</ul>
    <div class="buttons"><button class="btn btn-secondary" id="reveal" type="button">Afficher dans le dossier</button><button class="btn btn-danger-outline" id="trash" type="button">Mettre à la corbeille…</button></div>
  </section>`;
  const video = main.querySelector('#video'), status = main.querySelector('#player-status'), retry = main.querySelector('#player-retry');
  if (previous && position > 0) video.addEventListener('loadedmetadata', () => {
    video.currentTime = position;
    if (playing) video.play().catch(() => {});
  }, { once: true });
  const say = text => { if (status.textContent !== text) status.textContent = text; };
  video.addEventListener('loadedmetadata', () => say('Prêt à lire.'));
  video.addEventListener('waiting', () => say('Chargement…'));
  video.addEventListener('playing', () => say('Lecture en cours.'));
  video.addEventListener('pause', () => say('En pause.'));
  video.addEventListener('error', () => { say('Le fichier ne peut pas être lu ici. Il reste dans votre dossier.'); status.dataset.error = ''; retry.hidden = false; });
  retry.addEventListener('click', () => { retry.hidden = true; delete status.dataset.error; say('Chargement…'); video.load(); });
  const play = main.querySelector('#play'), seek = main.querySelector('#seek'), time = main.querySelector('#clock'), ribbon = main.querySelector('#player-ribbon');
  const length = () => video.duration && Number.isFinite(video.duration) ? video.duration : item.duree_s;
  const drawRibbon = () => { if (ribbon) dessinerRuban(ribbon, peaks, { fichier: true, progress: length() ? video.currentTime / length() : 0 }); };
  const draw = () => {
    play.textContent = video.paused ? '▶' : '❚❚';
    play.setAttribute('aria-label', video.paused ? 'Lire' : 'Mettre en pause');
    if (document.activeElement !== seek) seek.value = Math.floor(video.currentTime);
    time.textContent = `${clock(video.currentTime)} / ${clock(length())}`;
    drawRibbon();
  };
  video.addEventListener('loadedmetadata', () => { seek.max = Math.floor(length()); draw(); });
  for (const name of ['play', 'pause', 'timeupdate', 'seeked']) video.addEventListener(name, draw);
  play.addEventListener('click', () => (video.paused ? video.play().catch(() => say('La lecture n’a pas démarré. Réessayez.')) : video.pause()));
  main.querySelector('#back5').addEventListener('click', () => { video.currentTime = Math.max(0, video.currentTime - 5); });
  main.querySelector('#fwd5').addEventListener('click', () => { video.currentTime = Math.min(length() || 0, video.currentTime + 5); });
  seek.addEventListener('input', () => { video.currentTime = Number(seek.value); });
  seek.addEventListener('change', draw);
  ribbon?.addEventListener('click', event => { const box = ribbon.getBoundingClientRect(); video.currentTime = (event.clientX - box.left) / box.width * (length() || 0); });
  main.querySelector('#fullscreen')?.addEventListener('click', () => video.requestFullscreen?.().catch(() => {}));
  video.addEventListener('error', () => { for (const control of main.querySelectorAll('.transport button, #seek')) control.disabled = true; });
  retry.addEventListener('click', () => { for (const control of main.querySelectorAll('.transport button, #seek')) control.disabled = false; });
  // La place du lecteur collé est réservée au texte : un passage amené à l'écran ne passe pas dessous.
  const playerBox = main.querySelector('.player');
  const measure = new ResizeObserver(() => main.style.setProperty('--player-height', `${Math.ceil(playerBox.offsetHeight)}px`));
  measure.observe(playerBox);
  const resize = () => drawRibbon();
  addEventListener('resize', resize);
  state.cleanup = () => { removeEventListener('resize', resize); measure.disconnect(); main.style.removeProperty('--player-height'); transcriptListeners.get(video)?.abort(); };
  drawRibbon();
  const after = () => { location.hash = '#/enregistrements'; };
  main.querySelector('#record-more').addEventListener('click', async event => {
    const trigger = event.currentTarget;
    if (!await commitCorrection()) return;
    const shown = main.querySelector('[data-vue="anonyme"]')?.getAttribute('aria-pressed') === 'true' ? 'anonyme' : 'complet';
    const entries = recordMenu(item, () => renderRecord(item.id), shown)
      .filter(entry => !['Ouvrir', 'Transcrire…'].includes(entry.label))
      .map(entry => entry.danger ? { ...entry, action: () => trash([item], after) } : entry);
    entries.unshift({label:'Fichiers', action:() => { const panel = main.querySelector('#record-files'); panel.hidden = false; panel.focus(); }});
    if (item.transcription) entries.unshift({ label:'Versions précédentes', action:async () => {
      try {
        const history = await api.versions(item.id);
        if (!history.length) return notice('Aucune version précédente.');
        openMenu(trigger, history.map((version, index) => ({label:`Rétablir la version ${index + 1}`, action:async () => {
          try { await api.restaurerVersion(item.id, version.version); await renderRecord(item.id); notice('Version rétablie.'); }
          catch (error) { notice(error.message); }
        }})));
      } catch (error) { notice(error.message); }
    }});
    openMenu(trigger, entries);
  });
  main.querySelector('#reveal').addEventListener('click', () => api.afficher(item.id));
  main.querySelector('#trash').addEventListener('click', afterCorrection(() => trash([item], after)));
  bindTranscript(item, models, video, { mode: 'complet' });
}

const transcriptListeners=new WeakMap();
function bindTranscript(item, models, video, view) {
  transcriptListeners.get(video)?.abort();const controller=new AbortController();transcriptListeners.set(video,controller);
  const body = main.querySelector('#transcript-body');
  body.addEventListener('change', event => {
    if (event.target.matches('[data-voice-count]')) analysisDrafts.set(item.id, readAnalysisOptions());
  }, { signal: controller.signal });
  body.querySelector('#transcribe')?.addEventListener('click', () => startTranscription(item, models, video));
  body.querySelector('#recount')?.addEventListener('click', afterCorrection(() => startTranscription(item, models, video, true)));
  body.querySelector('[data-retry-model]')?.addEventListener('click', async event => {
    const trigger = event.currentTarget;
    if (!await commitCorrection()) return;
    const next = models.modeles.find(model => model.id === trigger.dataset.retryModel);
    trigger.disabled = true;
    try {
      if (!next.installe) await api.telecharger(next.id);
      await startTranscription(item, await refreshModels(), video, false, next.id);
    } catch (error) { notice(error.message); await renderRecord(item.id); }
  });
  body.querySelector('#cancel-transcription')?.addEventListener('click', async () => { voiceSearches.delete(item.id); try { await api.arreterTranscription(item.id); } catch (error) { notice(error.message); } });
  body.querySelectorAll('[data-vue]').forEach(button => button.addEventListener('click', afterCorrection(() => {
    const mode = button.dataset.vue;
    if (mode === view.mode) return;
    const next = { mode, anon: mode === 'anonyme' ? anonymiser(item.transcription.segments, { noms: givenNames(item.transcription) }) : null };
    body.innerHTML = transcriptHTML(item, models, next);
    bindTranscript(item, models, video, next);
    body.querySelector(`[data-vue="${mode}"]`).focus();
  })));
  body.querySelector('#copy')?.addEventListener('click', afterCorrection(async () => {
    const segments = view.mode === 'anonyme' ? view.anon.segments : item.transcription.segments;
    await navigator.clipboard.writeText(plainText(segments, speakerNames(item.transcription, view.mode === 'anonyme')));
    notice(view.mode === 'anonyme' ? 'Texte anonymisé copié.' : 'Texte copié.');
  }));
  const editVoices=afterCorrection((selected,segments=[])=>openSpeakerEditor({model:item.voix || {voices:[],revision:0},selected,segments,maxName:60,
    command:async command=>{await api.modifierLocuteurs(item.id,command);const fresh=await api.detail(item.id);item.transcription=fresh.transcription;item.voix=fresh.voix;return fresh.voix;},
    saved:()=>{body.innerHTML=transcriptHTML(item,models,view);bindTranscript(item,models,video,view);},
    listen:voice=>playVoiceSample(video.currentSrc || video.src,voice.sample,video,notice)}));
  body.querySelector('#name-speakers')?.addEventListener('click',()=>editVoices());
  body.querySelectorAll('[data-turn-voices]').forEach(button=>button.addEventListener('click',()=>editVoices(null,button.dataset.turnVoices.split(','))));
  body.querySelectorAll('[data-name-voice]').forEach(button=>button.addEventListener('click',()=>editVoices(button.dataset.nameVoice)));
  if(view.mode!=='anonyme')body.querySelectorAll('[data-segment]').forEach(passage=>{
    const menu=anchor=>openMenu(anchor,[{label:'Modifier le locuteur de ce passage…',action:()=>editVoices(null,[passage.dataset.segment])}]);
    passage.tabIndex=0;passage.setAttribute('aria-label','Passage. Entrée pour corriger, menu contextuel pour changer de voix.');
    passage.addEventListener('contextmenu',event=>{event.preventDefault();menu(passage);});
    passage.addEventListener('keydown',event=>{if(event.key==='ContextMenu'||event.shiftKey&&event.key==='F10'){event.preventDefault();menu(passage);}});
  });
  async function refreshText() {
    Object.assign(item, await api.detail(item.id));
    if (view.mode === 'anonyme') view.anon = anonymiser(item.transcription.segments, { noms: givenNames(item.transcription) });
    body.innerHTML = transcriptHTML(item, models, view);
    bindTranscript(item, models, video, view);
  }
  body.querySelector('[data-show-unassigned]')?.addEventListener('change', async event => {
    const input = event.target;
    if (!await commitCorrection()) { input.checked = !input.checked; return; }
    try { await api.afficherNonAttribue(input.checked); await refreshText(); body.querySelector('.record-voices').open = true; }
    catch (error) { notice(error.message); }
  });
  async function changeText(command) {
    await api.corrigerTexte(item.id, { ...command, version: item.transcription.version || 'legacy', revision: item.transcription.correction?.revision || 0 });
    await refreshText();
  }
  body.querySelector('[data-history-controls]')?.addEventListener('click', afterCorrection(event => {
    const button = event.target.closest('[data-text-history]');
    if (button) changeText({type:button.dataset.textHistory}).catch(error => notice(error.message));
  }));
  for (const [selector, format] of [['#export', 'txt'], ['#export-word', 'docx'], ['#export-srt', 'srt']]) {
    body.querySelector(selector)?.addEventListener('click', afterCorrection(() => exportText(item.id, view.mode === 'anonyme', format)));
  }
  const segments = body.querySelector('#segments');
  if (!segments) return;
  const search = body.querySelector('#find');
  const filterText = brancherRecherche({ field: search, status: body.querySelector('#find-status'), list: segments, signal: controller.signal });
  bindPassageReading({
    segments, item, video, anonymous: view.mode === 'anonyme', signal: controller.signal,
    renderWords: row => passageWords(row, false),
    saved(transcription) {
      body.querySelector('[data-history-controls]').innerHTML = historyHTML(transcription.correction);
      if (search.value) filterText();
    }
  });
  followReading({ segments, item, video, signal: controller.signal });
}

// Le texte suit la lecture : le passage lu est souligné, le mot lu marqué, et la page avance avec la voix tant que
// la personne lit au même endroit. Remontée ailleurs, elle n'est jamais ramenée de force : « Revenir au passage lu »
// apparaît dans le lecteur.
function followReading({ segments, item, video, signal }) {
  const follow = main.querySelector('#follow'), player = video.closest('.player');
  const byId = new Map([...segments.querySelectorAll('.passage')].map(element => [element.dataset.segment, element]));
  const rows = item.transcription.segments.map((segment, index) => ({ segment, id: segment.id || 's' + String(index).padStart(5, '0') }));
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  // `passage` : celui qui se dit maintenant (aucun dans un blanc) ; `shown` : le dernier lu, gardé à travers les blancs.
  let passage = null, shown = null, word = null, frame = 0, touched = 0;
  // Sous les yeux : en partie (la personne lit là) ou en entier (rien à faire défiler), entre le lecteur et le bord.
  const visible = (element, whole = false) => {
    if (!element?.isConnected || element.closest('[hidden]')) return false;
    const box = element.getBoundingClientRect(), lid = player.getBoundingClientRect();
    const top = player.classList.contains('player-top') ? Math.max(0, lid.bottom) : 0;
    const bottom = player.classList.contains('player-docked') ? Math.min(innerHeight, lid.top) : innerHeight;
    return whole ? box.top >= top && (box.bottom <= bottom || box.height > bottom - top) : box.bottom > top && box.top < bottom;
  };
  const editing = () => Boolean(segments.querySelector('textarea'));
  const bring = element => element.scrollIntoView({ block: 'center', behavior: still.matches ? 'instant' : 'smooth' });
  function mark() {
    if (!segments.isConnected) return;
    const time = video.currentTime;
    const row = rows.find(({ segment }) => time >= segment.debut && time < segment.fin);
    const next = row ? byId.get(row.id) || null : null;
    if (next !== passage) {
      // Suivre seulement si le dernier passage lu était sous les yeux, et jamais pendant un clic ou une correction.
      const following = !shown || visible(shown);
      passage?.removeAttribute('aria-current');
      if (next) {
        next.setAttribute('aria-current', 'true');
        if (following && !video.paused && !editing() && Date.now() - touched > 500 && !visible(next, true)) bring(next);
        shown = next;
      }
      passage = next;
    }
    const spoken = passage ? [...passage.querySelectorAll('.timed-word[data-end]')].find(element => time >= Number(element.dataset.seek) && time < Number(element.dataset.end)) || null : null;
    if (spoken !== word) { word?.classList.remove('spoken'); spoken?.classList.add('spoken'); word = spoken; }
    follow.hidden = video.paused || !shown || visible(shown);
  }
  const loop = () => { mark(); frame = video.paused ? 0 : requestAnimationFrame(loop); };
  video.addEventListener('play', () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(loop); }, { signal });
  for (const name of ['pause', 'seeked', 'timeupdate']) video.addEventListener(name, mark, { signal });
  addEventListener('scroll', () => { if (!video.paused) follow.hidden = !shown || visible(shown); }, { passive: true, signal });
  segments.addEventListener('pointerdown', () => { touched = Date.now(); }, { signal });
  follow.addEventListener('click', () => { if (shown) bring(shown); follow.hidden = true; }, { signal });
  signal.addEventListener('abort', () => cancelAnimationFrame(frame), { once: true });
  mark();
  if (!video.paused) frame = requestAnimationFrame(loop);
}

async function startTranscription(item, models, video, voicesOnly = false, override = null) {
  const id = override || (voicesOnly ? item.transcription?.modele : chosenModel(models)?.id);
  if (!models.modeles.find(model => model.id === id)?.installe) return notice('Installez le modèle de cette transcription dans les réglages pour retrouver ses voix.');
  const options = voicesOnly ? { ...readAnalysisOptions(), voix_seules: true } : {};
  if (voicesOnly) { analysisDrafts.set(item.id, options); voiceSearches.set(item.id, item.transcription?.version ?? null); }
  else voiceSearches.delete(item.id);
  try {
    await api.transcrire(item.id, id, options);
    analysisDrafts.delete(item.id);
  } catch (error) { voiceSearches.delete(item.id); notice(error.message); }
}

// Ce que la dernière recherche a trouvé, face au nombre indiqué.
function searchResult(item, found) {
  const asked = Object.values(item.transcription.traitement?.counts || {}).reduce((sum, n) => sum + (Number(n) || 0), 0);
  const voices = `${found} voix trouvée${found > 1 ? 's' : ''}`;
  if (!asked) return `${voices}, nombre de personnes automatique.`;
  const people = `${asked} personne${asked > 1 ? 's' : ''} indiquée${asked > 1 ? 's' : ''}`;
  return found === asked ? `${voices} pour ${people}.` : `${voices} pour ${people} : écoutez les passages et réunissez ou créez les voix dans « Nommer les voix ».`;
}

function readAnalysisOptions() {
  const counts = Object.fromEntries([...main.querySelectorAll('[data-voice-count]')].map(input => [input.dataset.voiceCount, Number(input.value)]));
  return { counts, solo: counts.micro === 1 };
}

function analysisOptions(item) {
  const separate = item.origine !== 'fichier' && (item.fichiers?.pistes > 44 || item.archive_audio?.channels === 2);
  const sources = separate
    ? [['ordinateur', 'Dans la visio ou le son de l’ordinateur', 'Les personnes que vous entendez à distance.'], ['micro', 'Dans votre pièce, vous compris', '1 personne si vous êtes seul au micro.']].filter(([id]) => item.sons?.[id] !== false)
    : [['voix', 'Dans cet enregistrement', 'Comptez toutes les personnes qui parlent dans le fichier.']];
  const selected = analysisDrafts.get(item.id) || item.transcription?.traitement || {};
  return `<fieldset class="analysis-options"><legend>Combien de personnes parlent ?</legend><p class="field-hint">Un nombre connu aide à distinguer les voix. Comptez les personnes qui parlent, pas les participants silencieux.</p><div class="voice-count-grid">${sources.map(([id, label, hint]) => {
    const value = id === 'micro' && selected.solo ? 1 : selected.counts?.[id] || 0;
    return `<div class="voice-count-field"><label for="count-${id}">${label}</label><select id="count-${id}" data-voice-count="${id}" aria-describedby="count-${id}-hint">${Array.from({ length: 17 }, (_, n) => `<option value="${n}" ${n === value ? 'selected' : ''}>${n ? n + (n === 1 ? ' personne' : ' personnes') : 'Je ne sais pas · automatique'}</option>`).join('')}</select><p class="field-hint" id="count-${id}-hint">${hint}</p></div>`;
  }).join('')}</div></fieldset>`;
}
