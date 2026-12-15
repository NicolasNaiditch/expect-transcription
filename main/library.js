// Les enregistrements sont des dossiers lisibles dans Documents/Expect Transcription : rien n'est caché.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app, shell } = require('electron');

const sourceArchive = require('./source-archive');
const { project, reading } = require('./speaker-edits');
const textEdits = require('./text-edits');
const INFO = 'infos.json';
const FILES = { corrections: 'corrections-texte.json', video: 'enregistrement.webm', audio: 'audio-16k.wav', pistes: 'pistes-16k.wav', archive: 'pistes.wav.gz', versions: 'transcription-versions.json', profil: 'profil-son.json', json: 'transcription.json', text: 'transcription.txt', copie: 'source-compressee.part' };
const FOLDER = 'Expect Transcription';
// Fichiers qu'on peut déposer. Tous passent par l'interface (décodeurs de Chromium, isolés) qui en écrit
// le WAV 16 kHz : le moteur ne lit jamais un fichier venu d'ailleurs. Les types servent aussi à la lecture.
const IMPORTS = {
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.flac': 'audio/flac', '.ogg': 'audio/ogg', '.opus': 'audio/ogg',
  '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm'
};
const VIDEO = new Set(['.mp4', '.mov', '.webm']);
// Déposés sans compression : rangés en Opus, une copie dix fois plus légère (voir adoptCopy).
const UNCOMPRESSED = new Set(['.wav', '.flac']);
// Premiers octets attendus pour chaque type : un fichier renommé n'entre pas.
const SIGNATURES = {
  '.mp3': head => head.startsWith('ID3') || (head.charCodeAt(0) === 0xff && (head.charCodeAt(1) & 0xe0) === 0xe0),
  '.wav': head => head.startsWith('RIFF') && head.slice(8, 12) === 'WAVE',
  '.flac': head => head.startsWith('fLaC'),
  '.ogg': head => head.startsWith('OggS'), '.opus': head => head.startsWith('OggS'),
  '.m4a': head => head.slice(4, 8) === 'ftyp', '.mp4': head => head.slice(4, 8) === 'ftyp', '.mov': head => ['ftyp', 'moov', 'mdat', 'wide', 'free'].includes(head.slice(4, 8)),
  '.webm': head => head.startsWith('\x1a\x45\xdf\xa3'),
  '.aac': head => head.startsWith('ID3') || (head.charCodeAt(0) === 0xff && (head.charCodeAt(1) & 0xf6) === 0xf0)
};
// Un conteneur MP4 (« ftyp ») peut porter une image quel que soit son nom. Seules ces marques annoncent un son
// seul ; toute autre (isom, mp42, qt…) passe par le chemin des vidéos, qui ne garde que le son (audit du 11 décembre).
const AUDIO_BRANDS = new Set(['M4A ', 'M4B ', 'M4P ', 'F4A ', 'F4B ']);
function ftypKind(head) {
  if (head.slice(4, 8) !== 'ftyp') return null;
  return AUDIO_BRANDS.has(head.slice(8, 12)) ? '.m4a' : '.mp4';
}
// Le format que disent les premiers octets, quand l'extension ment : un MP4 nommé .mp3, fréquent à la sortie
// d'une visio ou d'un enregistreur en ligne. Rien de reconnu : null, et le fichier est refusé.
function realExtension(head) {
  const b0 = head.charCodeAt(0), b1 = head.charCodeAt(1), atom = head.slice(4, 8);
  if (head.startsWith('RIFF') && head.slice(8, 12) === 'WAVE') return '.wav';
  if (head.startsWith('fLaC')) return '.flac';
  if (head.startsWith('OggS')) return '.ogg';
  if (head.startsWith('\x1a\x45\xdf\xa3')) return '.webm';
  if (atom === 'ftyp') return '.m4a';
  if (['moov', 'mdat', 'wide', 'free'].includes(atom)) return '.mov';
  if (b0 === 0xff && (b1 & 0xf6) === 0xf0) return '.aac';
  if (head.startsWith('ID3') || (b0 === 0xff && (b1 & 0xe0) === 0xe0)) return '.mp3';
  return null;
}

