// Repérage des locuteurs : sherpa-onnx (pyannote 3.0 pour les tours de parole, CAM++ pour reconnaître une
// même voix), dans un processus séparé comme whisper.cpp. Quand l'ordinateur et le micro ont été enregistrés
// tous les deux, chaque piste est traitée à part : les voix de la visio et celles de la pièce ne se mélangent
// pas. Le pipeline traite chaque source séparément ; les horaires natifs des mots permettent de découper
// les blocs qui traversent plusieurs tours. Une attribution ambiguë reste à vérifier, sans vote majoritaire.
// Aucun réseau ; les fichiers intermédiaires restent dans le dossier de l'enregistrement.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app } = require('electron');

const RATE = 16000;
// Banc du 3 novembre (banc/locuteurs.py) : de 0,6 à 0,8, voix justes des deux côtés ; 0,7 au milieu.
const THRESHOLD = 0.7;
const GROUPS = { ordinateur: 'Ordinateur', micro: 'Micro', voix: 'Voix' };
let job = null;

function binary() {
  const name = process.platform === 'win32' ? 'sherpa-onnx-offline-speaker-diarization.exe' : 'sherpa-onnx-offline-speaker-diarization';
  const candidates = app.isPackaged ? [path.join(process.resourcesPath, 'bin', name)]
    : [path.join(__dirname, '..', 'vendor', process.platform === 'win32' ? 'win' : 'mac', 'bin', name)];
  const found = candidates.find(candidate => fs.existsSync(candidate));
  if (!found) throw new Error('Le repérage des voix est absent de cette installation.');
  return found;
}

function environment() {
  const keep = process.platform === 'win32' ? ['SystemRoot', 'windir', 'TEMP', 'TMP', 'USERPROFILE'] : ['HOME', 'TMPDIR', 'LANG'];
  return Object.fromEntries(keep.filter(name => process.env[name]).map(name => [name, process.env[name]]));
}

// Lignes « 0.318 -- 6.865 speaker_00 » de sherpa-onnx ; tout le reste est ignoré.
function parse(output) {
  return [...output.matchAll(/^\s*(\d+(?:\.\d+)?) -- (\d+(?:\.\d+)?) speaker_(\d+)\s*$/gm)]
    .map(([, start, end, speaker]) => ({ debut: Number(start), fin: Number(end), voix: Number(speaker) }))
    .filter(turn => Number.isFinite(turn.debut) && turn.fin > turn.debut);
}

// Un nombre indiqué n'est pas tenu tel quel par sherpa-onnx : avec --clustering.num-clusters=N, une des N classes
// ne réunit souvent que des morceaux superposés, puis disparaît ; il rendait N - 1 voix, ou moins (banc du 15 décembre
// 2026 : 3 indiquées → 2, 4 → 3, 6 → 5, dans 5 groupes sur 7). L'app demande donc N, puis N + 1… jusqu'à N + 3 classes,
// et garde la première réponse qui montre au moins N voix qui durent (celles que le texte affiche : 8 s et plus,
// règle des voix brèves). Sinon, la réponse qui en montre le plus. Le seuil automatique ne change pas.
const EXTRA_CLASSES = 3;
function lasting(turns) {
  const seconds = new Map();
  for (const turn of turns) seconds.set(turn.voix, (seconds.get(turn.voix) || 0) + turn.fin - turn.debut);
  return [...seconds.values()].filter(value => value >= require('./speaker-edits').SHORT_VOICE_S).length;
}

async function diarize(wav, models, count = 0) {
  if (!Number.isInteger(count) || count < 0 || count > 16) throw new Error('Nombre de voix invalide.');
  if (count <= 1) return diarizeOnce(wav, models, count);
  let best = null;
  for (let classes = count; classes <= count + EXTRA_CLASSES; classes += 1) {
    const turns = await diarizeOnce(wav, models, classes);
    if (!best || lasting(turns) > lasting(best)) best = turns;
    if (lasting(turns) >= count) return turns;
  }
  return best;
}

