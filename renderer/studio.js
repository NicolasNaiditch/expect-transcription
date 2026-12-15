import {observeAudioOutput} from './partage/audio-output.js';
// Le studio enregistre le son. Le ruban suit les niveaux de l’ordinateur et du micro.
import { api, clock, confirmAction, escape, notice } from './ui.js';
import { state as shared } from './etat.js';
import { microphones, openCapture, Session, systemAudioState, echoWarning, echoMode } from './media.js';
import { dessinerRuban } from './ruban.js';

const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const prefs = () => { try { return JSON.parse(localStorage.getItem('studio') || '{}'); } catch { return {}; } };
const savePrefs = value => { try { localStorage.setItem('studio', JSON.stringify({ ...prefs(), ...value })); } catch {} };

export const live = { session: null, id: null, etat: 'repos', title: '', timer: 0, alerts: {}, onChange: () => {} };

function defaultTitle() {
  return 'Enregistrement du ' + new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long' }).format(new Date());
}

function soundCaption({ systemAudio, micro }) {
  const parts = [systemAudio && 'le son de l’ordinateur', micro && 'votre micro'].filter(Boolean);
  return parts.length ? `Gardé : ${parts.join(' et ')}.` : 'Aucun son choisi';
}

function soundTitle({ systemAudio, micro }) {
  return systemAudio && micro ? 'Son de l’ordinateur et du micro' : systemAudio ? 'Son de l’ordinateur' : micro ? 'Votre micro' : 'Aucun son choisi';
}

const WORDS = { repos: 'Prêt à enregistrer', preparation: 'Préparation…', enregistrement: 'Enregistrement en cours', pause: 'En pause', finalisation: 'Enregistrement du fichier…' };

