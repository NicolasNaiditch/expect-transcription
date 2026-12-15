// Pont minimal et nommé entre l'interface et l'ordinateur ; aucun accès général aux fichiers.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

async function call(channel, ...args) {
  const answer = await ipcRenderer.invoke(channel, ...args);
  if (!answer.ok) throw new Error(answer.erreur);
  return answer.valeur;
}

function listen(channel) {
  return handler => {
    const wrapped = (_event, value) => handler(value);
    ipcRenderer.on(channel, wrapped);
    return () => ipcRenderer.removeListener(channel, wrapped);
  };
}

contextBridge.exposeInMainWorld('transcrire', {
  infos: () => call('app:infos'),
  licences: () => call('app:licences'),
  ecrire: () => call('app:ecrire'),
  sortieAudio: () => call('capture:sortie'),
  demanderMicro: () => call('capture:micro'),
  ouvrirReglages: kind => call('capture:reglages', kind),
  commencer: options => call('enregistrement:commencer', options),
  envoyerVideo: (id, chunk) => ipcRenderer.send('enregistrement:video', id, chunk),
  envoyerAudio: (id, chunk) => ipcRenderer.send('enregistrement:audio', id, chunk),
  envoyerPistes: (id, chunk) => ipcRenderer.send('enregistrement:pistes', id, chunk),
  signalerMicro: (id, value) => ipcRenderer.send('enregistrement:micro', id, value),
  signalerEtat: state => ipcRenderer.send('enregistrement:etat', state),
  terminer: id => call('enregistrement:terminer', id),
  annuler: id => call('enregistrement:annuler', id),
  // Le chemin d'un fichier glissé ou choisi : seul moyen de le connaître dans une interface isolée.
  cheminDe: file => webUtils.getPathForFile(file),
  importer: options => call('fichier:importer', options),
  commencerConversion: id => call('conversion:commencer', id),
  envoyerConversion: (id, chunk) => ipcRenderer.send('conversion:audio', id, chunk),
  envoyerCopie: (id, chunk) => ipcRenderer.send('conversion:copie', id, chunk),
  terminerConversion: (id, options) => call('conversion:terminer', id, options),
  abandonnerConversion: id => call('conversion:abandonner', id),
  transcrire: (id, modele, options) => call('transcription:lancer', { id, modele, options }),
  arreterTranscription: id => call('transcription:arreter', id),
  corrigerTexte: (id, command) => call('transcription:corriger', id, command),
  modifierLocuteurs: (id, command) => call('transcription:modifier-locuteurs', id, command),
  versions: id => call('transcription:versions', id),
  restaurerVersion: (id, version) => call('transcription:version', id, version),
  nommerLocuteurs: (id, noms) => call('transcription:locuteurs', id, noms),
  liste: () => call('bibliotheque:liste'),
  chercher: query => call('bibliotheque:chercher', query),
  profil: id => call('bibliotheque:profil', id),
  detail: id => call('bibliotheque:detail', id),
  renommer: (id, titre) => call('bibliotheque:renommer', id, titre),
  corbeille: id => call('bibliotheque:corbeille', id),
  afficher: id => call('bibliotheque:afficher', id),
  exporter: (id, options) => call('bibliotheque:exporter', id, options),
  modeles: () => call('modeles:etat'),
  choisirModele: id => call('modeles:choisir', id),
  afficherNonAttribue: visible => call('transcription:non-attribue', visible),
  telecharger: id => call('modeles:telecharger', id),
  pauseTelechargement: () => call('modeles:pause'),
  importerModele: id => call('modeles:importer', id),
  retirerModele: id => call('modeles:retirer', id),
  icones: urls => call('indicateur:icones', urls),
  quitter: () => ipcRenderer.send('app:quitter'),
  surEtatTranscription: listen('transcription:etat'),
  surProgressionTranscription: listen('transcription:progression'),
  surProgressionModele: listen('modeles:progression'),
  surCommande: listen('commande'),
  surAlerte: listen('alerte'),
  surAttenteConversion: listen('conversion:attente'),
  media: (id, key) => `media://enregistrement/${encodeURIComponent(id)}/${key}`
});