// Comme pour whisper.cpp : dossier de l'enregistrement comme dossier de travail, chemins relatifs (titres et
// noms d'utilisateur hors de la page de code de Windows).
function diarizeOnce(wav, models, count = 0) {
  if (job) throw new Error('Un repérage des voix est déjà en cours.');
  const cwd = fs.realpathSync(path.dirname(wav)), rel = file => path.relative(cwd,path.join(fs.realpathSync(path.dirname(file)),path.basename(file)));
  const threads = String(Math.max(1, Math.min(4, os.cpus().length - 1)));
  const args = [`--segmentation.pyannote-model=${rel(models.segmentation)}`, `--embedding.model=${rel(models.empreinte)}`,
    `--clustering.cluster-threshold=${THRESHOLD}`, `--segmentation.num-threads=${threads}`, `--embedding.num-threads=${threads}`, rel(wav)];
  if (count) args.splice(args.length - 1, 0, `--clustering.num-clusters=${count}`);
  return new Promise((resolve, reject) => {
    const child = spawn(binary(), args, { cwd, env: environment(), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    job = { child, cancelled: false };
    let output = '', tail = '';
    child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
    child.stdout.on('data', text => { if (output.length < 8e6) output += text; });
    child.stderr.on('data', text => { tail = (tail + text).slice(-2000); });
    child.on('error', error => { job = null; reject(error); });
    child.on('close', code => {
      const cancelled = job?.cancelled;
      job = null;
      if (cancelled) return reject(Object.assign(new Error('Transcription arrêtée. Vous pourrez la relancer.'), { cancelled: true }));
      if (code !== 0) return reject(new Error('Le repérage des voix n’a pas abouti.'));
      resolve(parse(output));
    });
  });
}

function cancel() {
  if (!job) return false;
  job.cancelled = true;
  job.child.kill();
  return true;
}

// Pistes stéréo (gauche : ordinateur, droite : micro) → deux WAV mono, écrits par blocs.
function splitTracks(stereo, left, right) {
  const handles=[];
  try {
    const input=fs.openSync(stereo,'r');handles.push(input);
    const head=Buffer.alloc(44);fs.readSync(input,head,0,44,0);
    const bytes=fs.fstatSync(input).size-44;
    if(head.toString('ascii',0,4)!=='RIFF'||head.toString('ascii',8,16)!=='WAVEfmt '||head.readUInt16LE(20)!==1||head.readUInt16LE(22)!==2||head.readUInt32LE(24)!==RATE||head.readUInt16LE(34)!==16||head.toString('ascii',36,40)!=='data'||bytes<0||bytes%4||head.readUInt32LE(40)!==bytes)throw new Error('Les deux pistes WAV sont incomplètes ou leur format a changé.');
    const outputs=[];for(const file of [left,right]){const handle=fs.openSync(file,'w');handles.push(handle);outputs.push(handle);}
    const header = Buffer.alloc(44);
    header.write('RIFF', 0); header.writeUInt32LE(36 + bytes / 2, 4); header.write('WAVEfmt ', 8); header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22); header.writeUInt32LE(RATE, 24); header.writeUInt32LE(RATE * 2, 28);
    header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34); header.write('data', 36); header.writeUInt32LE(bytes / 2, 40);
    for (const output of outputs) fs.writeSync(output, header);
    const block = Buffer.alloc(1 << 20), mono = [Buffer.alloc(block.length / 2), Buffer.alloc(block.length / 2)];
    for (let at = 0; at < bytes; at += block.length) {
      const read = fs.readSync(input, block, 0, Math.min(block.length, bytes - at), 44 + at);
      if(read!==Math.min(block.length,bytes-at))throw new Error('Lecture des pistes interrompue.');
      for (let i = 0; i < read / 4; i += 1) { block.copy(mono[0], i * 2, i * 4, i * 4 + 2); block.copy(mono[1], i * 2, i * 4 + 2, i * 4 + 4); }
      fs.writeSync(outputs[0], mono[0], 0, read / 2); fs.writeSync(outputs[1], mono[1], 0, read / 2);
    }
  } finally { for (const handle of handles) fs.closeSync(handle); }
}