export async function renderStudio(main, { models }) {
  const p = prefs();
  const state = { systemAudio: p.systemAudio ?? true, micro: p.micro ?? true, microId: p.microId || '', mics: [] };
  const installed = models?.modeles.some(model => model.installe);
  const recording = Boolean(live.session);
  main.innerHTML = `
  <section class="studio" data-state="${live.etat}" aria-labelledby="studio-title">
    <div class="studio-head">
      <p class="kicker" id="studio-kicker">${soundTitle(live.session ? live.kept : state)}</p>
      <label class="visually-hidden" for="studio-title-input">Nom de l’enregistrement</label>
      <h1 id="studio-title"><input id="studio-title-input" value="${escape(live.title || p.title || defaultTitle())}" maxlength="120" ${recording ? 'disabled' : ''}></h1>
      <p class="studio-meta">Le fichier sera rangé dans <button class="text-button" id="open-library" type="button">Documents › Expect Transcription</button></p>
    </div>
    <div class="studio-body">
      <div class="studio-stage">
        <figure class="frame" id="frame">
          <div class="frame-picture" id="frame-picture"></div>
          <figcaption id="frame-caption"></figcaption>
          <span class="rec-badge" aria-hidden="true"><span class="rec-dot"></span><span id="badge-time">00:00</span></span>
        </figure>
        <div class="state-line"><p class="state-chip" id="state-chip" role="status">${WORDS[live.etat]}</p><p class="timer" id="timer" aria-hidden="${recording ? 'false' : 'true'}">${clock(live.session?.elapsed() || 0)}</p></div>
        <div class="controls" id="controls"></div>
        <p class="consent">Prévenez les personnes avant d’enregistrer. Pour un cours, demandez l’accord de l’enseignant. <a href="#/mentions/enregistrer">Ce que dit la loi</a></p>
        <div class="meters" id="meters" ${recording ? '' : 'hidden'}>
          <div class="meter" data-source="ordinateur"><span class="meter-name">Son de l’ordinateur</span><span class="meter-bar"><span></span></span><span class="meter-word">—</span></div>
          <div class="meter" data-source="micro"><span class="meter-name">Votre micro</span><span class="meter-bar"><span></span></span><span class="meter-word">—</span></div>
        </div>
        <div class="alerts" id="alerts" role="alert"></div>
        ${installed ? '' : `<p class="model-hint"><strong>Pas de texte sans modèle de transcription.</strong> Votre son sera conservé. Installez le modèle dans les réglages pour obtenir le texte.</p>`}
      </div>
      <aside class="setup" aria-label="Réglages de l’enregistrement">
        <fieldset class="setup-block" ${recording ? 'disabled' : ''}>
          <legend>Le son</legend><div id="audio-output-route"></div>
          <label class="switch-row"><span>Son de l’ordinateur<small>La visio, une vidéo, le cours en ligne</small></span><input type="checkbox" role="switch" id="system-audio" ${state.systemAudio ? 'checked' : ''}></label>
          <label class="switch-row"><span>Mon micro<small>Votre voix et la pièce</small></span><input type="checkbox" role="switch" id="micro" ${state.micro ? 'checked' : ''}></label>
          <label for="micro-select" class="field-label">Micro utilisé</label>
          <select id="micro-select" ${state.micro ? '' : 'disabled'}><option value="">Micro par défaut</option></select>
        </fieldset>
      </aside>
    </div>
  </section>`;

  const $ = selector => main.querySelector(selector);
  const titleInput = $('#studio-title-input');
  // Une commande du témoin ou une alerte peut arriver quand une autre page occupe main : rien n'est alors dessiné.
  const mounted = () => main.contains(titleInput);
  titleInput.addEventListener('change', () => savePrefs({ title: titleInput.value.trim() || defaultTitle() }));
  $('#open-library').addEventListener('click', () => api.afficher(null));

  function ready() {
    return state.systemAudio || state.micro;
  }

  function drawRibbon() {
    const canvas = $('#ribbon');
    if (canvas) dessinerRuban(canvas, live.session?.history || [], { empty: !live.session });
  }

  function drawFrame() {
    if (!mounted()) return;
    const host = $('#frame-picture');
    if (!$('#ribbon')) host.innerHTML = '<canvas class="ribbon" id="ribbon" aria-hidden="true"></canvas><span class="ribbon-word" id="ribbon-word"></span>';
    $('#ribbon-word').textContent = live.session ? '' : ready() ? 'Le son arrivera ici' : 'Activez au moins une source de son';
    // Pendant l'enregistrement, ce qui est réellement reçu ; au repos, le choix.
    const sources = live.session ? live.kept : state;
    $('#frame-caption').textContent = soundCaption(sources);
    $('#studio-kicker').textContent = soundTitle(sources);
    drawRibbon();
  }

  async function loadMics() {
    state.mics = await microphones();
    $('#micro-select').innerHTML = '<option value="">Micro par défaut</option>' + state.mics.filter(mic => mic.id && mic.id !== 'default').map(mic => `<option value="${escape(mic.id)}" ${mic.id === state.microId ? 'selected' : ''}>${escape(mic.nom)}</option>`).join('');
  }

  function drawControls() {
    const controls = $('#controls');
    if (live.etat === 'repos') {
      const ok = ready();
      controls.innerHTML = `<button class="record-start" id="start" type="button" ${ok ? '' : 'aria-disabled="true"'}><span class="rec-core" aria-hidden="true"></span>Démarrer l’enregistrement</button>
        ${ok ? '' : `<p class="field-hint" id="start-hint">Activez le son de l’ordinateur ou le micro.</p>`}`;
      $('#start').addEventListener('click', () => (ok ? start() : $('#system-audio').focus()));
    } else if (['enregistrement', 'pause'].includes(live.etat)) {
      controls.innerHTML = `<button class="record-stop" id="stop" type="button"><span class="rec-core" aria-hidden="true"></span>Arrêter et enregistrer</button>
        <button class="btn btn-secondary" id="pause" type="button">${live.etat === 'pause' ? 'Reprendre' : 'Mettre en pause'}</button>
        <button class="text-button danger" id="cancel" type="button">Annuler l’enregistrement</button>`;
      $('#stop').addEventListener('click', () => stop());
      $('#pause').addEventListener('click', () => togglePause());
      $('#cancel').addEventListener('click', () => cancel());
    } else {
      controls.innerHTML = `<button class="record-start" type="button" aria-busy="true" disabled><span class="rec-core" aria-hidden="true"></span>${WORDS[live.etat]}</button>`;
    }
  }

  function setState(etat) {
    live.etat = etat;
    if (!mounted()) return live.onChange();
    $('.studio').dataset.state = etat;
    $('#state-chip').textContent = WORDS[etat];
    $('#timer').setAttribute('aria-hidden', String(!live.session));
    $('#meters').hidden = !live.session;
    for (const block of main.querySelectorAll('.setup fieldset')) block.disabled = etat !== 'repos';
    titleInput.disabled = etat !== 'repos';
    drawControls();
    live.onChange();
  }

  function showAlerts() {
    if (!mounted()) return;
    const lines = Object.values(live.alerts).filter(Boolean);
    $('#alerts').innerHTML = lines.map(alert => `<p class="alert ${alert.level || ''}">${escape(alert.text)}${alert.action ? ` <button type="button" class="text-button" data-settings="${alert.action}">Ouvrir les réglages</button>` : ''}</p>`).join('');
  }
  $('#alerts').addEventListener('click', event => { const button = event.target.closest('[data-settings]'); if (button) api.ouvrirReglages(button.dataset.settings); });

  function tick() {
    if (!live.session || !mounted()) return;
    if (live.echo?.demande === 'all') {
      const measured = echoMode(live.session.mic?.getAudioTracks()[0], 'all');
      if (measured.obtenu !== live.echo.obtenu) {
        live.echo = measured;
        api.signalerMicro(live.id, measured);
      }
      live.alerts.echo = echoWarning(measured);
    }
    const elapsed = live.session.elapsed();
    $('#timer').textContent = clock(elapsed);
    $('#badge-time').textContent = clock(elapsed);
    const levels = live.session.measure();
    for (const meter of main.querySelectorAll('.meter')) {
      const name = meter.dataset.source, level = levels[name];
      const bar = meter.querySelector('.meter-bar > span'), word = meter.querySelector('.meter-word');
      if (!level) { meter.dataset.state = 'off'; word.textContent = live.requested?.[name] ? 'Indisponible' : 'Non enregistré'; bar.style.width = '0'; continue; }
      const width = Math.max(0, Math.min(100, (level.db + 60) / 60 * 100));
      bar.style.width = `${width}%`;
      const quiet = level.silence_s > 20;
      meter.dataset.state = live.etat === 'pause' ? 'pause' : quiet ? 'quiet' : level.db > -3 ? 'loud' : 'ok';
      word.textContent = live.etat === 'pause' ? 'En pause' : level.db > -3 ? 'Très fort' : level.db > -55 ? 'Son reçu' : quiet ? `Silence depuis ${Math.round(level.silence_s)} s` : 'Silence';
      // Un silence n'est pas une panne : l'alerte dit ce qu'on peut vérifier, sans conclure.
      live.alerts[`silence-${name}`] = quiet && live.etat === 'enregistrement'
        ? { text: name === 'ordinateur' ? 'Aucun son de l’ordinateur depuis un moment. C’est normal si personne ne parle ; sinon, vérifiez que le son joue bien sur cet ordinateur.' : 'Votre micro ne reçoit rien depuis un moment. C’est normal si vous écoutez ; sinon, vérifiez le micro choisi.' }
        : null;
    }
    showAlerts();
    drawRibbon();
  }

  async function start() {
    const title = titleInput.value.trim() || defaultTitle();
    savePrefs({ title: '', systemAudio: state.systemAudio, micro: state.micro, microId: state.microId });
    live.title = title; live.alerts = {};
    live.kept = { systemAudio: state.systemAudio, micro: state.micro };
    live.requested = { ordinateur: state.systemAudio, micro: state.micro };
    setState('preparation');
    api.signalerEtat({ etat: 'preparation', duree: 0 });
    let info = null, capture = null;
    try {
      if (state.micro) await api.demanderMicro();
      info = await api.commencer({ titre: title, sonOrdinateur: state.systemAudio, micro: state.micro });
      capture = await openCapture({ systemAudio: state.systemAudio, micro: state.micro, microId: state.microId });
      live.echo = capture.echo;
      live.alerts.echo = echoWarning(capture.echo);
      const audio = systemAudioState(capture.display, state.systemAudio);
      if (audio === 'muet' || audio === 'refuse') {
        if (!capture.mic?.getAudioTracks().some(track => track.readyState === 'live')) throw new Error('Le son de l’ordinateur n’est pas autorisé. Activez le micro ou vérifiez l’autorisation audio dans les réglages du système.');
        live.kept = { systemAudio: false, micro: state.micro };
        // Mac : après une mise à jour, l'interrupteur peut rester allumé sans plus valoir pour la nouvelle version.
        live.alerts.system = { level: 'warn', text: /Mac OS X|Macintosh/.test(navigator.userAgent)
          ? 'Le son de l’ordinateur n’est pas autorisé : seul votre micro est enregistré. Dans Réglages Système › Confidentialité et sécurité › Enregistrement de l’écran et audio du système, autorisez Expect Transcription. Si elle y est déjà allumée (après une mise à jour), retirez-la avec le bouton −, relancez l’app et autorisez-la de nouveau.'
          : /Windows/.test(navigator.userAgent)
            ? 'Le son de l’ordinateur n’est pas capté : seul votre micro est enregistré. Dans les réglages du son, vérifiez qu’une sortie (haut-parleurs ou casque) est choisie et que le son y joue.'
            : 'Le son de l’ordinateur n’est pas autorisé : seul votre micro est enregistré. Vérifiez l’autorisation dans les réglages du système.', action: 'son' };
      }
      live.id = info.id;
      live.session = new Session({
        display: capture.display, mic: capture.mic, id: info.id,
        onVideo: buffer => api.envoyerVideo(info.id, buffer),
        onAudio: buffer => api.envoyerAudio(info.id, buffer),
        onTracks: buffer => api.envoyerPistes(info.id, buffer),
        onEvent: event => {
          if (event.type === 'source-arretee') {
            live.kept = { ...live.kept, [event.source === 'micro' ? 'micro' : 'systemAudio']: false };
            const lost = event.source === 'micro' ? 'Le micro s’est arrêté (débranché ?)' : 'Le son de l’ordinateur s’est arrêté';
            // Constat G02 (10 décembre 2026) : plus aucune source, la prise s'arrête et garde ce qu'elle a reçu ;
            // sinon l'alerte nomme la source qui continue vraiment.
            if (!event.restantes?.length) {
              stop(undefined, `${lost} et c’était la seule source de son : l’enregistrement s’est arrêté. Ce qui a été enregistré est gardé.`);
              return;
            }
            const other = event.restantes.includes('micro') ? 'le micro' : 'le son de l’ordinateur';
            live.alerts[event.source] = { level: 'warn', text: `${lost}. L’enregistrement continue avec ${other}.` };
            showAlerts(); drawFrame();
          }
        }
      });
      await live.session.start();
      if (capture.echo) api.signalerMicro(info.id, capture.echo);
      setState('enregistrement');
      drawFrame();
      live.timer = setInterval(tick, reduced.matches ? 1000 : 200);
      tick();
      $('#stop')?.focus();
    } catch (error) {
      capture?.display?.getTracks().forEach(track => track.stop());
      capture?.mic?.getTracks().forEach(track => track.stop());
      live.session = null; live.id = null;
      if (info) await api.annuler(info.id).catch(() => {});
      api.signalerEtat(null);
      setState('repos');
      drawFrame();
      // Un refus du micro se dit pour le micro, jamais pour le son de l'ordinateur : chacun son réglage.
      const micro = error.source === 'micro';
      const denied = micro ? error.refuse : /NotAllowed|Permission|autoris/i.test(`${error.name} ${error.message}`);
      const windows = /Windows/.test(navigator.userAgent);
      const microText = windows
        ? 'Windows ne laisse pas Expect Transcription utiliser le micro. Dans Paramètres › Confidentialité et sécurité › Microphone, activez « Autoriser les applications de bureau à accéder à votre microphone », fermez les autres applications qui l’utilisent, puis réessayez.'
        : 'Le micro n’est pas autorisé pour Expect Transcription. Autorisez-le dans les réglages du système, puis réessayez.';
      live.alerts.start = { level: 'warn', text: !denied ? error.message : micro || !state.systemAudio ? microText
        : 'Le système a refusé la capture nécessaire au son de l’ordinateur. Autorisez-la dans les réglages du système, puis réessayez.', action: !denied ? null : micro || !state.systemAudio ? 'micro' : 'ecran' };
      showAlerts();
    }
  }

  function togglePause() {
    if (!live.session) return;
    if (live.etat === 'pause') { live.session.resume(); setState('enregistrement'); }
    else { live.session.pause(); setState('pause'); }
    tick();
    $('#pause')?.focus();
  }

  async function stop(after, reason = '') {
    if (!live.session || live.etat === 'finalisation') return;
    clearInterval(live.timer);
    setState('finalisation');
    api.signalerEtat({ etat: 'finalisation', duree: live.session.elapsed() });
    const session = live.session, id = live.id;
    // Le fichier se ferme même si l'arrêt du flux échoue : l'état ne reste jamais en « Finalisation ».
    try { await session.stop(); } catch (error) { console.error(error); }
    live.session = null; live.id = null; live.alerts = {};
    try {
      await api.terminer(id);
      setState('repos');
      live.title = '';
      if (after === 'quitter') return api.quitter();
      // La raison reste écrite sur la page d'arrivée, pas seulement dans un message qui s'efface.
      shared.arrivalReason = reason ? { id, text: reason } : null;
      location.hash = `#/enregistrement/${encodeURIComponent(id)}/termine`;
    } catch (error) {
      setState('repos');
      notice(reason ? `${reason} ${error.message}` : error.message);
    }
  }

  async function cancel() {
    const ok = await confirmAction({ title: 'Annuler cet enregistrement ?', text: 'Ce qui a été enregistré part dans la Corbeille de l’ordinateur, sans transcription. Vous pourrez l’y récupérer tant qu’elle n’est pas vidée.', yes: 'Annuler et mettre à la corbeille' });
    if (!ok || !live.session) return;
    clearInterval(live.timer);
    const session = live.session, id = live.id;
    live.session = null; live.id = null; live.alerts = {};
    await session.stop();
    await api.annuler(id).catch(error => notice(error.message));
    api.signalerEtat(null);
    setState('repos');
    drawFrame();
    notice('Enregistrement annulé et placé dans la Corbeille.');
  }

  $('#system-audio').addEventListener('change', event => { state.systemAudio = event.target.checked; savePrefs({ systemAudio: state.systemAudio }); drawFrame(); drawControls(); });
  $('#micro').addEventListener('change', event => { state.micro = event.target.checked; $('#micro-select').disabled = !state.micro; savePrefs({ micro: state.micro }); drawFrame(); drawControls(); });
  $('#micro-select').addEventListener('change', event => { state.microId = event.target.value; savePrefs({ microId: state.microId }); });
  const stopOutput=observeAudioOutput($('#audio-output-route'),{read:()=>api.sortieAudio()});
  const resize = () => drawRibbon();
  window.addEventListener('resize', resize);

  live.commands = { pause: () => live.etat === 'enregistrement' && togglePause(), reprendre: () => live.etat === 'pause' && togglePause(), arreter: () => stop(), 'arreter-et-quitter': () => stop('quitter') };
  drawFrame();
  drawControls();
  if (recording) { live.timer = setInterval(tick, reduced.matches ? 1000 : 200); tick(); }
  else await loadMics();
  return () => { stopOutput(); clearInterval(live.timer); window.removeEventListener('resize', resize); };
}
