// Modèles de transcription : téléchargement explicite, reprise par plages d'octets, empreinte vérifiée.
// Après installation, tout fonctionne hors ligne ; aucun enregistrement ne quitte l'ordinateur.
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app, net, shell } = require('electron');
const library = require('./library');

const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'modeles.json'), 'utf8'));
let current = null;

function folder() {
  const value = path.join(app.getPath('userData'), 'modeles');
  // Version 0.1 (Transcrire) : modèles déjà reçus repris tels quels, pour ne pas les retélécharger.
  // Cherché à côté du dossier de l'app, jamais ailleurs : un essai à données isolées ne touche rien du vrai système.
  const old = path.join(path.dirname(app.getPath('userData')), 'Transcrire', 'modeles');
  if (!fs.existsSync(value) && fs.existsSync(old) && fs.readdirSync(old).some(name => /^ggml-.*\.bin\.sha256$/.test(name))) {
    fs.mkdirSync(path.dirname(value), { recursive: true });
    try { fs.renameSync(old, value); } catch {}
  }
  fs.mkdirSync(value, { recursive: true });
  return value;
}

// Ce qui accompagne tout modèle de transcription : la détection de la parole et les deux modèles du repérage
// des locuteurs. Téléchargés avec le premier modèle, vérifiés de la même façon.
const COMPLEMENTS = [catalog.detection_parole, ...catalog.locuteurs];

function entry(id) {
  const model = COMPLEMENTS.find(item => item.id === id) || catalog.modeles.find(item => item.id === id);
  if (!model) throw new Error('Modèle inconnu.');
  return model;
}

function paths(model) {
  const final = path.join(folder(), model.fichier);
  return { final, part: final + '.part', marker: final + '.sha256' };
}

function size(file) {
  try { return fs.statSync(file).size; } catch { return 0; }
}

function installed(model) {
  const { final, marker } = paths(model);
  return size(final) === model.octets && fs.existsSync(marker) && fs.readFileSync(marker, 'utf8').trim() === model.sha256;
}

