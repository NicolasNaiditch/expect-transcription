// Ce qui manque pour obtenir le texte, dit en haut de chaque page et sur l'onglet Transcription : le modèle de
// transcription, la détection de la parole, le repérage des locuteurs. Un seul bouton installe tout ce qui
// manque ; rien ne se télécharge sans ce clic.
import { api, escape, notice } from './ui.js';
import { chosenModel, refreshModels, state } from './etat.js';

export const megas = octets => octets >= 1e8 ? `${Math.round(octets / 1e6)} Mo` : `${(octets / 1e6).toFixed(1).replace('.', ',')} Mo`;
const SANS = new Set(['modeles', 'mentions', 'a-propos']);

/** Ce qui manque, avec le modèle à télécharger pour le compléter (le conseillé si aucun n'est installé). */
export function missing(models) {
  const model = chosenModel(models), advised = models.modeles.find(item => item.id === models.recommande) || models.modeles[0];
  const parts = [
    !model && { octets: advised.octets, nom: `le modèle de transcription ${advised.nom}` },
    !models.detection_parole.installe && { octets: models.detection_parole.octets, nom: 'la détection de la parole' },
    models.locuteurs && !models.locuteurs.installe && { octets: models.locuteurs.octets, nom: 'le repérage des voix' }
  ].filter(Boolean);
  return { cible: (model || advised).id, modele: Boolean(model), parts, octets: parts.reduce((sum, part) => sum + part.octets, 0) };
}

let running = null;

/** Installe tout ce qui manque ; la page Transcription montre l'avancement du modèle. */
export function installAll(models) {
  if (running) return running;
  const { cible } = missing(models);
  running = api.telecharger(cible)
    .then(() => notice('Tout est installé et vérifié : la transcription fonctionne maintenant sans Internet.'))
    .catch(error => notice(error.message))
    .finally(() => { running = null; refreshModels().then(() => drawSetup()).catch(() => {}); });
  drawSetup();
  return running;
}

function bannerHTML(models) {
  const lack = missing(models), link = '<a class="text-button" href="#/modeles">Ouvrir les réglages</a>';
  if (running || models.telechargement) {
    return `<p><span class="ring small" aria-hidden="true"></span><strong>Installation en cours.</strong> Vous pouvez continuer : le texte sera possible dès la fin.</p><div class="install-actions">${link}</div>`;
  }
  if (!lack.parts.length) return '';
  const names = lack.parts.map(part => part.nom), list = names.length > 1 ? `${names.slice(0, -1).join(', ')} et ${names.at(-1)}` : names[0];
  const why = !lack.modele
    ? '<strong>Aucun modèle de transcription n’est installé.</strong> Vos enregistrements sont gardés, mais leur texte ne peut pas être écrit.'
    : lack.parts.some(part => part.nom.startsWith('le repérage'))
      ? '<strong>Le repérage des voix n’est pas installé.</strong> Le texte ne distinguera pas les voix.'
      : '<strong>La détection de la parole manque.</strong> Des silences peuvent produire quelques phrases parasites.';
  return `<p>${why} <span class="install-detail">À installer une fois : ${escape(list)}.</span></p>
    <div class="install-actions"><button class="btn btn-secondary" type="button" id="setup-install">Tout installer (${megas(lack.octets)})</button>${link}</div>`;
}

/** Le bandeau sous l'en-tête et le repère sur l'onglet Transcription, d'après l'état réel des modèles. */
export async function drawSetup(route = location.hash.split('/')[1] || 'enregistrer') {
  const host = document.querySelector('#setup'), tab = document.querySelector('.header-link[data-route="modeles"]');
  const models = await refreshModels().catch(() => state.models);
  if (!host || !models) return;
  const lack = missing(models).parts.length > 0 && !running && !models.telechargement;
  tab.toggleAttribute('data-manque', lack);
  tab.setAttribute('aria-label', lack ? 'Réglages, modèle à installer' : 'Réglages');
  const html = SANS.has(route) ? '' : bannerHTML(models);
  host.hidden = !html;
  if (host.innerHTML !== html) host.innerHTML = html;
  host.querySelector('#setup-install')?.addEventListener('click', () => { installAll(models); location.hash = '#/modeles'; });
}

/** Après la présentation : l'onglet Transcription s'allume un instant, pour qu'on le trouve. */
export function pointTab() {
  const tab = document.querySelector('.header-link[data-route="modeles"]');
  tab.classList.remove('attention');
  void tab.offsetWidth;
  tab.classList.add('attention');
  setTimeout(() => tab.classList.remove('attention'), 4200);
}
