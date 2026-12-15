// Présentation de première ouverture, après les conditions : pourquoi l'app demande de télécharger des
// modèles et pourquoi le système demande son accord. Trois écrans courts, tailles et conseil réels de cet
// ordinateur ; vue une fois (on la revoit depuis « À propos »), jamais imposée : « Passer » ferme tout.
import { api, escape, focusHeading } from './ui.js';
import { store } from './etat.js';
import { installAll, megas, missing, pointTab } from './installation.js';

// Les onglets de la fenêtre, tels qu'ils sont écrits en haut, avec celui des modèles désigné.
function tabsHTML() {
  const names = [...document.querySelectorAll('.main-nav a')].map(link => link.textContent.trim());
  const models = document.querySelector('.header-link[data-route="modeles"]')?.textContent.trim() || 'Transcription';
  return `<div class="presentation-tabs" aria-hidden="true"><span class="pill">${names.map(name => `<span>${escape(name)}</span>`).join('')}</span><span class="here">${escape(models)}</span><span class="arrow">← ici</span></div>`;
}

function steps(models, platform) {
  const advised = models.modeles.find(model => model.id === models.recommande);
  const installed = models.modeles.filter(model => model.installe);
  const mac = platform === 'darwin';
  return [
    { title: 'Tout se fait sur cet ordinateur.', body: `
      <p>Expect Transcription enregistre le son d’un cours, d’une réunion ou d’une visio, ou prend un fichier, et en écrit le texte ici même. Pas de compte, rien n’est envoyé sur Internet.</p>
      <p>Pour y arriver, il lui faut deux choses que l’app ne peut pas contenir d’avance : <strong>des modèles</strong>, à télécharger une fois, et <strong>l’accord de votre ordinateur</strong> pour écouter. Les deux écrans suivants disent pourquoi.</p>` },
    { title: 'Un téléchargement, une seule fois.', body: `
      <ul class="presentation-list">
        <li><strong>Le modèle de transcription</strong><span>Il transforme la voix en texte : c’est lui qui fait le travail. ${advised ? `Pour cet ordinateur, l’application propose <strong>${escape(advised.nom)}</strong> (${megas(advised.octets)}). ${escape(models.ordinateur?.conseil?.raison || '')}` : ''}${installed.length ? ` Modèles sur cet ordinateur : ${escape(installed.map(model => model.nom).join(' et '))}.` : ''} Vous pourrez changer de modèle dans les réglages.</span></li>
        <li><strong>La détection de la parole</strong><span>${megas(models.detection_parole.octets)}. Elle repère les silences pour que le texte n’y invente rien.</span></li>
        <li><strong>Le repérage des voix</strong><span>${megas(models.locuteurs?.octets || 0)}. Il distingue les voix, pour que chaque prise de parole porte un nom.</span></li>
      </ul>
      ${tabsHTML()}
      <p>${missing(models).parts.length ? 'Ils s’installent d’un clic, ici ou plus tard depuis les <strong>Réglages</strong>, en haut à droite de la fenêtre. Tant qu’il manque un modèle, l’app garde vos enregistrements mais ne peut pas en écrire le texte.' : 'Tout est installé. Les modèles se gèrent dans les <strong>Réglages</strong>, en haut à droite de la fenêtre.'}</p>
      <p class="field-hint">Ils viennent de Hugging Face, un site public de modèles libres. Chaque fichier est contrôlé avant d’être utilisé, puis tout fonctionne sans Internet. Rien ne se télécharge sans que vous le demandiez.</p>` },
    { title: 'Votre ordinateur vous demandera son accord.', body: mac ? `
      <ul class="presentation-list">
        <li><strong>Le micro</strong><span>Pour votre voix et celle de la pièce.</span></li>
        <li><strong>Le son de l’ordinateur</strong><span>Autorisez l’audio du système pour entendre une visio, une vidéo ou un cours en ligne. macOS peut aussi demander un accès à l’écran à l’ouverture de la source sonore.</span></li>
      </ul>
      <p class="field-hint">Ces autorisations se trouvent dans Réglages Système → Confidentialité et sécurité. Si macOS vous le demande, rouvrez l’application.</p>` : `
      <ul class="presentation-list">
        <li><strong>Le micro</strong><span>Windows peut demander l’accès au micro au premier enregistrement : il sert à votre voix et à celle de la pièce.</span></li>
        <li><strong>Le son de l’ordinateur</strong><span>La visio, une vidéo, un cours en ligne : Windows le laisse entendre sans autre question. Seul le son est enregistré.</span></li>
      </ul>
      <p class="field-hint">Vous pouvez retirer l’accès au micro à tout moment dans Paramètres → Confidentialité et sécurité → Microphone.</p>` }
  ];
}

export async function presentation() {
  const dialog = document.querySelector('#presentation');
  if (dialog.open) return;
  const [models, infos] = await Promise.all([api.modeles(), api.infos().catch(() => ({}))]);
  const pages = steps(models, infos.plateforme);
  const body = dialog.querySelector('#presentation-body'), back = dialog.querySelector('#presentation-back'), next = dialog.querySelector('#presentation-next');
  let index = 0;
  const lack = missing(models), install = dialog.querySelector('#presentation-models');
  const finish = target => {
    store('presentation', '1'); dialog.close();
    if (target) location.hash = target; else focusHeading();
    if (lack.parts.length) pointTab();
  };
  const show = () => {
    const page = pages[index];
    dialog.querySelector('#presentation-step').textContent = `Pour démarrer · ${index + 1} sur ${pages.length}`;
    body.innerHTML = `<h2 id="presentation-title" tabindex="-1">${page.title}</h2>${page.body}`;
    back.hidden = index === 0;
    // Deuxième écran, s'il manque quelque chose : « Tout installer » devient l'action principale.
    const offer = index === 1 && lack.parts.length > 0;
    next.textContent = index === pages.length - 1 ? 'Commencer' : offer ? 'Plus tard' : 'Suivant';
    next.className = `btn ${offer ? 'btn-secondary' : 'btn-primary'}`;
    install.hidden = !offer;
    install.textContent = `Tout installer (${megas(lack.octets)})`;
    body.querySelector('h2').focus();
  };
  back.onclick = () => { index = Math.max(0, index - 1); show(); };
  next.onclick = () => { if (index === pages.length - 1) finish(); else { index += 1; show(); } };
  dialog.querySelector('#presentation-skip').onclick = () => finish();
  install.onclick = () => { installAll(models); finish('#/modeles'); };
  dialog.oncancel = event => { event.preventDefault(); finish(); };
  dialog.showModal();
  show();
}
