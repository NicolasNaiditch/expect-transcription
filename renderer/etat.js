// État partagé des vues : élément principal, préférences locales, modèles installés, route courante.
import { api } from './ui.js';

export const main = document.querySelector('#main');
export const state = { models: null, download: null, transcribing: null, cleanup: null, query: '', filtre: 'tous', tri: 'recents', selection: null, importing: null, arrivalReason: null };
export const stored = (key, fallback = '') => { try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; } };
export const store = (key, value) => { try { localStorage.setItem(key, value); } catch {} };
export const currentRoute = () => location.hash.split('/')[1] || 'enregistrer';

export async function refreshModels() {
  state.models = await api.modeles();
  const ancien = stored('modele');
  if (!state.models.choix && ancien && state.models.modeles.some(model => model.id === ancien)) {
    await api.choisirModele(ancien);
    state.models.choix = ancien;
  }
  return state.models;
}

// Le modèle choisi par défaut, sinon le conseillé, sinon le premier installé.
// Même ordre que le processus principal (main/models.js) : le choix, puis le conseillé, puis les plus légers, puis
// les plus lourds ; jamais un modèle qui n'est pas proposé sur cet ordinateur (Précis là où le processeur calcule seul).
export function chosenModel(models) {
  const list = models.modeles.filter(model => model.propose !== false);
  const index = list.findIndex(model => model.id === models.recommande);
  const order = index < 0 ? list : [...list.slice(index), ...list.slice(0, index).reverse()];
  const choice = list.find(model => model.id === (models.choix || stored('modele')));
  return [choice, ...order].find(model => model?.installe) || null;
}
