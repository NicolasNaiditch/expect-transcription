// whisper.cpp -ml 1 -sow donne des fragments avec les horaires des SEGMENTS,
// déjà ramenés à l'audio d'origine. Ne pas lire les temps bruts des tokens (-ojf + VAD).
function parseWhisper(raw) {
  if (!Array.isArray(raw.transcription)) throw new Error('Structure invalide');
  const fragments = raw.transcription.map(item => {
    const stamp = value => {
      const [h, m, s] = value.replace(',', '.').split(':').map(Number);
      return h * 3600 + m * 60 + s;
    };
    const debut = item.offsets ? item.offsets.from / 1000 : stamp(item.timestamps.from);
    const fin = item.offsets ? item.offsets.to / 1000 : stamp(item.timestamps.to);
    if (!Number.isFinite(debut) || !Number.isFinite(fin) || debut < 0 || fin < debut || typeof item.text !== 'string') throw new Error('Passage invalide');
    return { debut, fin, texte: item.text };
  });
  // Un fragment blanc peut séparer deux mots : ne pas le retirer avant de
  // recomposer le texte (sinon « Je » + une espace + « ne » devient « Jene »).
  if (!fragments.some(row => row.texte.trim())) return { segments: [], text: '', timing_status: 'empty' };
  const monotonic = fragments.every((row, i) => !i || row.debut >= fragments[i - 1].debut);
  // Un ancien moteur ou un résultat grossier ne donne pas des temps par mot.
  // Conserver son texte, sans répartir artificiellement les mots sur sa durée.
  if (!monotonic || fragments.some(row => /\S+\s+\S+/u.test(row.texte.trim()))) {
    return { segments: fragments.map(row => ({ ...row, texte: row.texte.trim() })),
      text: fragments.map(row => row.texte.trim()).join('\n') + '\n', timing_status: 'coarse' };
  }
  let text = '';
  const spans = fragments.map(row => {
    const from = text.length; text += row.texte;
    return { from, to: text.length, row };
  });
  // Recomposer aussi L’ + accès, les accents et la ponctuation scindée par le moteur.
  const mots = [];
  let previous = 0, cursor = 0;
  for (const match of text.matchAll(/\S+/gu)) {
    const end = match.index + match[0].length, hits = [];
    while (cursor < spans.length && spans[cursor].to <= match.index) cursor++;
    for (let i = cursor; i < spans.length && spans[i].from < end; i++) hits.push(spans[i].row);
    mots.push({ texte: text.slice(previous, end), debut: Math.min(...hits.map(r => r.debut)), fin: Math.max(...hits.map(r => r.fin)) });
    previous = end;
  }
  mots.at(-1).texte += text.slice(previous);
  const policy = require('./attribution.json'), groups = [];
  for (const word of mots) {
    const last = groups.at(-1);
    if (last && word.debut-last.fin <= policy.word_pause_split_s && word.fin-last.debut <= policy.max_turn_seconds) {
      last.mots.push(word); last.fin = Math.max(last.fin, word.fin);
    } else groups.push({ debut: word.debut, fin: word.fin, mots: [word] });
  }
  return { segments: groups.map(row=>({...row,texte:row.mots.map(w=>w.texte).join('').trim()})),
    text: text.trim() + '\n', timing_status: 'word-segments' };
}

module.exports = { parseWhisper };
