// API simulée pour la recette navigateur : bibliothèque en mémoire, modèles et transcription fictifs,
// capture synthétique (mire animée + tonalité). Ne prouve ni la capture réelle, ni le moteur, ni les autorisations.
(() => {
  const params = new URLSearchParams(location.search);
  const scenario = params.get('scenario') || '';
  // C8 et captures d'un écran précis : conditions déjà lues, sinon la fenêtre modale masque la page.
  if (params.get('conditions') === 'lues') try { localStorage.setItem('conditions', '1'); localStorage.setItem('presentation', '1'); } catch {}
  const listeners = { modele: [], transcription: [], travail: [], commande: [] };
  const emit = (kind, value) => listeners[kind].forEach(fn => fn(value));
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const metrics = (window.__recette = { video: 0, audio: 0, pistes: 0, micro: null, etats: [], copies: [] });
  const now = Date.now();
  const segments = [
    { debut: 0.5, fin: 9, locuteur: 'o1', texte: 'Bonjour à toutes et à tous. Aujourd’hui, nous reprenons le cours d’épidémiologie du Master santé publique.' },
    { debut: 9, fin: 17.5, locuteur: 'o1', texte: 'Premier rappel : l’incidence compte les nouveaux cas pendant une période, alors que la prévalence compte tous les cas présents.' },
    { debut: 17.5, fin: 23, locuteur: 'm1', texte: 'Excusez-moi, madame Kowalski, est-ce que la prévalence peut augmenter même si l’incidence baisse ?' },
    { debut: 23, fin: 31, locuteur: 'o1', texte: 'Bonne question, Thomas. Prenons la maladie de Parkinson : à Montreuil comme ailleurs en France, on vit plus longtemps avec elle.' },
    { debut: 31, fin: 38, locuteur: 'o1', texte: 'Si vous avez des questions, écrivez-moi à prenom.nom@exemple.fr ou appelez le 06 12 34 56 78.' }
  ];
  // Lecture longue : le même cours redit cinq fois, pour éprouver le lecteur collé et le suivi du texte.
  if (scenario === 'lecture-longue') for (let round = 1; round < 5; round += 1) segments.push(...segments.slice(0, 5).map(row => ({ ...row, debut: row.debut + round * 38, fin: row.fin + round * 38 })));
  for (const row of segments) {
    const words = row.texte.split(/\s+/);
    row.mots = words.map((word, i) => ({texte:(i ? ' ' : '') + word, debut:row.debut + i * (row.fin-row.debut) / words.length, fin:row.debut + (i+1) * (row.fin-row.debut) / words.length}));
  }
  const voices = () => [{ id: 'o1', groupe: 'ordinateur', nom: 'Ordinateur 1' }, { id: 'm1', groupe: 'micro', nom: 'Micro 1' }];
  const diagnostics = scenario === 'voix-incertaines' ? { speaker_diagnostics: { version:1, sources:[{source:'ordinateur',requested:3,detected:3,assigned:2,unassigned_segments:1,review:true}] } } : {};
  const items = new Map();
  const add = (id, values) => items.set(id, { id, titre: id.slice(19), cree: new Date(now - values.age).toISOString(), source: values.image === false ? 'son' : 'ecran', sons: { ordinateur: true, micro: true },
    origine: values.origine || 'enregistrement', image: values.image ?? true, ...(values.origine === 'fichier' ? { fichier_source: 'source.m4a', nom_origine: 'Interview.m4a' } : {}),
    duree_s: values.duree, etat: values.etat, dossier: '/Users/personne/Documents/Expect Transcription/' + id, fichiers: { video: 48e6, audio: 2e6, json: values.etat === 'transcrit' ? 4000 : 0, text: values.etat === 'transcrit' ? 2000 : 0 },
    octets: 50e6, modele: values.etat === 'transcrit' ? 'rapide' : undefined, transcription_s: 41, transcription: values.etat === 'transcrit' ? { modele: 'rapide', segments, locuteurs: voices(), ...diagnostics } : null });
  if (scenario !== 'vide') {
    add('2026-10-28 10h02 — Cours d’épidémiologie, séance 4', { age: 5 * 864e5, duree: 200, image: false, etat: 'transcrit' });
    add('2026-10-30 14h30 — Atelier méthodes qualitatives', { age: 3 * 864e5, duree: 2710, etat: 'enregistre' });
    add('2026-11-01 09h15 — Conférence invitée', { age: 864e5, duree: 1840, etat: 'interrompu', image: false });
    add('2026-09-18 16h40 — Interview de rentrée', { age: 45 * 864e5, duree: 1312, etat: 'transcrit', origine: 'fichier', image: false });
    add('2026-09-02 11h00 — Mémo interrompu', { age: 61 * 864e5, duree: 0, etat: 'interrompu', origine: 'fichier', image: false });
    Object.assign(items.get('2026-09-02 11h00 — Mémo interrompu'), { fichiers: { video: 0, audio: 0, json: 0, text: 0, source: 3e6 }, octets: 3e6, note: 'La préparation du son a été interrompue. Déposez de nouveau le fichier pour la reprendre.' });
    items.get('2026-10-30 14h30 — Atelier méthodes qualitatives').fichiers.pistes = 4000000;
    if (scenario === 'transcription-en-cours') Object.assign(items.get('2026-10-30 14h30 — Atelier méthodes qualitatives'),{etat:'transcription',travail:'en_cours'});
  }
  // « pc » : un PC de 8 Go où le processeur calcule seul, sans modèle ; « pc-precis » : le même, avec Précis et Léger installés.
  const pc = scenario === 'pc' || scenario === 'pc-precis';
  const installed = new Set(['sans-modele', 'vide', 'pc'].includes(scenario) ? [] : scenario === 'pc-precis' ? ['precis', 'leger'] : ['rapide']);
  let downloading = null;
  const catalog = window.__catalogueEtudiant;
  let choice = null, visible = true;
  const speeds = {}, active = new Map();
  async function projectItem(item, options={}) {
    const response = await fetch('/__speakers', {method:'POST', body:JSON.stringify({value:item.transcription,edits:item.edits,visible,...options})});
    const result = await response.json();
    if (!response.ok) throw Error(result.error);
    if (options.correction || options.command) Object.assign(item,{transcription:result.value, edits:result.edits});
    return {...item, transcription:result.reading, voix:result.model};
  }
  function status(item, travail) { item.travail=travail; emit('travail',{id:item.id,travail}); }
  function automatic(item) {
    const selected = installed.has(choice) ? choice : pc ? ['rapide', 'leger'].find(id => installed.has(id)) : installed.has('precis') ? 'precis' : [...installed][0];
    if (selected) window.transcrire.transcrire(item.id,selected,{}).catch(()=>{});
    else status(item,'sans_modele');
    return item;
  }
  // Capture synthétique à la place de getDisplayMedia : une vraie piste vidéo et une vraie piste son.
  navigator.mediaDevices.getDisplayMedia = async ({ audio }) => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 640, height: 360 });
    const c = canvas.getContext('2d');
    let frame = 0;
    setInterval(() => { c.fillStyle = `hsl(${frame++ % 360} 40% 60%)`; c.fillRect(0, 0, 640, 360); c.fillStyle = '#fff'; c.font = '28px sans-serif'; c.fillText('Mire de recette ' + frame, 40, 180); }, 66);
    const stream = canvas.captureStream(15);
    if (audio && scenario !== 'son-refuse') {
      const ctx = new AudioContext(), osc = ctx.createOscillator(), gain = ctx.createGain(), dest = ctx.createMediaStreamDestination();
      gain.gain.value = scenario === 'silence' ? 0 : 0.2; osc.connect(gain).connect(dest); osc.start();
      const track = dest.stream.getAudioTracks()[0];
      if (scenario === 'son-muet') track.stop();
      (metrics.sourcesSynthetiques ||= []).push(['ordinateur', track]);
      stream.addTrack(track);
    }
    return stream;
  };
  navigator.mediaDevices.getUserMedia = async () => {
    const ctx = new AudioContext(), osc = ctx.createOscillator(), gain = ctx.createGain(), dest = ctx.createMediaStreamDestination();
    osc.frequency.value = 220; gain.gain.value = 0.1; osc.connect(gain).connect(dest); osc.start();
    (metrics.sourcesSynthetiques ||= []).push(['micro', dest.stream.getAudioTracks()[0]]);
    return dest.stream;
  };
  navigator.mediaDevices.enumerateDevices = async () => [{ kind: 'audioinput', deviceId: 'micro-fictif', label: 'Micro USB (fictif)' }];
  if (navigator.clipboard) navigator.clipboard.writeText = async text => { metrics.copies.push(text.length); };

  let current = null;
  window.transcrire = {
    infos: async () => ({ plateforme: 'darwin', version: '0.3.0', bibliotheque: '/Users/personne/Documents/Expect Transcription', synchro: scenario === 'synchro' ? 'OneDrive' : null }),
    licences: async () => { metrics.etats.push('licences'); return true; },
    ecrire: async () => { metrics.etats.push('ecrire'); return true; },
    cheminDe: file => '/Users/personne/Téléchargements/' + file.name,
    importer: async ({ chemin }) => {
      const name = chemin.split('/').pop(), id = '2026-11-02 14h20 — ' + name.replace(/\.[^.]+$/, '');
      add(id, { age: 0, duree: 0, etat: 'preparation', origine: 'fichier', image: false });
      Object.assign(items.get(id), { titre: name.replace(/\.[^.]+$/, ''), nom_origine: name, fichier_source: /\.(mp4|mov|webm)$/i.test(name) ? null : 'source' + name.slice(name.lastIndexOf('.')).toLowerCase(), fichiers: { video: 0, audio: 0, json: 0, text: 0, source: 1e6 }, octets: 1e6 });
      metrics.etats.push('import:' + name);
      return items.get(id);
    },
    commencerConversion: async id => { metrics.copie = []; items.get(id).debut_conversion = metrics.audio; return { compresser: !items.get(id).fichier_source || /\.(wav|flac)$/.test(items.get(id).fichier_source) }; },
    envoyerConversion: (_id, chunk) => { metrics.audio += chunk.byteLength; },
    envoyerCopie: (_id, chunk) => { metrics.copie.push(new Uint8Array(chunk.slice(0))); },
    terminerConversion: async (id, options) => {
      const item = items.get(id); item.fichiers.audio = Math.max(45, metrics.audio); metrics.copieComplete = options?.copie === true;
      if (metrics.copieComplete) Object.assign(item, { fichier_source: 'source.opus', compresse: true });
      else if (!item.fichier_source) item.fichier_source = 'source.wav';
      item.duree_s = Math.round((metrics.audio - item.debut_conversion) / 32000);
      return automatic(Object.assign(item, { etat: 'enregistre' }));
    },
    abandonnerConversion: async id => { items.delete(id); return true; },
    chercher: async query => {
      const texts = await Promise.all([...items.values()].filter(item => item.transcription).map(item => projectItem(item)));
      return texts.flatMap(item => {
        const row = item.transcription.segments.find(s => s.texte.toLowerCase().includes(query.toLowerCase()));
        return row ? [{id:item.id, extrait:'…'+row.texte.slice(0,90)+'…'}] : [];
      });
    },
    profil: async () => Array.from({ length: 600 }, (_, i) => Math.round((0.25 + 0.55 * Math.abs(Math.sin(i / 7)) * (0.6 + 0.4 * Math.sin(i / 41))) * 100) / 100),
    demanderMicro: async () => true,
    ouvrirReglages: async kind => { metrics.etats.push('reglages:' + kind); return true; },
    commencer: async ({ titre, sourceId, image, sonOrdinateur, micro }) => {
      const id = '2026-11-02 14h05 — ' + titre;
      current = id;
      metrics.image = Boolean(image);
      add(id, { age: 0, duree: 0, etat: 'enregistrement', image: Boolean(image) });
      items.get(id).titre = titre; items.get(id).source = !image ? 'son' : sourceId.startsWith('screen:') ? 'ecran' : 'fenetre';
      items.get(id).sons = { ordinateur: Boolean(sonOrdinateur), micro: Boolean(micro) };
      return items.get(id);
    },
    envoyerVideo: (_id, chunk) => { metrics.video += chunk.byteLength; },
    envoyerAudio: (_id, chunk) => { metrics.audio += chunk.byteLength; },
    envoyerPistes: (_id, chunk) => { metrics.pistes += chunk.byteLength; },
    signalerMicro: (_id, value) => { metrics.micro = value; },
    signalerEtat: state => { metrics.etats.push(state ? state.etat : 'aucun'); },
    terminer: async id => { const item = items.get(id); item.etat = 'enregistre'; item.duree_s = Math.round(metrics.audio / 32000); item.fichiers = { video: metrics.video, audio: metrics.audio, pistes: metrics.pistes ? metrics.pistes + 44 : 0, json: 0, text: 0 }; item.annulation_echo = metrics.micro && { ...metrics.micro, obtenu: metrics.micro.obtenu ?? 'true' }; current = null; return automatic(item); },
    annuler: async id => { items.delete(id); current = null; return true; },
    transcrire: async (id, modele, options = {}) => {
      const item = items.get(id);
      (metrics.transcriptions ||= []).push({ id, modele, options: structuredClone(options) });
      const token = {}; active.set(id,token); item.etat = 'transcription'; status(item,'en_cours');
      for (const value of [8, 23, 47, 71, 93]) { await sleep(scenario === 'lent' ? 1500 : 350); if (active.get(id)!==token) return; emit('transcription', { id, pourcentage: value }); }
      await sleep(200);
      if (active.get(id)!==token) return;
      if (!options.voix_seules && item.duree_s>=60) speeds[modele]=[{pistes:1,minutes:12,lent:false,n:1}];
      Object.assign(item, {etat:'transcrit',modele,transcription_s:12,transcription:{modele,segments,locuteurs:voices(),traitement:structuredClone(options)}});

      // Comme l'app : le son de travail est retiré une fois le texte obtenu, s'il y a un fichier compressé.
      if (item.fichiers.video > 0 || item.fichiers.source > 0) Object.assign(item, { compacte: true, archive_audio:{channels:2,order:['ordinateur','micro']} }, { fichiers: { ...item.fichiers, audio: 0, pistes: 0, archive:50000 } });
      item.fichiers.text = 2000; active.delete(id); status(item,'termine');
      return item;
    },
    arreterTranscription: async id => { active.delete(id);const item=items.get(id);item.etat='enregistre';status(item,'arrete'); },
    modifierLocuteurs: async(id,command) => projectItem(items.get(id),{command}),
    corrigerTexte: async(id,correction) => (await projectItem(items.get(id),{correction})).transcription,
    afficherNonAttribue: async value => { visible=value; },
    choisirModele: async id => { choice=id; },
    surEtatTranscription: fn => { listeners.travail.push(fn); return () => {}; },
    versions:async()=>[],
    sortieAudio:async()=>metrics.output || {name:'Enceintes fictives',transport:'bltn',data_source:'ispk'},
    liste: async () => [...items.values()].sort((a, b) => b.cree.localeCompare(a.cree)),
    detail: async id => { const item = items.get(id); if (!item) throw new Error('Enregistrement introuvable : il a peut-être été déplacé ou supprimé.'); return item.transcription ? projectItem(item) : {...item}; },
    renommer: async (id, titre) => Object.assign(items.get(id), { titre }),
    corbeille: async id => { items.delete(id); return true; },
    afficher: async () => true,
    exporter: async (id, options) => { const word = options?.donnees ? new Uint8Array(options.donnees) : null; (metrics.exports ||= []).push({ anonyme: Boolean(options?.anonyme), format: options?.format || 'txt', texte: options?.texte || '', octets: word?.length || 0, zip: Boolean(word && word[0] === 0x50 && word[1] === 0x4b) }); return '/Users/personne/Documents/' + items.get(id).titre + (options?.anonyme ? ' (anonymisé)' : '') + '.' + (options?.format || 'txt'); },
    modeles: async () => ({ dossier: '/Users/personne/Library/Application Support/Expect Transcription/modeles', recommande: pc ? 'rapide' : 'precis', choix:choice, non_attribue_visible:visible, memoire_go: pc ? 8 : 16,
      ordinateur: pc ? { memoire_go: 8, coeurs: 8, processeur: 'Intel Core i5-8265U (fictif)', puce_apple: false, carte_graphique: 'Intel (fictif)', carte_utilisee: false,
        conseil: { id: 'rapide', raison: 'Ce modèle limite la mémoire utilisée pour transcrire avec le processeur.' } }
      : { memoire_go: 16, coeurs: 10, processeur: 'Apple M2 Pro (fictif)', puce_apple: true, carte_graphique: 'Apple M2 Pro (fictif)', carte_utilisee: true,
        conseil: { id: 'precis', raison: 'Ce Mac dispose d’au moins 8 Go de mémoire et sa puce graphique accélère la transcription.' } },
      telechargement: downloading, detection_parole: { octets: 885098, installe: installed.size > 0 && scenario !== 'vad-ecarte' }, locuteurs: { octets: 34274077, installe: installed.size > 0 && scenario !== 'sans-locuteurs' },
      modeles: catalog.map((model,i) => ({ ...model, vitesses:speeds[model.id] || [], plus_leger:catalog[i+1]?.id, installe: installed.has(model.id), partiel: downloading?.id === model.id ? downloading.recu : 0,
        propose: !(pc && model.id === 'precis'), ...(pc && model.id === 'precis' ? { non_propose: 'Sur un ordinateur où le processeur fait seul le calcul, Précis est trop lent : il n’est pas proposé ici.' } : {}) })) }),
    telecharger: async id => {
      const model = catalog.find(item => item.id === id);
      downloading = { id, recu: 0, total: model.octets };
      for (const part of [0.1, 0.35, 0.6, 0.85, 1]) { await sleep(400); downloading.recu = Math.round(model.octets * part); emit('modele', { id, etape: 'telechargement', recu: downloading.recu, total: model.octets }); }
      emit('modele', { id, etape: 'verification', recu: model.octets, total: model.octets }); await sleep(300);
      downloading = null; installed.add(id); for(const item of items.values()) if(item.travail==='sans_modele')automatic(item); emit('modele', { id, etape: 'installe', recu: model.octets, total: model.octets });
      return window.transcrire.modeles();
    },
    pauseTelechargement: async () => true,
    importerModele: async () => window.transcrire.modeles(),
    retirerModele: async id => { installed.delete(id); return window.transcrire.modeles(); },
    icones: async () => true,
    quitter: () => { metrics.etats.push('quitter'); },
    surProgressionTranscription: fn => { listeners.transcription.push(fn); return () => {}; },
    surProgressionModele: fn => { listeners.modele.push(fn); return () => {}; },
    surCommande: fn => { listeners.commande.push(fn); return () => {}; },
    surAlerte: () => () => {},
    surAttenteConversion: () => () => {},
    media: () => '/__fixture/cours.wav'
  };
  window.__commande = value => emit('commande', value);
})();
