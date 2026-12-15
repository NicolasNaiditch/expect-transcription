// Les propositions du moteur sont immuables ; les décisions humaines sont une couche annulable.
const clone = value => JSON.parse(JSON.stringify(value));
const empty = () => ({ names: {}, groups: {}, assignments: {}, created: [] });
const defaults = id => `${({ o: 'Ordinateur', m: 'Micro', v: 'Voix' })[String(id)[0]] || 'Voix'} ${String(id).slice(1)}`;

function stateOf(value) {
  if (value.speaker_review) return clone(value.speaker_review);
  return { version: 1, raw: { segments: clone(value.segments || []).map((s, i) => ({ ...s, id: s.id || `s${String(i).padStart(5, '0')}` })),
    locuteurs: clone(value.locuteurs || []), tours: clone(value.tours || {}) }, edits: empty(), undo: [], revision: 0 };
}

function canonical(review, id) {
  const seen = new Set();
  while (Object.hasOwn(review.edits.groups, id) && !seen.has(id)) { seen.add(id); id = review.edits.groups[id]; }
  return id;
}

function project(value, review = stateOf(value)) {
  const voices = [...review.raw.locuteurs, ...review.edits.created];
  const segments = review.raw.segments.map(segment => ({ ...segment,
    locuteur: canonical(review, Object.hasOwn(review.edits.assignments, segment.id) ? review.edits.assignments[segment.id] : segment.locuteur) }));
  const ids = [...new Set(voices.map(v => canonical(review, v.id)))];
  const locuteurs = ids.map(id => {
    const original = voices.find(v => v.id === id), members = voices.filter(v => canonical(review, v.id) === id);
    return { ...original, id, nom: Object.hasOwn(review.edits.names, id) ? (review.edits.names[id] || defaults(id)) : (original?.nom || defaults(id)),
      membres: members.map(v => v.id), provenances: [...new Set(members.map(v => v.groupe))] };
  });
  return { ...value, segments, locuteurs, speaker_review: review };
}

function edit(value, command) {
  if (!command || typeof command !== 'object' || Array.isArray(command)) throw new Error('Modification de locuteur invalide.');
  const review = stateOf(value);
  if (command.revision !== undefined && command.revision !== review.revision) throw new Error('Les locuteurs ont changé. Rouvrez leur édition.');
  if (command.transcript_version !== undefined && command.transcript_version !== (value.version || 'legacy')) throw new Error('La transcription a changé. Rouvrez les locuteurs.');
  if (command.type === 'undo') {
    if (!review.undo.length) throw new Error('Aucune modification de locuteur à annuler.');
    review.edits = review.undo.pop().before;
  } else {
    const before = clone(review.edits), voices = [...review.raw.locuteurs, ...review.edits.created];
    const voice = id => {
      if (!voices.some(v => v.id === id)) throw new Error('Choisissez une voix de cet enregistrement.');
      return canonical(review, id);
    };
    const cleanName = text => {
      if (typeof text !== 'string' || text.length > 60) throw new Error('Le nom accepte au maximum 60 caractères.');
      return text.replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();
    };
    let selected = command.voice_id;
    if (command.type === 'rename') {
      for (const [id, name] of Object.entries(command.names || {})) {
        const key = voice(id), text = cleanName(name);
        const original = voices.find(item => item.id === key);
        if (text && (Object.hasOwn(review.edits.names, key) || text !== (original?.nom || defaults(key)))) review.edits.names[key] = text;
        if (!text) delete review.edits.names[key];
      }
    } else if (command.type === 'create') {
      if (voices.length >= 32) throw new Error('Trente-deux voix au maximum par enregistrement.');
      let n = 1;
      while (voices.some(v => v.id === `v${n}`)) n += 1;
      const item = { id: `v${n}`, groupe: 'voix', nom: cleanName(command.name || '') || `Voix ${n}`, manuel: true };
      review.edits.created.push(item); voices.push(item); selected = item.id;
    } else if (command.type === 'merge') {
      const from = voice(command.from), target = voice(command.target);
      if (from === target) throw new Error('Ces voix sont déjà réunies.');
      review.edits.groups[from] = target;
    } else if (command.type !== 'assign') throw new Error('Modification de locuteur inconnue.');
    if (['assign', 'create'].includes(command.type) && command.segment_ids?.length) {
      const ids = new Set(review.raw.segments.map(s => s.id));
      if (command.segment_ids.some(id => !ids.has(id))) throw new Error('Un passage n’existe plus dans cette version.');
      const target = selected == null ? null : voice(selected);
      for (const id of command.segment_ids) review.edits.assignments[id] = target;
    } else if (command.type === 'assign') throw new Error('Choisissez au moins un passage.');
    if (JSON.stringify(before) !== JSON.stringify(review.edits)) review.undo.push({ type: command.type, before });
  }
  review.revision += 1;
  return project(value, review);
}

