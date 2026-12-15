const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { catalog, sha256 } = require('./models');
const { pcm } = require('./speech-windows');
const fastModel = catalog.modeles.find(model => model.id === 'rapide').fichier;
const resultHash = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');

// Même règle que l'app personnelle (backend/echo_suspects.py) : trigrammes à ±1 s, au moins 3 mots et 80 %.
const mots = texte => String(texte).normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu) || [];
function echoPossible(row, ordinateur) {
  const words = mots(row.texte), grams = new Set();
  for (const other of ordinateur) {
    if (other.debut > row.fin + 1 || other.fin < row.debut - 1) continue;
    const w = mots(other.texte);
    for (let i = 0; i + 2 < w.length; i++) grams.add(w.slice(i, i + 3).join(' '));
  }
  const matched = new Set();
  for (let i = 0; i + 2 < words.length; i++) if (grams.has(words.slice(i, i + 3).join(' '))) [i, i + 1, i + 2].forEach(j => matched.add(j));
  return matched.size >= 3 && matched.size / Math.max(1, words.length) >= .8;
}

// Une source à la fois : un passage qui chevauche l'autre source conserve sa propre attribution.
async function analyse({ tracks, origin, sourceDuration, folder, model, vad, speakers, counts = {}, solo = false, transcriber, diarizer, progress,
  asrIdentity = null, reuse = {}, voicesOnly = false, checkCancelled = () => {} }) {
  const temporary = fs.mkdtempSync(path.join(folder, '.analyse-'));
  try {
    // Le filtre retire quelques échantillons. Les anciens dépôts ne connaissent que la durée du son préparé.
    const longFastImport = !voicesOnly && origin === 'fichier' && !tracks.stereo
      && path.basename(model) === fastModel && (sourceDuration ?? pcm(tracks.audio).duration) >= 10 * 60;
    const decoding = longFastImport ? { max_context: 0 } : {};
    const sources = tracks.stereo ? [
      { groupe: 'ordinateur', audio: path.join(temporary, 'ordinateur.wav') },
      { groupe: 'micro', audio: path.join(temporary, 'micro.wav') }
    ] : [{ groupe: 'voix', audio: tracks.audio }];
    if (tracks.stereo) diarizer.splitTracks(tracks.stereo, sources[0].audio, sources[1].audio);
    const segments = [], locuteurs = [], tours = {}, warnings = [], diagnostics = [], asr_sources = {};
    let calcul = 0;
    for (const [index, source] of sources.entries()) {
      checkCancelled();
      const fingerprint = asrIdentity ? { ...asrIdentity, ...decoding, source:source.groupe, audio_sha256: await sha256(source.audio) } : null;
      const previous = reuse?.[source.groupe];
      const compatible = voicesOnly
        ? previous?.fingerprint?.model === fingerprint?.model && previous?.fingerprint?.audio_sha256 === fingerprint?.audio_sha256 && previous?.fingerprint?.source === source.groupe
        : JSON.stringify(previous?.fingerprint) === JSON.stringify(fingerprint);
      const cached = fingerprint && previous?.result && compatible
        && previous.result_sha256 === resultHash(previous.result) && Array.isArray(previous.result?.segments);
      if (voicesOnly && !cached) throw new Error('Les mots d’origine de cette piste ne sont plus disponibles. Le texte et les voix sont conservés.');
      checkCancelled();
      if (cached) progress({ pourcentage: index / sources.length * 100, etape: 'texte_conserve', source: source.groupe });
      const result = cached ? structuredClone(previous.result) : await transcriber.run({ ...decoding, audio: source.audio, source:source.groupe, base: path.join(temporary, source.groupe), model, vad,
        onProgress: value => progress({ pourcentage: (index + value / 100) / sources.length * 100, source: source.groupe }) });
      calcul += cached ? NaN : result.calcul_s ?? NaN;
      if (fingerprint) asr_sources[source.groupe] = cached ? structuredClone(previous) : { fingerprint, result: structuredClone(result), result_sha256: resultHash(result) };
      checkCancelled();
      let rows = result.segments.map(row => ({ ...row, provenance: source.groupe }));
      if (rows.length) {
        let turns = [];
        if (solo && source.groupe === 'micro') {
          // Seul au micro : la voix 0 ne reçoit pas un passage qui recopie l'ordinateur au même moment.
          const ordinateur = segments.filter(row => row.provenance === 'ordinateur');
          rows = rows.map(row => echoPossible(row, ordinateur) ? { ...row, echo_possible: true } : row);
          turns = rows.filter(row => !row.echo_possible).map(row => ({ debut: row.debut, fin: row.fin, voix: 0 }));
        }
        else if (speakers) {
          progress({ pourcentage: (index + 1) / sources.length * 100, etape: 'locuteurs', source: source.groupe });
          try { turns = await diarizer.diarize(source.audio, speakers, counts[source.groupe] || 0); }
          catch (error) { if (error.cancelled) throw error; warnings.push(`Voix ${source.groupe} à vérifier : le repérage n’a pas abouti.`); }
        }
        tours[source.groupe] = turns;
        if(turns.length){const labelled = diarizer.assign(rows, { [source.groupe]: turns }, rows.map(() => source.groupe));rows = labelled.segments; locuteurs.push(...labelled.locuteurs);}else rows=rows.map(row=>({...row,attribution:'a_verifier'}));
        // Rien n'est supprimé : l'écho possible reste lisible, sans voix, à vérifier.
        rows = rows.map(({ locuteur, attribution_estimee, ...row }) => row.echo_possible ? { ...row, attribution: 'a_verifier' }
          : { ...row, ...(locuteur === undefined ? {} : { locuteur }), ...(attribution_estimee === undefined ? {} : { attribution_estimee }) });
        const diagnose = diarizer.diagnostics || require('./diarizer').diagnostics;
        diagnostics.push(diagnose(rows, turns, solo && source.groupe === 'micro' ? 1 : counts[source.groupe] || 0, source.groupe));
      }
      segments.push(...rows);
    }
    segments.sort((a, b) => a.debut - b.debut || a.fin - b.fin || (a.provenance==='ordinateur'?0:1)-(b.provenance==='ordinateur'?0:1));
    checkCancelled();
    return { mesure: Number.isFinite(calcul) && calcul > 0 ? { calcul_s: calcul, pistes: sources.length } : null,
      segments: segments.map((row, i) => ({ ...row, id: `s${String(i).padStart(5, '0')}` })), locuteurs, tours, warnings,
      speaker_diagnostics: { version: 1, sources: diagnostics }, asr_sources,
      traitement: { sources: sources.map(s => s.groupe), counts, solo, seuil: diarizer.THRESHOLD } };
  } finally { fs.rmSync(temporary, { recursive: true, force: true }); }
}
module.exports = { analyse };