// Énergie de chaque piste pendant chaque passage transcrit : la plus forte dit de quel côté il vient.
function loudestSide(stereo, segments) {
  const handle = fs.openSync(stereo, 'r');
  try {
    const frames = Math.floor(Math.max(0, fs.fstatSync(handle).size - 44) / 4);
    return segments.map(segment => {
      const start = Math.max(0, Math.floor(segment.debut * RATE)), end = Math.min(frames, Math.ceil(segment.fin * RATE));
      if (end <= start) return null;
      const buffer = Buffer.alloc(Math.min(end - start, RATE * 120) * 4);
      fs.readSync(handle, buffer, 0, buffer.length, 44 + start * 4);
      let left = 0, right = 0;
      for (let i = 0; i < buffer.length; i += 4) { const l = buffer.readInt16LE(i), r = buffer.readInt16LE(i + 2); left += l * l; right += r * r; }
      return left >= right ? 'ordinateur' : 'micro';
    });
  } finally { fs.closeSync(handle); }
}

const ATTRIBUTION = require('./attribution.json'); // Copie empreintée du contrat de l'assistant.

function voiceAt(word, turns) {
  const midpoint = (word.debut + word.fin) / 2;
  const ids = rows => [...new Set(rows.map(t => t.voix))].sort((a,b)=>String(a).localeCompare(String(b)));
  const exact = ids(turns.filter(t => t.debut <= midpoint && midpoint < t.fin));
  if (exact.length) return { voices: exact, approximate: false };
  const margin = ATTRIBUTION.word_boundary_tolerance_s;
  return { voices: ids(turns.filter(t => t.debut - margin <= midpoint && midpoint < t.fin + margin)), approximate: true };
}

function wordsOf(segment) {
  const words = segment.mots;
  const valid = Array.isArray(words) && words.length
    && words.every((w,i) => w && typeof w.texte === 'string' && Number.isFinite(w.debut) && Number.isFinite(w.fin)
      && w.debut >= segment.debut && w.fin >= w.debut && w.fin <= segment.fin && (!i || w.debut >= words[i-1].debut))
    && words.map(w=>w.texte).join('').trim() === segment.texte.trim();
  return valid ? words : null;
}

// whisper.cpp étire le dernier mot d'un tour sur le silence qui suit, et parfois le premier mot du tour suivant sur
// celui qui précède : leur milieu tombe entre deux tours repérés, sans voix, et la phrase se coupait en
// « Non attribué » (essai sur PC du 9 décembre 2026). Un tel mot a été prononcé au bord d'un des deux tours :
// - il continue une phrase (le mot d'avant ne la ferme pas) : il garde la voix du mot d'avant ;
// - il ouvre une phrase ou la poursuit sans voix : il prend la voix du mot d'après, s'il ne ferme pas lui-même une
//   phrase.
// Entre deux voix qui se chevauchent, un mot n'est rattaché que si sa phrase n'a qu'une voix : tous les autres mots
// de la phrase qui en ont une portent la même, et elle figure parmi les candidates du mot. Une phrase partagée entre
// deux voix reste à vérifier. Aucun nouveau seuil : la phrase se ferme sur sa ponctuation, sur un tiret ou un
// guillemet d'ouverture, ou sur une pause de plus de word_pause_split_s. Le mot rattaché est marqué estimé.
const ENDS = /[.?!…]["»”’')\]]*\s*$/u, OPENS = /^\s*[-–—«"“]/u;
function resolveVoices(words, hits) {
  const single = hits.map(hit => hit.voices.length === 1 ? hit.voices[0] : null);
  const estimated = hits.map(() => false);
  const near = (a, b) => words[b].debut - words[a].fin <= ATTRIBUTION.word_pause_split_s;
  const joined = i => near(i - 1, i) && !ENDS.test(words[i - 1].texte) && !OPENS.test(words[i].texte);
  const gap = i => single[i] === null && !hits[i].voices.length;
  for (let i = 1; i < words.length; i += 1) {
    if (gap(i) && joined(i) && single[i - 1] !== null) { single[i] = single[i - 1]; estimated[i] = true; }
  }
  for (let i = words.length - 2; i >= 0; i -= 1) {
    if (gap(i) && joined(i + 1) && single[i + 1] !== null) { single[i] = single[i + 1]; estimated[i] = true; }
  }
  for (let start = 0; start < words.length;) {
    let end = start + 1;
    while (end < words.length && joined(end)) end += 1;
    const sentence = [...Array(end - start).keys()].map(k => start + k);
    const voices = new Set(sentence.map(i => single[i]).filter(voice => voice !== null));
    const [voice] = voices;
    if (voices.size === 1 && sentence.every(i => single[i] !== null || !hits[i].voices.length || hits[i].voices.includes(voice))) {
      for (const i of sentence) if (single[i] === null) { single[i] = voice; estimated[i] = true; }
    }
    // Whisper avance les horaires des premiers mots d'une réplique : ils tombent dans le tour de la personne d'avant,
    // ou sur le silence entre les deux (« tenable. Moi c'est beaucoup | plus, surtout quand… », daté 32,0 s, dit à
    // 34,1 s ; banc du 15 décembre 2026). La phrase se coupait entre deux voix. Une phrase qui change de voix une
    // seule fois rend ses premiers mots à la voix du reste de la phrase quand ce reste est plus long. Les premiers mots
    // n'ont qu'une voix, sans superposition ; le reste n'en porte pas d'autre (un mot superposé l'a parmi ses
    // candidates). Jamais l'inverse : la fin d'une phrase ne passe pas à la voix de son début (pas de rattachement à
    // la dernière voix). Aucun seuil : les mots rendus sont marqués estimés.
    const first = single[sentence[0]];
    const head = first === null ? [] : sentence.slice(0, sentence.findIndex(i => single[i] !== first) >>> 0);
    const rest = sentence.slice(head.length), next = single[rest[0]];
    if (head.length && rest.length > head.length && next !== null && next !== undefined
        && head.every(i => hits[i].voices.length <= 1)
        && rest.every(i => single[i] === next || (single[i] === null && (!hits[i].voices.length || hits[i].voices.includes(next))))) {
      for (const i of head) { single[i] = next; estimated[i] = true; }
    }
    start = end;
  }
  return hits.map((hit, i) => single[i] === null ? hit : { voices: [single[i]], approximate: hit.approximate || estimated[i] });
}