function root() {
  const folder = path.join(app.getPath('documents'), FOLDER);
  fs.mkdirSync(folder, { recursive: true });
  return folder;
}

// Version 0.1 : l'app s'appelait Transcrire et rangeait tout dans Documents/Transcrire. Le dossier est
// renommé une fois, s'il est seul et s'il vient bien de l'app (un enregistrement avec son infos.json) ;
// jamais fusionné ni écrasé.
function migrate() {
  const old = path.join(app.getPath('documents'), 'Transcrire'), current = path.join(app.getPath('documents'), FOLDER);
  if (!fs.existsSync(old) || fs.existsSync(current)) return;
  try {
    const ours = fs.readdirSync(old, { withFileTypes: true }).some(entry => entry.isDirectory() && fs.existsSync(path.join(old, entry.name, INFO)));
    if (ours) fs.renameSync(old, current);
  } catch {}
}

// Documents est souvent synchronisé (OneDrive sous Windows, iCloud sur Mac) : les fichiers partent alors
// dans un nuage. On ne peut pas l'empêcher d'ici, mais on le dit.
function synchro() {
  const documents = app.getPath('documents');
  let real = documents;
  try { real = fs.realpathSync(documents); } catch {}
  if (/onedrive/i.test(real)) return 'OneDrive';
  if (/Mobile Documents|CloudDocs/i.test(real) || (process.platform === 'darwin' && fs.existsSync(path.join(os.homedir(), 'Library', 'Mobile Documents', 'com~apple~CloudDocs', 'Documents')))) return 'iCloud';
  return null;
}

// Un fichier lu ou écrit dans un enregistrement est un vrai fichier de son dossier : ni lien symbolique, ni
// jonction, ni chemin qui ressort ailleurs une fois résolu. Absent, il sera écrit par l'app.
function own(folder, name) {
  const target = path.join(folder, name);
  let stats;
  try { stats = fs.lstatSync(target); } catch { return target; }
  if (!stats.isFile() || fs.realpathSync(path.dirname(target)) !== fs.realpathSync(folder)) throw new Error('Fichier inconnu.');
  return target;
}

// Un identifiant est le nom d'un dossier direct de la bibliothèque, jamais un chemin, et ce dossier est un
// vrai dossier (pas un lien vers un autre endroit du disque). La bibliothèque elle-même peut être un lien.
function folderOf(id) {
  if (typeof id !== 'string' || !id || id !== path.basename(id) || id.startsWith('.')) throw new Error('Enregistrement inconnu.');
  const folder = path.join(root(), id);
  let stats = null;
  try { stats = fs.lstatSync(folder); } catch {}
  if (!stats?.isDirectory() || !fs.existsSync(own(folder, INFO))) throw new Error('Enregistrement introuvable : il a peut-être été déplacé ou supprimé.');
  if (path.dirname(fs.realpathSync(folder)) !== fs.realpathSync(root())) throw new Error('Enregistrement inconnu.');
  return folder;
}

function readInfo(folder) {
  return JSON.parse(fs.readFileSync(own(folder, INFO), 'utf8'));
}

function writeInfo(folder, value) {
  atomic(own(folder, INFO), value);
  return value;
}

function slug(title) {
  return title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Enregistrement';
}

