// Les mots issus du moteur restent la référence. Chaque correction conserve son passage d’origine.
const anchor = row => JSON.stringify([row.provenance || 'voix', row.debut, row.fin, row.texte]);
const empty = () => ({ values: {}, undo: [], redo: [], revision: 0 });

function change(rows, state, command) {
  const next = structuredClone(state || empty());
  if (next.revision !== command.revision) throw new Error('Ce texte a changé. Rouvrez le passage.');
  if (command.type === 'undo' || command.type === 'redo') {
    const source = next[command.type];
    if (!source.length) throw new Error('Aucune correction à reprendre.');
    next[command.type === 'undo' ? 'redo' : 'undo'].push(next.values);
    next.values = source.pop();
  } else {
    const row = rows.find(row => row.id === command.id);
    if (!row || command.type !== 'edit' || typeof command.texte !== 'string' || command.texte.length > 20000) throw new Error('Correction de passage invalide.');
    const text = command.texte.trim();
    if (!text) throw new Error('Le passage doit contenir du texte.');
    if (text === (next.values[row.id]?.texte ?? row.texte)) return next;
    next.undo.push({ ...next.values });
    next.redo = [];
    if (text === row.texte) delete next.values[row.id];
    else next.values[row.id] = { origine: anchor(row), texte: text };
  }
  next.revision++;
  return next;
}

// Horaires des mots d'un passage corrigé (audit du 11 décembre : un mot inséré donnait à tous les mots l'horaire
// du passage entier). Les mots inchangés depuis le début et depuis la fin gardent leur horaire. Au milieu, un mot
// qui en remplace exactement un autre prend le sien ; sinon, les mots nouveaux partent de la fin du mot qui les
// précède, sans durée (fin = début) : on les écoute de là, ils ne sont jamais surlignés comme alignés.
function timings(tokens, row) {
  const words = row.mots || [];
  if (!words.length) return tokens.map(texte => ({ texte, debut: row.debut, fin: row.fin }));
  const same = (word, token) => word.texte.trim() === token.trim();
  const limit = Math.min(words.length, tokens.length);
  let head = 0, tail = 0;
  while (head < limit && same(words[head], tokens[head])) head += 1;
  while (tail < limit - head && same(words[words.length - 1 - tail], tokens[tokens.length - 1 - tail])) tail += 1;
  const oldMiddle = words.length - head - tail, newMiddle = tokens.length - head - tail;
  const gap = head ? words[head - 1].fin : row.debut;
  return tokens.map((texte, i) => {
    if (i < head) return { texte, debut: words[i].debut, fin: words[i].fin };
    if (i >= tokens.length - tail) { const word = words[i - tokens.length + words.length]; return { texte, debut: word.debut, fin: word.fin }; }
    if (oldMiddle === newMiddle) { const word = words[i]; return { texte, debut: word.debut, fin: word.fin }; }
    return { texte, debut: gap, fin: gap };
  });
}

function apply(value, edits) {
  const segments = value.segments.map(row => {
    const edit = edits?.values?.[row.id];
    if (!edit || edit.origine !== anchor(row)) return row;
    const tokens = edit.texte.match(/\s*\S+/gu) || [];
    return { ...row, texte: edit.texte, mots: timings(tokens, row), corrige: true };
  });
  return { ...value, segments, correction: { revision: edits?.revision || 0, undo: Boolean(edits?.undo?.length), redo: Boolean(edits?.redo?.length) } };
}

function reattach(state, rows) {
  if (!state) return null;
  const ids = new Map();
  for (const row of rows) {
    const key = anchor(row);
    ids.set(key, ids.has(key) ? null : row.id);
  }
  function map(values) {
    return Object.fromEntries(Object.values(values).map(edit => {
      const id = ids.get(edit.origine);
      if (!id) throw new Error('Une correction ne retrouve pas son passage après le repérage des voix. Le texte et les voix précédents sont conservés.');
      return [id, edit];
    }));
  }
  return { values: map(state.values), undo: state.undo.map(map), redo: state.redo.map(map), revision: state.revision };
}
module.exports = { change, apply, reattach };