function splitByVoice(segment, turns, resolved = null) {
  const words = wordsOf(segment);
  if (!words) {
    const voices = [...new Set(turns.filter(t=>t.debut<segment.fin && t.fin>segment.debut).map(t=>t.voix))];
    return [{ ...segment, voices, approximate: true }];
  }
  const hits = resolved || resolveVoices(words, words.map(word => voiceAt(word, turns)));
  const groups = [];
  words.forEach((word, index) => {
    const hit = hits[index], key = JSON.stringify(hit.voices), last = groups.at(-1);
    if (last && last.key === key && word.debut - last.fin <= ATTRIBUTION.word_pause_split_s
        && word.fin - last.debut <= ATTRIBUTION.max_turn_seconds) {
      last.mots.push({ ...word }); last.fin = Math.max(last.fin, word.fin); last.approximate ||= hit.approximate;
    } else groups.push({ key, debut: word.debut, fin: word.fin, mots: [{ ...word }], voices: hit.voices, approximate: hit.approximate });
  });
  return groups.map(({key, ...group}) => ({ ...segment, ...group, texte: group.mots.map(w=>w.texte).join('').trim() }));
}

/** Attribue une voix à chaque passage. `tours` : { groupe: [tours] } ; `cotes` : côté de chaque passage, ou null. */
function assign(segments, tours, cotes) {
  const ids = new Map(), locuteurs = [], counts = {};
  const labelled = [];
  // Les mots d'une même source se lisent à la suite, d'un passage de whisper au suivant : une phrase coupée par la
  // fin d'un passage se raccorde comme à l'intérieur.
  const resolved = new Map();
  for (const groupe of new Set(segments.map((_, index) => cotes ? cotes[index] : 'voix'))) {
    const stream = [];
    segments.forEach((segment, index) => {
      if ((cotes ? cotes[index] : 'voix') !== groupe) return;
      for (const [position, word] of (wordsOf(segment) || []).entries()) stream.push({ index, position, word });
    });
    const hits = resolveVoices(stream.map(item => item.word), stream.map(item => voiceAt(item.word, tours[groupe] || [])));
    stream.forEach((item, k) => { if (!resolved.has(item.index)) resolved.set(item.index, []); resolved.get(item.index)[item.position] = hits[k]; });
  }
  segments.forEach((segment, index) => {
    const groupe = cotes ? cotes[index] : 'voix';
    for (const part of splitByVoice(segment, tours[groupe] || [], resolved.get(index) || null)) {
      const { voices, approximate, locuteur: oldVoice, ...raw } = part;
      const key = voices.length === 1 ? `${groupe}:${voices[0]}` : null;
      if (key && !ids.has(key)) {
        counts[groupe] = (counts[groupe] || 0) + 1;
        const id = groupe[0] + counts[groupe];
        ids.set(key, id); locuteurs.push({ id, groupe, nom: `${GROUPS[groupe]} ${counts[groupe]}` });
      }
      labelled.push({ ...raw, ...(key ? { locuteur: ids.get(key) } : { attribution: 'a_verifier' }),
        provenance: segment.provenance || groupe || 'voix',
        ...(approximate && key ? { attribution_estimee: true } : {}),
        ...(voices.length>1 ? { attribution: 'a_verifier', plusieurs_voix: true } : {}) });
    }
  });
  return { segments: labelled, locuteurs };
}

