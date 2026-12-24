// Chercher dans le texte d'un enregistrement : sans casse ni accents, d'un mot à l'autre, et dit à l'écran.
// Les tours qui ne contiennent pas la recherche sont repliés ; dans ceux qui restent, chaque occurrence est
// surlignée (API CSS Custom Highlight : le texte n'est pas réécrit, la lecture et la correction ne voient rien),
// et une ligne d'état les compte. Entrée passe à la suivante, Maj + Entrée à la précédente.

// Un caractère plié garde sa place : « é » devient « e », jamais deux caractères. Les positions trouvées dans
// le texte plié valent donc pour le texte affiché.
function plierCaractere(character) {
  if (character === '’' || character === 'ʼ') return "'";
  if (/\s/.test(character)) return ' ';
  const base = character.normalize('NFD')[0].toLowerCase();
  return base.length === 1 ? base : character;
}

export function plier(text) {
  let folded = '';
  for (let index = 0; index < text.length; index += 1) folded += plierCaractere(text[index]);
  return folded;
}

// Les occurrences de la recherche dans un texte fait de morceaux mis bout à bout (les nœuds de texte d'un
// bloc) : pour chacune, le morceau et la position de son début et de sa fin. Deux caractères au moins.
export function occurrences(pieces, query) {
  const needle = plier(String(query || '')).trim().replace(/ +/g, ' ');
  if (needle.length < 2) return [];
  const pattern = new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, ' +'), 'g');
  const starts = [];
  let joined = '';
  for (const piece of pieces) { starts.push(joined.length); joined += plier(piece); }
  const locate = (position, end) => {
    let piece = 0;
    // La fin d'une occurrence appartient au morceau où elle se termine, pas au suivant.
    while (piece < starts.length - 1 && (end ? starts[piece + 1] < position : starts[piece + 1] <= position)) piece += 1;
    return { piece, offset: position - starts[piece] };
  };
  return [...joined.matchAll(pattern)].map(match => ({ from: locate(match.index, false), to: locate(match.index + match[0].length, true) }));
}

export function etat(query, found, turns, current) {
  const shown = String(query).trim();
  if (plier(shown).length < 2) return shown ? 'Tapez au moins deux caractères.' : '';
  if (!found) return `Aucun passage ne contient « ${shown} ».`;
  if (found === 1) return '1 occurrence, surlignée dans le texte.';
  const where = turns > 1 ? ` dans ${turns} tours de parole` : ' dans 1 tour de parole';
  return current === null
    ? `${found} occurrences${where}, surlignées dans le texte. Entrée : la suivante.`
    : `Occurrence ${current + 1} sur ${found}. Entrée : la suivante, Maj + Entrée : la précédente.`;
}

const NOM = 'recherche', NOM_COURANTE = 'recherche-courante';

/** Branche le champ de recherche sur la liste des tours de parole. Rend la fonction qui refait la recherche. */
export function brancherRecherche({ field, status, list, signal }) {
  const highlights = globalThis.CSS?.highlights;
  let ranges = [], current = null;
  const paint = () => {
    if (!highlights) return;
    highlights.delete(NOM); highlights.delete(NOM_COURANTE);
    const others = ranges.filter((_, index) => index !== current);
    if (others.length) highlights.set(NOM, new Highlight(...others));
    if (current !== null && ranges[current]) highlights.set(NOM_COURANTE, new Highlight(ranges[current]));
  };
  function chercher() {
    const query = field.value;
    const active = plier(query.trim()).length >= 2;
    let turns = 0;
    ranges = []; current = null;
    for (const row of list.children) {
      let here = 0;
      if (active) for (const block of row.querySelectorAll('.speaker, .reading')) {
        const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT, { acceptNode: node => node.parentElement.closest('textarea') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
        const nodes = []; while (walker.nextNode()) nodes.push(walker.currentNode);
        for (const hit of occurrences(nodes.map(node => node.data), query)) {
          const range = new Range();
          range.setStart(nodes[hit.from.piece], hit.from.offset); range.setEnd(nodes[hit.to.piece], hit.to.offset);
          ranges.push(range); here += 1;
        }
      }
      // Un tour dont un passage est en cours de correction reste à l'écran, même sans occurrence.
      row.hidden = active && !here && !row.querySelector('textarea');
      if (here) turns += 1;
    }
    if (ranges.length) current = 0;
    paint();
    status.textContent = etat(query, ranges.length, turns, ranges.length > 1 ? null : current);
    status.dataset.vide = String(active && !ranges.length);
  }
  field.addEventListener('input', chercher, { signal });
  field.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || !ranges.length) return;
    event.preventDefault();
    current = (current + (event.shiftKey ? ranges.length - 1 : 1)) % ranges.length;
    paint();
    ranges[current].startContainer.parentElement.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    status.textContent = etat(field.value, ranges.length, 0, current);
  }, { signal });
  // Le texte change sans que la recherche le demande (un passage ouvert pour correction puis refermé, une voix
  // renommée) : les repères posés ne valent plus, la recherche se refait sur ce qui est affiché.
  // Pendant qu'un passage est ouvert pour correction, le compte reste celui d'avant : il se refait à la fermeture.
  const observer = new MutationObserver(() => {
    if (!field.value || signal?.aborted || !list.isConnected || list.querySelector('textarea')) return;
    chercher();
  });
  observer.observe(list, { childList: true, subtree: true, characterData: true });
  signal?.addEventListener('abort', () => { observer.disconnect(); highlights?.delete(NOM); highlights?.delete(NOM_COURANTE); });
  return chercher;
}
