// Actions sur un enregistrement, partagées par la liste et la page d'un enregistrement : menu, renommer,
// exporter (texte complet ou anonymisé, TXT, Word ou sous-titres SRT), mettre à la corbeille.
import { api, confirmAction, notice, promptText } from '../ui.js';
import { anonymiser } from '../anonymisation/anonymiser.js';
import { givenNames, plainText, speakerNames } from '../locuteurs.js';
import { transcriptWord } from '../word.js';
import { chosenModel, refreshModels, state } from '../etat.js';

// Le moteur ne lit que le WAV écrit par l'app : un fichier déposé n'est transcriptible qu'une fois préparé.
export const transcribable = item => ['enregistre', 'interrompu', 'transcrit'].includes(item.etat) && (item.fichiers?.audio > 44 || item.fichiers?.pistes > 44 || (item.fichiers?.archive > 0 && Boolean(item.archive_audio)));
export const KIND = item => item.origine === 'fichier' ? (item.image ? 'vidéo déposée' : 'son déposé') : item.image === false ? 'son' : item.source === 'fenetre' ? 'son et image d’une fenêtre' : 'son et image de l’écran';

// `shown` : la version affichée dans la page d'un enregistrement (« complet » ou « anonyme »). Le menu n'exporte
// alors que cette version, pour qu'aucun export ne remette en clair ce que l'écran vient de masquer (constat G01
// du 10 décembre 2026). Depuis la liste, les deux versions sont proposées, chacune nommée.
export function recordMenu(item, after, shown = null) {
  const canTranscribe = transcribable(item);
  const exports = [
    ...(shown !== 'anonyme' ? [
      { label: 'Exporter le texte complet (TXT)…', action: () => exportText(item.id) },
      { label: 'Exporter le texte complet (Word)…', action: () => exportText(item.id, false, 'docx') }] : []),
    ...(shown !== 'complet' ? [
      { label: 'Exporter le texte anonymisé (TXT)…', action: () => exportText(item.id, true) },
      { label: 'Exporter le texte anonymisé (Word)…', action: () => exportText(item.id, true, 'docx') }] : [])
  ];
  return [
    { label: 'Ouvrir', action: () => { location.hash = `#/enregistrement/${encodeURIComponent(item.id)}`; } },
    { label: 'Renommer…', action: () => rename(item, after) },
    ...(canTranscribe && item.etat === 'transcrit' ? [{label:'Transcrire à nouveau…', action:async () => {
      try {
        const model = chosenModel(await refreshModels());
        if (!model) { location.hash = '#/modeles'; return; }
        location.hash = `#/enregistrement/${encodeURIComponent(item.id)}`;
        await api.transcrire(item.id,model.id,{});
      } catch (error) { notice(error.message); }
    }}] : canTranscribe ? [{label:'Transcrire…',action:()=>{location.hash=`#/enregistrement/${encodeURIComponent(item.id)}/transcrire`;}}] : []),
    { label: 'Afficher dans le dossier', action: () => api.afficher(item.id) },
    ...(item.etat === 'transcrit' ? exports : []),
    { label: 'Mettre à la corbeille…', danger: true, action: () => trash([item], after) }
  ];
}

async function rename(item, after) {
  const titre = await promptText({ title: 'Renommer l’enregistrement', label: 'Nouveau nom', value: item.titre, yes: 'Renommer' });
  if (!titre || titre === item.titre) return;
  try { await api.renommer(item.id, titre); notice('Nom enregistré.'); after(); } catch (error) { notice(error.message); }
}


// Sous-titres SubRip : un passage par bloc, horaires au millième.
function srtTime(seconds) {
  const ms = Math.round(seconds * 1000), pad = (value, size = 2) => String(value).padStart(size, '0');
  return `${pad(Math.floor(ms / 3600000))}:${pad(Math.floor(ms / 60000) % 60)}:${pad(Math.floor(ms / 1000) % 60)},${pad(ms % 1000, 3)}`;
}
function subtitles(segments, names) {
  return segments.map((segment, index) => `${index + 1}\n${srtTime(segment.debut)} --> ${srtTime(segment.fin)}\n${segment.non_attribue ? 'Non attribué : ' : names.get(segment.locuteur) ? `${names.get(segment.locuteur)} : ` : ''}${segment.texte}\n`).join('\n');
}

// Sous le titre du document Word : date, durée, origine et voix repérées.
function details(item) {
  const date = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeStyle: 'short' }).format(new Date(item.cree));
  const t = Math.round(item.duree_s || 0), length = t >= 3600 ? `${Math.floor(t / 3600)} h ${String(Math.floor(t / 60) % 60).padStart(2, '0')}` : `${Math.max(1, Math.round(t / 60))} min`;
  const voices = item.transcription?.locuteurs?.length;
  return [date, length, KIND(item), voices ? `${voices} voix repérée${voices > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ');
}

export async function exportText(id, anonymous = false, format = 'txt') {
  try {
    const options = { anonyme: anonymous, format };
    if (anonymous || format !== 'txt') {
      const item = await api.detail(id);
      const segments = anonymous ? anonymiser(item.transcription.segments, { noms: givenNames(item.transcription) }).segments : item.transcription.segments;
      // La version anonymisée ne reprend ni le titre ni les noms donnés aux voix : ils portent souvent un nom.
      const names = speakerNames(item.transcription, anonymous);
      if (format === 'docx') options.donnees = transcriptWord({ titre: item.titre, details: details(item), segments, names, anonyme: anonymous }).buffer;
      else options.texte = format === 'srt' ? subtitles(segments, names) : anonymous ? `Texte anonymisé automatiquement\n\n${plainText(segments, names)}` : plainText(segments, names);
    }
    const file = await api.exporter(id, options);
    const what = format === 'srt' ? (anonymous ? 'Sous-titres anonymisés exportés' : 'Sous-titres exportés') : format === 'docx' ? (anonymous ? 'Document Word anonymisé exporté' : 'Document Word exporté') : (anonymous ? 'Texte anonymisé exporté' : 'Texte exporté');
    if (file) notice(`${what} : ${file}`);
  } catch (error) { notice(error.message); }
}

export async function trash(items, after) {
  const one = items.length === 1;
  const ok = await confirmAction({
    title: one ? `Mettre « ${items[0].titre} » à la corbeille ?` : `Mettre ${items.length} enregistrements à la corbeille ?`,
    text: `${one ? 'Le dossier de cet enregistrement' : 'Le dossier de chacun'} (son, image s’il y en a, texte) part dans la Corbeille de l’ordinateur. Vous pouvez l’y récupérer tant qu’elle n’est pas vidée.`,
    yes: 'Mettre à la corbeille'
  });
  if (!ok) return;
  let done = 0;
  for (const item of items) {
    try { await api.corbeille(item.id); done += 1; } catch (error) { notice(error.message); }
  }
  if (done) notice(one ? `« ${items[0].titre} » est dans la Corbeille.` : done === 1 ? '1 enregistrement est dans la Corbeille.' : `${done} enregistrements sont dans la Corbeille.`);
  state.selection = null;
  after();
}