function diagnostics(segments, turns, requested = 0, source = 'voix') {
  const detected = new Set(turns.map(t=>t.voix)).size;
  const assigned = new Set(segments.filter(s=>s.locuteur).map(s=>s.locuteur)).size;
  const unassigned = segments.filter(s=>!s.locuteur).length;
  return { source, requested, detected, assigned, unassigned_segments: unassigned,
    review: Boolean((requested && requested !== detected) || detected !== assigned || unassigned) };
}

/** Repère les locuteurs d'un enregistrement transcrit ; `pistes` (stéréo) peut manquer. */
async function label({ audio, pistes, segments, models }) {
  if (pistes && fs.existsSync(pistes) && fs.statSync(pistes).size > 44) {
    const folder = path.dirname(pistes), sides = { ordinateur: path.join(folder, 'locuteurs-ordinateur.wav'), micro: path.join(folder, 'locuteurs-micro.wav') };
    try {
      splitTracks(pistes, sides.ordinateur, sides.micro);
      const tours = {};
      for (const [groupe, wav] of Object.entries(sides)) tours[groupe] = await diarize(wav, models);
      return assign(segments, tours, loudestSide(pistes, segments));
    } finally { for (const wav of Object.values(sides)) fs.rmSync(wav, { force: true }); }
  }
  return assign(segments, { voix: await diarize(audio, models) }, null);
}

// Compatibilité du contrat de renommage : un nom ne change jamais l’identité.
function rename(value, noms) { return require('./speaker-edits').edit(value, { type: 'rename', names: Object.fromEntries(Object.entries(noms).filter(([id,text])=>value.locuteurs.some(v=>v.id===id) && typeof text==='string').map(([id,text])=>[id,text.slice(0,60)])) }); }

/** Texte lisible : le nom de la voix à chaque changement, ou les passages seuls sans locuteurs. */
// Tours de parole : même règle que renderer/locuteurs.js (pause de plus de 2 s, tour coupé à 2 min).
const PAUSE_S = 2, TOUR_MAX_S = 120;

function turnsOf(segments) {
  const result = [];
  segments.forEach((segment, index) => {
    const last = result.at(-1), previous = segments[index - 1];
    if (last && previous.locuteur === segment.locuteur && (previous.provenance === segment.provenance || (previous.non_attribue && segment.non_attribue)) && segment.debut - previous.fin <= PAUSE_S && segment.fin - last.debut <= TOUR_MAX_S) last.indices.push(index);
    else result.push({ locuteur: segment.locuteur, debut: Number(segment.debut) || 0, indices: [index] });
  });
  return result;
}

// Un paragraphe par tour de parole, le nom de la voix quand elle change.
function plainText(segments, locuteurs = []) {
  const names = new Map(locuteurs.map(item => [item.id, item.nom]));
  let speaker;
  return turnsOf(segments).map(turn => {
    const key = segments[turn.indices[0]].non_attribue ? 'non-attribue' : turn.locuteur;
    const name = key === 'non-attribue' ? 'Non attribué' : names.get(key), head = name && key !== speaker ? `${name} : ` : '';
    speaker = key;
    return head + turn.indices.map(index => String(segments[index].texte).trim()).join(' ');
  }).join('\n\n') + '\n';
}

function active() { return Boolean(job); }

module.exports = { diarize, label, cancel, active, parse, assign, diagnostics, rename, splitTracks, loudestSide, plainText, THRESHOLD };
