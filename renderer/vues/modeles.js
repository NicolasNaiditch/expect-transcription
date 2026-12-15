// La transcription sur cet ordinateur : la machine, le conseil, les modèles, leur téléchargement.
import { api, bytes, confirmAction, escape, notice } from '../ui.js';

const megas = octets => `${(octets / 1e6).toFixed(1).replace('.', ',')} Mo`;
import { chosenModel, main, refreshModels, store } from '../etat.js';

export function drawProgress(bar, progress) {
  bar.hidden = false;
  bar.querySelector('progress').value = Math.round(progress.recu / progress.total * 100);
  bar.querySelector('.progress-word').textContent = progress.etape === 'verification'
    ? 'Vérification du fichier…' : `${bytes(progress.recu)} sur ${bytes(progress.total)}`;
}


function speedText(model) {
  if (!model.vitesses?.length) return 'Pas encore mesuré sur cet ordinateur.';
  return model.vitesses.map(speed => `Pour une heure d’enregistrement${speed.pistes === 2 ? ' avec deux pistes' : ''} : environ ${speed.minutes} min sur cet ordinateur.`).join(' ');
}

export async function renderModels() {
  const models = await refreshModels();
  const preferred = chosenModel(models)?.id, computer = models.ordinateur;
  const advised = models.modeles.find(model => model.id === models.recommande);
  const installedModel = models.modeles.find(model => model.installe);
  // Ce qui manque à côté d'un modèle installé : retiré parce que changé, ou arrivé avec une nouvelle version.
  const missing = [
    !models.detection_parole.installe && { octets: models.detection_parole.octets, nom: 'la détection de la parole', texte: 'La détection de la parole manque (fichier abîmé ou modifié) : sans elle, des silences peuvent produire quelques phrases parasites.' },
    models.locuteurs && !models.locuteurs.installe && { octets: models.locuteurs.octets, nom: 'le repérage des voix', texte: 'Le repérage des voix n’est pas installé : sans lui, le texte ne distingue pas les voix.' }
  ].filter(Boolean);
  main.innerHTML = `
  <div class="page-head"><h1>Réglages</h1><h2>Modèle de transcription</h2>
  <p class="lead">Le modèle écrit le texte sur cet ordinateur. Vous pouvez choisir celui qui vous convient.</p></div>
  ${computer ? `<section class="computer" aria-labelledby="computer-title">
    <h2 id="computer-title">Cet ordinateur</h2>
    <dl class="computer-facts">
      <div><dt>Mémoire</dt><dd>${computer.memoire_go} Go</dd></div>
      <div><dt>Processeur</dt><dd>${escape(computer.processeur || 'non indiqué')} · ${computer.coeurs} ${computer.coeurs === 1 ? 'cœur' : 'cœurs'}</dd></div>
      <div><dt>Carte graphique</dt><dd>${escape(computer.carte_graphique || 'non indiquée')} · ${computer.carte_utilisee ? 'utilisée pour la transcription' : 'non utilisée : le processeur fait le calcul'}</dd></div>
    </dl>
    <p class="advice"><span class="advice-word">Proposé pour cet ordinateur</span> <strong>${escape(advised?.nom || '')}</strong>. ${escape(computer.conseil.raison)}</p>
  </section>` : ''}
  <ul class="models">${models.modeles.filter(model => model.propose !== false || model.installe).map(model => {
    // Installé mais pas proposé ici (Précis sur un PC) : il ne sert plus, on peut seulement le retirer.
    if (model.propose === false) return `<li class="model" data-model="${model.id}">
      <div class="model-main"><h2>${escape(model.nom)}</h2>
        <p class="alert warn">${escape(model.non_propose)} Le fichier installé ne sert pas : le retirer libère ${bytes(model.octets)}.</p></div>
      <div class="model-actions"><button class="text-button danger" type="button" data-remove="${model.id}">Retirer…</button></div>
    </li>`;
    const percent = model.partiel ? Math.round(model.partiel / model.octets * 100) : 0;
    const running = models.telechargement?.id === model.id;
    const lighter = models.modeles.find(other => other.id === model.plus_leger);
    return `<li class="model" data-model="${model.id}">
      <div class="model-main"><h2>${escape(model.nom)}${model.id === models.recommande ? ' <span class="badge">proposé pour cet ordinateur</span>' : ''}</h2>
        <p>${escape(model.resume)}</p>
        <p class="model-speed">${speedText(model)}</p>
        ${lighter && model.id === preferred && model.vitesses?.some(sample => sample.lent) ? `<div class="model-fallback"><p>Avec ce modèle, la transcription prend plus de temps que l’enregistrement. ${escape(lighter.nom)} est plus léger. ${speedText(lighter)}</p><button class="btn btn-secondary" data-fallback="${lighter.id}">Utiliser ${escape(lighter.nom)}${lighter.installe ? '' : ` · installer ${bytes(lighter.octets)}`}</button></div>` : ''}
        ${model.id === 'precis' && computer && computer.memoire_go < 8 ? `<p class="alert warn">Avec moins de 8 Go de mémoire, Précis peut manquer de place. Le modèle proposé ici est ${escape(advised.nom)}.</p>` : ''}
        <p class="model-meta">${bytes(model.octets)}</p>
        <div class="progress" ${running ? '' : 'hidden'}><progress max="100" value="${percent}" aria-label="Téléchargement du modèle ${escape(model.nom)}"></progress><span class="progress-word"></span></div></div>
      <div class="model-actions">${model.installe
        ? `<p class="chip" data-state="transcrit">Installé</p>
           <label class="radio-row"><input type="radio" name="default-model" value="${model.id}" ${model.id === preferred ? 'checked' : ''}> Utiliser par défaut</label>
           <button class="text-button danger" type="button" data-remove="${model.id}">Retirer…</button>`
        : running
          ? `<button class="btn btn-secondary" type="button" data-pause>Mettre en pause</button>`
          : `<button class="btn ${model.id === models.recommande ? 'btn-primary' : 'btn-secondary'}" type="button" data-download="${model.id}">${percent ? `Reprendre (${percent} % reçus)` : `Télécharger ${bytes(model.octets)}`}</button>
             <button class="text-button" type="button" data-import="${model.id}">J’ai déjà le fichier…</button>`}</div>
    </li>`;
  }).join('')}</ul>
  ${installedModel && missing.length && models.telechargement ? `<p class="alert" role="status"><span class="ring small" aria-hidden="true"></span> Installation en cours : ${missing.map(item => item.nom).join(' et ')}. Cette page se met à jour à la fin.</p>` : ''}
  ${installedModel && missing.length && !models.telechargement ? `<p class="alert warn">${missing.map(item => item.texte).join(' ')} <button class="text-button" type="button" data-complements="${installedModel.id}">${missing.length > 1 ? 'Les télécharger' : 'Le télécharger'} (${megas(missing.reduce((sum, item) => sum + item.octets, 0))})</button></p>` : ''}
  <section class="model"><h2>Lecture et exports</h2><label class="radio-row"><input type="checkbox" id="show-unassigned" ${models.non_attribue_visible !== false ? 'checked' : ''}> Afficher les passages « Non attribué »</label></section>
  <p class="field-hint">Avec le premier modèle s’installent deux compléments : la détection de la parole (${megas(models.detection_parole.octets)}), qui évite du texte inventé pendant les silences, et le repérage des voix (${megas(models.locuteurs?.octets || 0)}). Les modèles sont rangés dans <span class="path">${escape(models.dossier)}</span>.</p>`;
  main.querySelector('[data-complements]')?.addEventListener('click', async event => {
    event.currentTarget.disabled = true;
    try { await api.telecharger(event.currentTarget.dataset.complements); notice('Composants installés et vérifiés.'); }
    catch (error) { notice(error.message); }
    if (location.hash === '#/modeles') renderModels();
  });
  async function choose(id) {
    await api.choisirModele(id);
    store('modele', id);
    notice('Modèle par défaut enregistré.');
    await renderModels();
  }
  main.querySelectorAll('[name="default-model"]').forEach(input => input.addEventListener('change', () => choose(input.value).catch(error => notice(error.message))));
  main.querySelector('[data-fallback]')?.addEventListener('click', async event => {
    const target = models.modeles.find(model => model.id === event.currentTarget.dataset.fallback);
    event.currentTarget.disabled = true;
    try { if (!target.installe) await api.telecharger(target.id); await choose(target.id); }
    catch (error) { notice(error.message); await renderModels(); }
  });
  main.querySelector('#show-unassigned').addEventListener('change', async event => {
    try { await api.afficherNonAttribue(event.target.checked); }
    catch (error) { notice(error.message); await renderModels(); }
  });
  main.querySelectorAll('[data-download]').forEach(button => button.addEventListener('click', async () => {
    button.disabled = true; button.textContent = 'Connexion…';
    const promise = api.telecharger(button.dataset.download);
    setTimeout(() => { if (location.hash === '#/modeles') renderModels(); }, 400);
    try { await promise; notice('Modèle installé et vérifié.'); }
    catch (error) { notice(error.message); }
    if (location.hash === '#/modeles') renderModels();
  }));
  main.querySelector('[data-pause]')?.addEventListener('click', async () => { try { await api.pauseTelechargement(); } catch (error) { notice(error.message); } });
  main.querySelectorAll('[data-import]').forEach(button => button.addEventListener('click', async () => {
    try { await api.importerModele(button.dataset.import); renderModels(); } catch (error) { notice(error.message); }
  }));
  main.querySelectorAll('[data-remove]').forEach(button => button.addEventListener('click', async () => {
    const model = models.modeles.find(item => item.id === button.dataset.remove);
    const ok = await confirmAction({ title: `Retirer le modèle ${model.nom} ?`, text: 'Le fichier du modèle part dans la Corbeille. Vos enregistrements et leurs textes ne changent pas. Il faudra le réinstaller pour transcrire.', yes: 'Retirer le modèle' });
    if (!ok) return;
    try { await api.retirerModele(model.id); } catch (error) { notice(error.message); }
    renderModels();
  }));
}