// Ce que l'ordinateur offre au moteur. Sur Mac à puce Apple, whisper.cpp calcule avec la puce graphique,
// qui partage la mémoire de l'ordinateur ; ailleurs (Windows, Mac Intel), le moteur livré calcule avec le
// processeur seul : la carte graphique est nommée, mais sa mémoire ne compte pas.
let gpuName = null;
async function graphics() {
  if (gpuName !== null) return gpuName;
  try {
    const info = await app.getGPUInfo('complete');
    const renderer = info?.auxAttributes?.glRenderer || '';
    // « ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11) » → « NVIDIA GeForce RTX 3060 »
    const inner = /ANGLE \(([^,]+),\s*([^,(]+)/.exec(renderer);
    gpuName = (inner ? inner[2] : renderer).replace(/ANGLE Metal Renderer:\s*/i, '').replace(/\s+(Direct3D|OpenGL|vs_|D3D).*$/i, '').trim();
  } catch { gpuName = ''; }
  return gpuName;
}

// Décision de Nicolas, 9 décembre 2026, après son essai sur un PC de 8 Go (Intel Core i5-8265U, carte graphique non
// utilisée) : Précis n'avait pas écrit un mot d'un fichier d'une heure après plus de dix minutes. Là où le processeur
// calcule seul (Windows, Mac Intel), Précis n'est plus proposé ; déjà installé, il ne sert plus et peut être retiré.
const appleChip = () => process.platform === 'darwin' && process.arch === 'arm64';
function offered(model, puce_apple = appleChip()) {
  return model.id !== 'precis' || puce_apple;
}
const NOT_OFFERED = 'Sur un ordinateur où le processeur fait seul le calcul, Précis est trop lent : il n’est pas proposé ici.';

// Le modèle utilisé quand rien n'est choisi : le conseillé, sinon le plus proche en allant vers les plus légers, puis
// les plus lourds. Avant le 9 décembre, c'était le premier installé du catalogue, donc Précis s'il était là.
function fallbackOrder(advised, puce_apple = appleChip()) {
  const list = catalog.modeles.filter(model => offered(model, puce_apple));
  const index = list.findIndex(model => model.id === advised);
  return index < 0 ? list : [...list.slice(index), ...list.slice(0, index).reverse()];
}

function recommendation({ memoire_octets, puce_apple }) {
  // 3,5 Gio (décision de Nicolas, 4 décembre) : un PC vendu « 4 Go » en annonce un peu moins et garde Rapide.
  if (memoire_octets < 3.5 * 2 ** 30) return { id: 'leger', raison: 'Cet ordinateur dispose de moins de 4 Go de mémoire.' };
  if (puce_apple && memoire_octets >= 8 * 2 ** 30) return { id: 'precis', raison: 'Ce Mac dispose d’au moins 8 Go de mémoire et sa puce graphique accélère la transcription.' };
  return { id: 'rapide', raison: puce_apple ? 'Ce Mac dispose de moins de 8 Go de mémoire.' : 'Ce modèle limite la mémoire utilisée pour transcrire avec le processeur.' };
}

function recordSpeed(id, seconds, measure) {
  if (!Number.isFinite(seconds) || seconds < 60 || !Number.isFinite(measure?.calcul_s) || measure.calcul_s <= 0 ||
      ![1, 2].includes(measure.pistes) || !catalog.modeles.some(model => model.id === id)) return;
  const vitesses = library.preferences().vitesses || {};
  const samples = vitesses[id] || [];
  vitesses[id] = [...samples, { duree_s: seconds, calcul_s: measure.calcul_s, pistes: measure.pistes }];
  library.updatePreferences({ vitesses });
}

function measuredSpeed(samples = []) {
  const speeds = [];
  for (const pistes of [1, 2]) {
    const ratios = samples.filter(row => row.pistes === pistes && row.duree_s >= 60 && row.calcul_s > 0)
      .map(row => row.calcul_s / row.duree_s).sort((a, b) => a - b);
    if (!ratios.length) continue;
    const middle = Math.floor(ratios.length / 2);
    const median = ratios.length % 2 ? ratios[middle] : (ratios[middle - 1] + ratios[middle]) / 2;
    speeds.push({ pistes, minutes: Math.max(1, Math.round(60 * median)), lent: median > 1, n: ratios.length });
  }
  return speeds;
}

function preferred() {
  const choice = library.preferences().modele;
  const advised = recommendation({ memoire_octets: os.totalmem(), puce_apple: appleChip() }).id;
  const order = fallbackOrder(advised), chosen = order.find(model => model.id === choice);
  return [chosen, ...order].find(model => model && installed(model)) || null;
}

/** Vrai si ce modèle peut transcrire sur cet ordinateur. */
function usable(id) {
  const model = catalog.modeles.find(item => item.id === id);
  return Boolean(model && offered(model));
}

function choose(id) {
  const model = catalog.modeles.find(item => item.id === id);
  if (!model) throw new Error('Choisissez un modèle de transcription.');
  if (!offered(model)) throw new Error(NOT_OFFERED);
  library.updatePreferences({ modele: id });
}

async function computer() {
  const cpus = os.cpus();
  const value = {
    memoire_go: Math.round(os.totalmem() / 2 ** 30), memoire_octets: os.totalmem(), coeurs: cpus.length,
    processeur: (cpus[0]?.model || '').replace(/\(R\)|\(TM\)|CPU|@.*$/gi, '').replace(/\s+/g, ' ').trim(),
    puce_apple: process.platform === 'darwin' && process.arch === 'arm64', plateforme: process.platform,
    carte_graphique: await graphics()
  };
  value.carte_utilisee = value.puce_apple;
  return { ...value, conseil: recommendation(value) };
}

async function status() {
  const ordinateur = await computer();
  const prefs = library.preferences();
  return {
    dossier: folder(),
    recommande: ordinateur.conseil.id, choix: prefs.modele || null, non_attribue_visible: prefs.non_attribue_visible !== false,
    ordinateur,
    memoire_go: ordinateur.memoire_go,
    telechargement: current ? { id: current.id, recu: current.received, total: current.total } : null,
    detection_parole: { ...catalog.detection_parole, installe: installed(catalog.detection_parole) },
    locuteurs: { installe: catalog.locuteurs.every(installed), octets: catalog.locuteurs.reduce((sum, item) => sum + item.octets, 0) },
    defaut: preferred()?.id || null,
    modeles: catalog.modeles.map((model, index) => ({ ...model, installe: installed(model), partiel: size(paths(model).part),
      propose: offered(model, ordinateur.puce_apple), ...(offered(model, ordinateur.puce_apple) ? {} : { non_propose: NOT_OFFERED }),
      vitesses: measuredSpeed(prefs.vitesses?.[model.id]), plus_leger: catalog.modeles[index + 1]?.id || null }))
  };
}

async function sha256(file) {
  const hash = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

async function verifyAndPlace(model, source, onProgress) {
  onProgress({ id: model.id, etape: 'verification', recu: model.octets, total: model.octets });
  const { final, part, marker } = paths(model);
  if (size(source) !== model.octets || (await sha256(source)) !== model.sha256) {
    if (source === part) fs.rmSync(part, { force: true });
    throw new Error('Le fichier reçu ne correspond pas au modèle attendu. Il a été écarté ; relancez le téléchargement.');
  }
  verified.delete(final);
  if (source === part) fs.renameSync(part, final); else fs.copyFileSync(source, final);
  fs.writeFileSync(marker, model.sha256 + '\n');
}

async function freeSpace(bytes) {
  const stats = await fs.promises.statfs(folder());
  const available = stats.bavail * stats.bsize;
  if (available < bytes + 300 * 2 ** 20) {
    throw new Error(`Place insuffisante : il faut ${Math.ceil(bytes / 2 ** 20)} Mo libres, plus une marge de 300 Mo.`);
  }
}

// Les erreurs réseau de Chromium (« net::ERR_… ») ne disent rien à la personne qui les lit : on dit quoi essayer.
function networkError(error) {
  const code = /net::(ERR_[A-Z0-9_]+)/.exec(String(error?.message || ''))?.[1];
  if (!code || error?.name === 'AbortError') return error;
  const text = /CERT|SSL|PROXY|TUNNEL|BLOCKED|ACCESS_DENIED/.test(code)
    ? 'Ce réseau bloque le site des modèles (Hugging Face), comme souvent dans les universités et les entreprises. Essayez un autre Wi-Fi ou le partage de connexion de votre téléphone, puis cliquez sur Reprendre.'
    : /INTERNET_DISCONNECTED|NAME_NOT_RESOLVED|ADDRESS_UNREACHABLE|NETWORK_CHANGED|NETWORK_IO_SUSPENDED|CONNECTION_|TIMED_OUT/.test(code)
      ? 'La connexion à Internet s’est coupée. Vérifiez le Wi-Fi, puis cliquez sur Reprendre : le téléchargement repart où il s’était arrêté.'
      : 'Le téléchargement s’est interrompu. Cliquez sur Reprendre : il repart où il s’était arrêté.';
  return Object.assign(new Error(`${text} (${code})`), { code });
}
const STATUS = {
  403: 'Ce réseau ou le site des modèles refuse le téléchargement. Essayez un autre Wi-Fi ou le partage de connexion de votre téléphone ; le fichier partiel est conservé.',
  407: 'Ce réseau demande un identifiant pour sortir sur Internet (proxy). Essayez un autre Wi-Fi ou le partage de connexion de votre téléphone ; le fichier partiel est conservé.'
};

async function fetchInto(model, onProgress, signal) {
  const { part } = paths(model);
  let offset = size(part);
  if (offset > model.octets) { fs.rmSync(part); offset = 0; }
  if (offset === model.octets) return;
  await freeSpace(model.octets - offset);
  // L'adresse est redemandée à chaque reprise : la redirection vers le CDN expire.
  const response = await net.fetch(model.url, { headers: offset ? { Range: `bytes=${offset}-` } : {}, signal }).catch(error => { throw networkError(error); });
  // Une redirection ne peut pas faire passer d'https à http (les adresses du catalogue sont en https).
  if (new URL(response.url || model.url).protocol !== new URL(model.url).protocol) throw new Error('Le serveur de modèles a redirigé vers une adresse non sécurisée : téléchargement arrêté.');
  if (response.status === 416) { fs.rmSync(part, { force: true }); throw new Error('Le fichier partiel ne correspondait plus au modèle : il a été écarté. Relancez le téléchargement.'); }
  if (offset && response.status === 200) offset = 0;
  else if (!response.ok) throw new Error(STATUS[response.status] || `Le serveur de modèles a répondu ${response.status}. Réessayez plus tard ; le fichier partiel est conservé.`);
  else if (offset && !(response.headers.get('content-range') || '').startsWith(`bytes ${offset}-`)) {
    // Une reprise dont la plage n'est pas celle demandée ne s'ajoute pas au partiel : on repart de zéro.
    await response.body?.cancel();
    fs.rmSync(part, { force: true });
    return fetchInto(model, onProgress, signal);
  }
  const stream = fs.createWriteStream(part, { flags: offset ? 'a' : 'w' });
  let failure = null;
  stream.on('error', error => { failure = error; });
  const reader = response.body.getReader();
  let received = offset, last = 0;
  try {
    for (;;) {
      if (failure) throw new Error(failure.code === 'ENOSPC' ? 'Le disque est plein : téléchargement arrêté, le fichier partiel est conservé.' : 'L’écriture du modèle a échoué : téléchargement arrêté.');
      const { done, value } = await reader.read().catch(error => { throw networkError(error); });
      if (done) break;
      received += value.length;
      // Jamais plus que la taille attendue : un serveur ou un intermédiaire qui en envoie davantage est arrêté.
      if (received > model.octets) throw new Error('Le serveur envoie plus que la taille du modèle : téléchargement arrêté, fichier écarté.');
      // Les deux écouteurs sont retirés à chaque fois : sinon ils s'accumulent sur un long téléchargement.
      if (!stream.write(value)) await new Promise(resolve => {
        const done = () => { stream.off('drain', done); stream.off('error', done); resolve(); };
        stream.on('drain', done); stream.on('error', done);
      });
      if (current) current.received = received;
      if (Date.now() - last > 250) { last = Date.now(); onProgress({ id: model.id, etape: 'telechargement', recu: received, total: model.octets }); }
    }
  } catch (error) {
    if (received > model.octets) { await new Promise(resolve => stream.end(resolve)); fs.rmSync(part, { force: true }); throw error; }
    throw error;
  } finally {
    if (!stream.closed) await new Promise(resolve => stream.end(resolve));
  }
}

async function download(id, onProgress) {
  if (current) throw new Error('Un téléchargement est déjà en cours.');
  const model = entry(id);
  if (catalog.modeles.includes(model) && !offered(model)) throw new Error(NOT_OFFERED);
  const controller = new AbortController();
  current = { id, controller, received: size(paths(model).part), total: model.octets };
  try {
    for (const item of [...COMPLEMENTS, model]) {
      if (installed(item)) continue;
      await fetchInto(item, item === model ? onProgress : () => {}, controller.signal);
      await verifyAndPlace(item, paths(item).part, item === model ? onProgress : () => {});
    }
    onProgress({ id, etape: 'installe', recu: model.octets, total: model.octets });
  } catch (error) {
    if (controller.signal.aborted) {
      onProgress({ id, etape: 'pause', recu: size(paths(model).part), total: model.octets });
      return status();
    }
    throw error;
  } finally {
    current = null;
  }
  return status();
}

function pause() {
  current?.controller.abort();
}

// Pour une salle sans réseau : le même fichier apporté sur une clé, vérifié de la même façon.
// Sur un réseau qui bloque Hugging Face, le modèle et ses compléments peuvent venir d'une clé USB : chaque fichier
// est reconnu par sa taille parmi le modèle choisi et les compléments, puis contrôlé par son empreinte complète.
async function importFile(id, sources) {
  const model = entry(id);
  if (catalog.modeles.includes(model) && !offered(model)) throw new Error(NOT_OFFERED);
  const list = Array.isArray(sources) ? sources : [sources];
  const candidates = catalog.modeles.includes(model) ? [model, ...COMPLEMENTS] : [model];
  const matched = list.map(source => {
    const item = candidates.find(candidate => candidate.octets === fs.statSync(source).size);
    if (!item) throw new Error(`« ${path.basename(source)} » n’est ni le modèle ${model.nom || model.id} ni l’un de ses compléments : aucun fichier n’a été ajouté.`);
    return [item, source];
  });
  for (const [item, source] of matched) await verifyAndPlace(item, source, () => {});
  return status();
}

async function remove(id) {
  const model = entry(id);
  const { final, part, marker } = paths(model);
  verified.delete(final);
  for (const file of [final, part]) if (fs.existsSync(file)) await shell.trashItem(file);
  fs.rmSync(marker, { force: true });
  return status();
}

// Avant de donner un fichier au moteur, son empreinte complète est recalculée, une fois par session et de
// nouveau dès que le fichier a changé sur le disque (autre inode, taille, date de modification ou de statut) :
// un fichier remplacé, même de taille et de marque identiques, n'est jamais donné au moteur. Vaut pour le
// modèle de transcription comme pour la détection de la parole.
const verified = new Map();
const identity = file => { const s = fs.statSync(file); return `${s.ino}:${s.size}:${s.mtimeMs}:${s.ctimeMs}`; };
async function checked(model) {
  const { final, marker } = paths(model);
  if (verified.get(final) === identity(final)) return true;
  verified.delete(final);
  const before = identity(final);
  if ((await sha256(final)) !== model.sha256 || identity(final) !== before) { fs.rmSync(marker, { force: true }); return false; }
  verified.set(final, before);
  return true;
}

async function verifiedPath(id) {
  const model = entry(id);
  if (!installed(model)) throw new Error('Ce modèle n’est pas encore installé.');
  if (!(await checked(model))) throw new Error('Le fichier du modèle a été modifié depuis son installation. Retéléchargez-le depuis la page Transcription.');
  return paths(model).final;
}

// La détection de la parole n'est qu'une aide : un fichier changé est écarté (et retéléchargé avec le
// prochain modèle) ; la transcription se fait alors sans elle, et l'app le dit.
async function vadPath() {
  const model = catalog.detection_parole;
  if (!installed(model)) return { chemin: null, ecarte: false };
  return (await checked(model)) ? { chemin: paths(model).final, ecarte: false } : { chemin: null, ecarte: true };
}

// Les deux modèles du repérage des locuteurs, vérifiés ; un fichier changé est écarté (retéléchargé avec le
// prochain modèle) et le texte se fait alors sans locuteurs.
async function speakerPaths() {
  if (!catalog.locuteurs.every(installed)) return { chemins: null, ecarte: false };
  for (const model of catalog.locuteurs) if (!(await checked(model))) return { chemins: null, ecarte: true };
  return { chemins: Object.fromEntries(catalog.locuteurs.map(model => [model.id, paths(model).final])), ecarte: false };
}

module.exports = { networkError, status, download, pause, importFile, remove, verifiedPath, vadPath, speakerPaths, computer, catalog, sha256, recommendation, recordSpeed, measuredSpeed, preferred, choose, usable, fallbackOrder };