function model(value) {
  const projected = project(value), review = projected.speaker_review;
  const names = { ordinateur: 'Ordinateur', micro: 'Pièce', voix: 'Source non précisée' };
  return { transcript_version: value.version || 'legacy', revision: review.revision, can_undo: review.undo.length > 0,
    diagnostics: value.speaker_diagnostics || {},
    voices: projected.locuteurs.map(v => {
      const rows = projected.segments.filter(s => s.locuteur === v.id);
      return { id: v.id, name: v.nom, source: v.provenances.map(g => names[g] || names.voix).join(' · '),
        members: v.membres, passages: rows.length, review: shortVoice(rows),
        preview: rows.slice(0,3).map(r=>({start:r.debut,text:String(r.texte).slice(0,240)})),
        sample: rows.length ? { start: rows[0].debut, end: Math.min(rows[0].fin, rows[0].debut + 4) } : null };
    }) };
}

// Une voix de moins de 8 s de passages, sans décision humaine, rejoint « Non attribué » (ADR 0069 et 0070).
const SHORT_VOICE_S = 8;
function shortVoice(rows) {
  return rows.reduce((seconds, row) => seconds + Math.max(0, row.fin - row.debut), 0) < SHORT_VOICE_S;
}

function reading(value, visible) {
  const { locuteurs, segments, speaker_review: review } = value;
  const byVoice = new Map(locuteurs.map(voice => [voice.id, []]));
  for (const row of segments) byVoice.get(row.locuteur)?.push(row);
  const hasLong = [...byVoice.values()].some(rows => !shortVoice(rows));
  const assigned = new Set(Object.values(review.edits.assignments).map(id => canonical(review, id)));
  const grouped = new Set(locuteurs.filter(voice => hasLong && shortVoice(byVoice.get(voice.id)) &&
    !voice.manuel && (!voice.nom || voice.nom === defaults(voice.id)) && voice.membres?.length <= 1 && !assigned.has(voice.id) && !review.edits.names[voice.id]).map(voice => voice.id));
  const rows = segments.map(row => !row.locuteur || grouped.has(row.locuteur) ? { ...row, locuteur: null, non_attribue: true } : row);
  const diagnostics = (value.speaker_diagnostics?.sources || []).map(source => ({
    ...source, review: Boolean((source.requested && source.requested !== source.detected) || source.detected !== source.assigned)
  }));
  // Masquer ne vide jamais le texte : sans aucun passage attribué (voix non repérées), tout reste affiché.
  const hide = !visible && rows.some(row => !row.non_attribue);
  return { ...value, segments: hide ? rows.filter(row => !row.non_attribue) : rows, locuteurs: locuteurs.filter(voice => !grouped.has(voice.id)),
    non_attribues: rows.filter(row => row.non_attribue).length, non_attribue_visible: visible,
    non_attribue_masquable: rows.some(row => !row.non_attribue), speaker_diagnostics: { sources: diagnostics } };
}

module.exports = { edit, project, model, reading, SHORT_VOICE_S };
