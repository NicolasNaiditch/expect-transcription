// Noms des voix repérées : ceux que la personne a donnés, sinon « Ordinateur 1 », « Micro 2 », « Voix 3 ».
// La version anonymisée n'utilise jamais un nom donné : ce serait souvent celui d'une personne.
const DEFAULTS = { o: 'Ordinateur', m: 'Micro', v: 'Voix' };

export const defaultName = id => `${DEFAULTS[String(id)[0]] || 'Voix'} ${String(id).slice(1)}`;

export function speakerNames(transcription, anonymous = false) {
  return new Map((transcription?.locuteurs || []).map(item => [item.id, anonymous ? defaultName(item.id) : item.nom]));
}

// Tours de parole, comme dans l'assistant de réunion : une même voix tant qu'elle parle sans pause de plus de
// 2 s ; un tour qui dépasse 2 min est coupé, pour garder des paragraphes lisibles. Même règle dans
// main/diarizer.js, qui écrit transcription.txt.
const PAUSE_S = 2, TOUR_MAX_S = 120;

// Les noms que la personne a donnés aux voix (pas « Micro 1 ») : l'anonymisation les masque aussi dans le texte.
export function givenNames(transcription) {
  return (transcription?.locuteurs || []).filter(item => item.nom && item.nom !== defaultName(item.id)).map(item => item.nom);
}

export function turnsOf(segments) {
  const result = [];
  segments.forEach((segment, index) => {
    const last = result.at(-1), previous = segments[index - 1];
    if (last && previous.locuteur === segment.locuteur && (previous.provenance === segment.provenance || (previous.non_attribue && segment.non_attribue)) && segment.debut - previous.fin <= PAUSE_S && segment.fin - last.debut <= TOUR_MAX_S) last.indices.push(index);
    else result.push({ locuteur: segment.locuteur, debut: Number(segment.debut) || 0, indices: [index] });
  });
  return result;
}

/** Texte lisible : un paragraphe par tour de parole, le nom de la voix quand elle change. */
export function plainText(segments, names = new Map()) {
  let speaker;
  return turnsOf(segments).map(turn => {
    const key = segments[turn.indices[0]].non_attribue ? 'non-attribue' : turn.locuteur;
    const name = key === 'non-attribue' ? 'Non attribué' : names.get(key), head = name && key !== speaker ? `${name} : ` : '';
    speaker = key;
    return head + turn.indices.map(index => String(segments[index].texte).trim()).join(' ');
  }).join('\n\n') + '\n';
}