function stamp(date) {
  const pad = value => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}h${pad(date.getMinutes())}`;
}

function create({ title, source, sounds, image = true, origine = 'enregistrement', extra = {} }) {
  const now = new Date();
  const base = `${stamp(now)} — ${slug(title)}`;
  let id = base;
  for (let index = 2; fs.existsSync(path.join(root(), id)); index += 1) id = `${base} (${index})`;
  const folder = path.join(root(), id);
  fs.mkdirSync(folder);
  return writeInfo(folder, { id, titre: title, cree: now.toISOString(), etat: 'enregistrement', origine, source, sons: sounds, image, duree_s: 0, ...extra });
}

function size(file) {
  try { return fs.statSync(file).size; } catch { return 0; }
}

function describe(folder) {
  const info = readInfo(folder);
  if (typeof info.cree !== 'string' || typeof info.titre !== 'string') throw new Error('infos.json incomplet');
  const files = Object.fromEntries(Object.entries(FILES).map(([key, name]) => [key, size(path.join(folder, name))]));
  if (info.fichier_source) files.source = size(path.join(folder, info.fichier_source));
  // Avant la version 0.2, toute capture gardait l'image.
  return { origine: 'enregistrement', image: true, ...info, dossier: folder, fichiers: files, octets: Object.values(files).reduce((a, b) => a + b, 0) };
}

// Un dossier abîmé (infos.json illisible ou incomplet) est ignoré, jamais bloquant.
function list() {
  return fs.readdirSync(root(), { withFileTypes: true })
    .filter(entry => entry.isDirectory() && !entry.name.startsWith('.') && fs.existsSync(path.join(root(), entry.name, INFO)))
    .map(entry => { try { return describe(path.join(root(), entry.name)); } catch { return null; } })
    .filter(Boolean)
    .sort((a, b) => b.cree.localeCompare(a.cree));
}

function get(id) { return describe(folderOf(id)); }

function update(id, changes) {
  const folder = folderOf(id);
  return writeInfo(folder, { ...readInfo(folder), ...changes });
}

function file(id, key) {
  const folder = folderOf(id);
  if (key === 'source') {
    // Le nom vient d'infos.json : seul un « source.<extension connue> » du dossier est accepté.
    const name = readInfo(folder).fichier_source;
    if (typeof name !== 'string' || !/^source\.[a-z0-9]{2,4}$/.test(name) || !IMPORTS[path.extname(name)]) throw new Error('Fichier inconnu.');
    return own(folder, name);
  }
  if (!FILES[key]) throw new Error('Fichier inconnu.');
  return own(folder, FILES[key]);
}


// Ce que lit le moteur : toujours le WAV 16 kHz écrit par l'app elle-même.
function forEngine(id) {
  const wav = file(id, 'audio');
  if (size(wav) <= 44) throw new Error('Le son de cet enregistrement n’est pas prêt. Pour un fichier déposé, déposez-le de nouveau.');
  return wav;
}

function transcript(id) {
  const target = file(id, 'json');
  return fs.existsSync(target) ? project(JSON.parse(fs.readFileSync(target, 'utf8'))) : null;
}

// Un fichier déposé est copié dans son dossier : l'original ne bouge pas. Le chemin vient de la fenêtre :
// fichier local seulement (pas de partage réseau), réel, et dont les premiers octets disent le bon type.
function importFile(chemin) {
  if (typeof chemin !== 'string' || !path.isAbsolute(chemin) || /^(\\\\|\/\/)/.test(chemin)) throw new Error('Ce fichier n’est pas sur cet ordinateur. Copiez-le d’abord dans un dossier local.');
  let source;
  try { source = fs.realpathSync(chemin); } catch { throw new Error('Fichier introuvable.'); }
  let extension = path.extname(source).toLowerCase();
  if (!IMPORTS[extension]) throw new Error('Ce type de fichier n’est pas pris en charge. Formats acceptés : MP3, M4A, WAV, MP4, MOV, WEBM, OGG, OPUS, FLAC, AAC.');
  const stats = fs.statSync(source);
  if (!stats.isFile() || !stats.size) throw new Error('Ce fichier est vide ou illisible.');
  const head = Buffer.alloc(12), handle = fs.openSync(source, 'r');
  try { fs.readSync(handle, head, 0, 12, 0); } finally { fs.closeSync(handle); }
  if (!SIGNATURES[extension](head.toString('latin1'))) {
    // L'extension ment mais le contenu est un format accepté : il est rangé sous son vrai format.
    extension = realExtension(head.toString('latin1'));
    if (!extension) throw new Error('Ce fichier n’est ni un son ni une vidéo lisible : son contenu ne correspond à aucun format accepté (MP3, M4A, WAV, MP4, MOV, WEBM, OGG, OPUS, FLAC, AAC).');
  }
  // Un MP4 nommé .mp3 ou .m4a, ou un M4A nommé .mp4 : rangé selon la marque de son conteneur.
  if (['.m4a', '.mp4'].includes(extension)) extension = ftypKind(head.toString('latin1')) || extension;
  const title = path.basename(source, path.extname(source)).slice(0, 120) || 'Fichier';
  const video = VIDEO.has(extension);
  const info = create({ title, source: 'fichier', sounds: null, image: false, origine: 'fichier',
    extra: { ...(video ? { depot_video: true } : { fichier_source: 'source' + extension }),
      nom_origine: path.basename(source), etat: 'preparation', duree_s: 0 } });
  // La fenêtre lit le fichier déposé directement. Aucune image n’entre dans la bibliothèque.
  if (video) return get(info.id);
  try {
    fs.copyFileSync(source, path.join(folderOf(info.id), info.fichier_source));
  } catch (error) {
    shell.trashItem(folderOf(info.id)).catch(() => {});
    throw new Error('La copie du fichier a échoué : ' + (error.code === 'ENOSPC' ? 'place insuffisante sur le disque.' : 'le fichier n’a pas pu être lu.'));
  }
  return get(info.id);
}

function compressible(id) {
  const info = readInfo(folderOf(id));
  return Boolean(info.depot_video || UNCOMPRESSED.has(path.extname(info.fichier_source || '')));
}

// La copie Opus écrite pendant la préparation remplace la copie d'origine d'un WAV ou d'un FLAC, si elle est
// complète et plus légère ; sinon elle est retirée et la copie d'origine reste. L'original, lui, n'a pas bougé.
function adoptCopy(id, complete) {
  const folder = folderOf(id), copy = file(id, 'copie');
  if (readInfo(folder).depot_video) {
    const opus = complete && size(copy) > 0;
    const name = opus ? 'source.opus' : 'source.wav';
    if (opus) fs.renameSync(copy, own(folder, name));
    else {
      fs.copyFileSync(forEngine(id), own(folder, name));
      fs.rmSync(copy, { force: true });
    }
    return update(id, { fichier_source: name, compresse: opus });
  }
  const original = file(id, 'source');
  if (!complete || size(copy) <= 0 || size(copy) >= size(original)) {
    fs.rmSync(copy, { force: true });
    return readInfo(folder);
  }
  fs.renameSync(copy, own(folder, 'source.opus'));
  fs.rmSync(original, { force: true });
  return update(id, { fichier_source: 'source.opus', compresse: true });
}

// Recherche dans les textes : sans accents ni casse, avec un extrait autour de la première occurrence.
function fold(value) {
  return value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

function search(query) {
  const needle = fold(String(query || '').trim());
  if (needle.length < 2) return [];
  const found = [];
  for (const item of list()) {
    let target;
    try { target = file(item.id, 'text'); } catch { continue; }
    if (!fs.existsSync(target)) continue;
    const text = fs.readFileSync(target, 'utf8'), folded = fold(text);
    const at = folded.indexOf(needle);
    if (at < 0) continue;
    const start = Math.max(0, at - 60), end = Math.min(text.length, at + needle.length + 80);
    found.push({ id: item.id, extrait: (start ? '…' : '') + text.slice(start, end).replace(/\s+/g, ' ').trim() + (end < text.length ? '…' : '') });
  }
  return found;
}

// Profil du son pour le lecteur : niveau moyen de chaque tranche du WAV, lu par blocs ; après la
// transcription, celui qui a été gardé (le WAV n'est plus là).
function peaks(id, count = 600) {
  const wav = file(id, 'audio');
  const total = Math.floor((size(wav) - 44) / 2);
  if (total <= 0) {
    try { const kept = JSON.parse(fs.readFileSync(file(id, 'profil'), 'utf8')); if (Array.isArray(kept)) return kept.filter(Number.isFinite).slice(0, count); } catch {}
    return [];
  }
  if (total < count) return [];
  const per = Math.floor(total / count), handle = fs.openSync(wav, 'r'), buffer = Buffer.alloc(per * 2), values = [];
  try {
    for (let index = 0; index < count; index += 1) {
      fs.readSync(handle, buffer, 0, buffer.length, 44 + index * per * 2);
      let sum = 0;
      for (let offset = 0; offset < buffer.length; offset += 8) { const sample = buffer.readInt16LE(offset) / 32768; sum += sample * sample; }
      values.push(Math.sqrt(sum / (buffer.length / 8)));
    }
  } finally { fs.closeSync(handle); }
  const top = Math.max(...values, 1e-4);
  return values.map(value => Math.round(Math.min(1, value / top) * 100) / 100);
}

// La conservation ne retire aucun WAV avant une vérification complète et un manifeste durable.
async function compact(id) {
  const info = get(id), pistes = file(id, 'pistes'), audio = file(id, 'audio');
  const source = size(pistes) > 44 ? pistes : audio;
  if (size(source) <= 44) return info;
  const profile = peaks(id);
  if (profile.length) atomic(file(id, 'profil'), profile);
  const manifest = await sourceArchive.archive(source, file(id, 'archive'), source === pistes ? 2 : 1);
  update(id, { archive_audio: manifest, compacte: true });
  for (const key of ['audio', 'pistes']) fs.rmSync(file(id, key), { force: true });
  return get(id);
}

async function prepareTracks(id) {
  const info = get(id);
  if (size(file(id, 'pistes')) > 44) return { stereo: file(id, 'pistes'), temporary: false };
  if (size(file(id, 'audio')) > 44) return { audio: file(id, 'audio'), temporary: false };
  if (!info.archive_audio || !size(file(id, 'archive'))) throw new Error('Les pistes de cet ancien enregistrement ne sont plus disponibles. Elles ne peuvent pas être reconstruites depuis le mélange.');
  const key = info.archive_audio.channels === 2 ? 'pistes' : 'audio';
  await sourceArchive.restore(file(id, 'archive'), file(id, key), info.archive_audio);
  return { [key === 'pistes' ? 'stereo' : 'audio']: file(id, key), temporary: true };
}

async function releaseTracks(id, tracks) {
  if (!tracks?.temporary) return;
  const info=get(id);
  await sourceArchive.inspect(file(id,'archive'),info.archive_audio);
  fs.rmSync(tracks.stereo || tracks.audio,{force:true});
}

function atomic(target, value) {
  const temporary = own(path.dirname(target), path.basename(target) + '.tmp');
  const handle = fs.openSync(temporary, 'w', 0o600);
  try { fs.writeFileSync(handle, JSON.stringify(value, null, 2) + '\n'); fs.fsyncSync(handle); }
  finally { fs.closeSync(handle); }
  fs.renameSync(temporary, target);
}

// Réglages de cet ordinateur, indépendants du rangement et des versions d’un cours.
function preferences() {
  const file = path.join(app.getPath('userData'), 'reglages.json');
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return {}; throw error; }
}

function updatePreferences(changes) {
  const current = { ...preferences(), ...changes };
  atomic(path.join(app.getPath('userData'), 'reglages.json'), current);
  return current;
}

function versions(id) {
  const target = file(id, 'versions');
  return fs.existsSync(target) ? JSON.parse(fs.readFileSync(target, 'utf8')) : [];
}

function corrections(id) {
  const target = file(id, 'corrections');
  return fs.existsSync(target) ? JSON.parse(fs.readFileSync(target, 'utf8')) : {};
}

function readable(id, value = transcript(id)) {
  if (!value) return null;
  const edited = textEdits.apply(value, corrections(id)[value.version || 'legacy']);
  return reading(edited, preferences().non_attribue_visible !== false);
}

function transcriptText(id, value = readable(id)) {
  if (!value) return null;
  const info = get(id);
  const text = require('./diarizer').plainText(value.segments, value.locuteurs);
  return `${info.titre}\n${new Date(info.cree).toLocaleString('fr-FR')}\n\n${text}`;
}

function writeText(id, value = readable(id)) {
  const text = transcriptText(id, value);
  if (text === null) return;
  const target = file(id, 'text'), temporary = own(folderOf(id), 'transcription.txt.part');
  fs.writeFileSync(temporary, text, {mode:0o600});
  fs.renameSync(temporary, target);
}

function editText(id, command) {
  const value = transcript(id);
  if (!value || command?.version !== (value.version || 'legacy')) throw new Error('La transcription a changé. Rouvrez le passage.');
  const all = corrections(id), key = value.version || 'legacy';
  const next = textEdits.change(value.segments, all[key], command);
  const edited = reading(textEdits.apply(value, next), preferences().non_attribue_visible !== false);
  const target = file(id, 'corrections');
  atomic(target, { ...all, [key]: next });
  try { writeText(id, edited); }
  catch (error) { atomic(target, all); throw error; }
  return edited;
}

function showUnassigned(visible) {
  if (typeof visible !== 'boolean') throw new Error('Choix de visibilité inconnu.');
  updatePreferences({ non_attribue_visible: visible });
  for (const item of list()) if (item.fichiers.json) writeText(item.id);
}

function saveTranscript(id, value, newVersion = false, reuseTextFrom = null) {
  const current = transcript(id), projected = project(value);
  // Valider tous les rattachements avant d’écrire la nouvelle version.
  if (reuseTextFrom) {
    const all = corrections(id), next = textEdits.reattach(all[reuseTextFrom], projected.segments);
    if (next) { all[value.version] = next; atomic(file(id, 'corrections'), all); }
  }
  if (newVersion && current) {
    const history = versions(id);
    if (!history.some(v => v.version === current.version)) history.push(current);
    atomic(file(id, 'versions'), history);
  }
  atomic(file(id, 'json'), projected);
  writeText(id, readable(id, projected));
  return projected;
}

// Corbeille du système : récupérable, jamais un effacement définitif.
async function trash(id) {
  await shell.trashItem(folderOf(id));
}

function reveal(id) {
  const folder = folderOf(id);
  const info = readInfo(folder);
  const shown = [FILES.video, info.fichier_source, FILES.audio].filter(Boolean).map(name => path.join(folder, name)).find(fs.existsSync);
  shell.showItemInFolder(shown || folder);
}

// Après un arrêt brutal : l'en-tête WAV reprend la taille réelle, l'état dit « interrompu ».
function repair(fixWav) {
  for (const item of list()) {
    if (['en_attente', 'en_cours', 'sans_modele'].includes(item.travail)) {
      update(item.id, { travail: 'interrompu', note: 'Le traitement a été interrompu. Vous pouvez le relancer.' });
    }
    if (!['enregistrement', 'finalisation', 'transcription', 'preparation'].includes(item.etat)) continue;
    try { repairOne(item, fixWav); } catch {}
  }
}

function repairOne(item, fixWav) {
  const folder = item.dossier;
  if (item.etat === 'preparation') {
    // Préparation d'un fichier déposé interrompue : le WAV partiel (dérivé) est retiré, la copie reste.
    fs.rmSync(path.join(folder, FILES.audio), { force: true });
    fs.rmSync(path.join(folder, FILES.copie), { force: true });
    update(item.id, { etat: 'interrompu', note: 'La préparation du son a été interrompue. Déposez de nouveau le fichier pour la reprendre.' });
  } else if (item.etat !== 'transcription') {
    const samples = fixWav(path.join(folder, FILES.audio));
    fixWav(path.join(folder, FILES.pistes));
    update(item.id, { etat: 'interrompu', duree_s: Math.round(samples / 16000), note: 'Enregistrement arrêté de façon inattendue. Le fichier conservé peut être relu et transcrit.' });
  } else {
    update(item.id, { etat: transcript(item.id) ? 'transcrit' : 'enregistre', travail: 'interrompu', note: 'La transcription a été interrompue. Relancez-la quand vous voulez.' });
  }
}

module.exports = { root, migrate, synchro, create, list, get, update, file, forEngine, transcript, prepareTracks, releaseTracks, saveTranscript, versions, importFile, compressible, adoptCopy, search, peaks, compact, trash, reveal, repair, readable, transcriptText, showUnassigned, editText, preferences, updatePreferences, FILES, IMPORTS };
