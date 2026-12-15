// Dialogue commun aux deux apps ; aucune dépendance, aucun accès au moteur audio.
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function speakerCountText(model) {
  if (!model?.counts) return null;
  const c=model.counts;
  return `${c.engine_voices ?? c.people} groupe${(c.engine_voices ?? c.people)>1?'s':''} détecté${(c.engine_voices ?? c.people)>1?'s':''} · personnes à confirmer${c.suspected_echo ? ` · ${c.suspected_echo} voix à vérifier (écho possible)` : ''}${c.confirmed_echo ? ` · ${c.confirmed_echo} voix classée${c.confirmed_echo>1?'s':''} comme écho` : ''}`;
}

export function speakerDiagnosticsHTML(diagnostics) {
  const labels = { ordinateur: 'Ordinateur', micro: 'Pièce', voix: 'Conversation', a0: 'Ordinateur', a1: 'Pièce', mix: 'Conversation' };
  return (diagnostics?.sources || []).filter(row=>row.review).map(row=>{
    const requested = row.requested ? `${row.requested} personne${row.requested>1?'s':''} indiquée${row.requested>1?'s':''} · ` : '';
    const unassigned = row.unassigned_segments ? ` · ${row.unassigned_segments} passage${row.unassigned_segments>1?'s':''} sans voix attribuée${Number.isInteger(row.unassigned_words) ? ` (${row.unassigned_words} mots reconnus)` : ''}` : '';
    return `<p class="field-hint voice-diagnostic">Analyse automatique d’origine · ${escape(labels[row.source] || 'Conversation')} : ${escape(requested)}${escape(row.detected)} voix détectée${row.detected>1?'s':''} · ${escape(row.assigned)} voix attribuée${row.assigned>1?'s':''}${escape(unassigned)}. À vérifier par écoute dans « Nommer les locuteurs ».</p>`;
  }).join('');
}

export function openSpeakerEditor({ model, command, saved, listen, selected, segments = [], hydrate, maxName = 80, focusAfterClose, trigger }) {
  const anchor = trigger || document.activeElement, node = document.createElement('dialog');
  node.className = 'speaker-editor'; node.setAttribute('aria-labelledby', 'voice-editor-title');
  let busy = false, closed=false, current = model, stopSample=()=>{};
  const navigation=()=>node.close();window.addEventListener('hashchange',navigation);
  document.body.append(node);
  const close = () => { if (!busy) node.close(); };
  node.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
  node.addEventListener('close', () => { closed=true;window.removeEventListener('hashchange',navigation);stopSample();node.remove(); const target=focusAfterClose?.() || (anchor?.isConnected && anchor.id ? anchor : document.querySelector('#name-speakers'));target?.focus({ preventScroll: true }); }, { once: true });
  async function run(value) {
    if (busy) return;
    const started=performance.now();
    busy = true; node.querySelectorAll('button,input,select').forEach(el => { el.disabled = true; });
    try { current = await command({ ...value, revision: current.revision, transcript_version: current.transcript_version }); if(closed)return;await saved?.();if(closed)return;render(); const action=node.querySelector(value.type==='name_source'?`[data-name_source="${CSS.escape(value.track_id)}"] [type=submit]`:value.type==='classify_echo'?`[data-echo-voice="${CSS.escape(value.voice_id)}"]`:value.type==='undo'?'[data-undo]':value.type==='rename'?'[data-names] [type=submit]':`[data-${value.type}] [type=submit]`);if(action){const details=action.closest('details');if(details)details.open=true;action.focus({preventScroll:true});} node.querySelector('[role=status]').textContent = value.type === 'undo' ? 'Modification annulée.' : 'Modification conservée.'; }
    catch (error) { if(!closed)node.querySelector('[role=alert]').textContent = error.message; }
    finally { if(closed)return;performance.clearMeasures('speaker-edit');performance.measure('speaker-edit',{start:started,end:performance.now()});busy = false; node.querySelectorAll('button,input,select').forEach(el => { el.disabled = false; }); node.querySelector('[data-undo]').disabled = !current.can_undo;node.querySelectorAll('[data-listen]').forEach(button=>{button.disabled=!current.voices.find(v=>v.id===button.dataset.listen)?.sample;}); }
  }
  function render() {
    const options = current.voices.map((v,index) => `<option value="${escape(v.id)}">Voix ${index+1} · ${escape(v.name)} · ${escape(v.source)}</option>`).join('');
    node.innerHTML = `<div class="dialog-top"><h2 id="voice-editor-title">Nommer les locuteurs</h2><button type="button" class="text-button" data-close>Fermer</button></div>
      <p class="field-hint">Un nom ne réunit jamais deux voix. Les propositions du moteur restent conservées.</p>
      ${(current.source_choices||[]).length?`<details class="source-names"><summary>Nommer les sources de cette réunion</summary><p class="field-hint">Ces noms situent le micro et la visio. Ils ne confirment pas une voix incertaine et ne réunissent aucun groupe.</p>${current.source_choices.map(t=>`<form data-name_source="${escape(t.id)}"><label for="source-name-${escape(t.id)}">${escape(t.label)}</label><input id="source-name-${escape(t.id)}" maxlength="80" autocomplete="off" value="${escape(current.source_aliases?.[t.id]||'')}"><button type="submit" class="btn btn-secondary">Confirmer ce nom de source</button></form>`).join('')}</details>`:''}
      ${speakerDiagnosticsHTML(current.diagnostics)}
      ${current.counts ? `<p class="field-hint">${escape(speakerCountText(current))}. Toutes les voix et tous les passages restent conservés.</p>` : ''}
      <form data-names ${current.voices.length?'':'hidden'}><div class="voice-editor-list">${current.voices.map((v,index) => `<section class="voice-editor-row"><label for="voice-name-${escape(v.id)}">Voix ${index+1} · ${escape(v.source)} · ${v.passages} passage${v.passages > 1 ? 's' : ''}${v.review ? ' · à vérifier' : ''}</label><div class="voice-name-line"><input id="voice-name-${escape(v.id)}" name="${escape(v.id)}" maxlength="${maxName}" value="${escape(v.name)}" autocomplete="off"><button type="button" class="text-button" data-listen="${escape(v.id)}" ${v.sample ? '' : 'disabled'}>Écouter un extrait</button></div></section>`).join('')}</div><button type="submit" class="btn btn-secondary">Enregistrer les noms</button></form>
      ${segments.length ? `<form data-assign><h3>Locuteur du passage</h3><p>${segments.length} passage${segments.length > 1 ? 's' : ''} sélectionné${segments.length > 1 ? 's' : ''}.</p><label for="voice-assign">Attribuer à</label><select id="voice-assign"><option value="">Non attribué</option>${options}</select><button type="submit" class="btn btn-secondary">Attribuer le passage</button></form>` : ''}
      <details><summary>Ajouter un locuteur</summary><form data-create><label for="voice-create">Nom ou rôle</label><input id="voice-create" maxlength="${maxName}" autocomplete="off"><p class="field-hint">${segments.length ? 'Les passages sélectionnés lui seront attribués.' : 'Vous pourrez ensuite lui attribuer des passages.'}</p><button class="btn btn-secondary" type="submit">Créer le locuteur</button></form></details>
      <details ${current.voices.length<2?'hidden':''}><summary>Réunir ces voix</summary><form data-merge><label for="voice-from">Voix à réunir</label><select id="voice-from">${options}</select><label for="voice-target">Voix conservée</label><select id="voice-target">${options}</select><p data-preview class="field-hint"></p><ol data-preview-passages></ol><label class="check-row"><input type="checkbox" required>Je confirme qu’il s’agit de la même personne.</label><button class="btn btn-secondary" type="submit">Réunir les voix</button></form></details>
      <button type="button" class="text-button" data-undo ${current.can_undo ? '' : 'disabled'}>Annuler la dernière modification</button><p role="status" aria-live="polite"></p><p class="form-error" role="alert"></p>`;
    node.querySelector('[data-close]').onclick = close;
    for (const voice of current.voices.filter(v=>v.echo?.suspected || v.echo?.classification==='echo')) {
      const row=[...node.querySelectorAll('.voice-editor-row')].find(r=>r.querySelector('input').name===voice.id);
      const details=document.createElement('details');
      details.innerHTML=`<summary>Écho possible · vérifier cette voix</summary><p class="field-hint">Des mots concordent avec l’ordinateur au même moment. Une personne peut aussi répéter : écoutez avant de choisir. Aucun passage ne sera supprimé.</p><label for="echo-${escape(voice.id)}">Statut de la voix</label><select id="echo-${escape(voice.id)}"><option value="auto">Revenir à l’analyse</option><option value="person">Compter comme personne</option><option value="echo">Classer comme écho</option></select><button type="button" class="btn btn-secondary">Appliquer le statut</button>`;
      details.querySelector('button').dataset.echoVoice=voice.id;
      details.querySelector('button').onclick=()=>run({type:'classify_echo',voice_id:voice.id,resolution:details.querySelector('select').value});
      row.append(details);
    }
    node.querySelectorAll('[data-name_source]').forEach(form=>form.onsubmit=event=>{event.preventDefault();run({type:'name_source',track_id:form.dataset.name_source,name:form.querySelector('input').value});});
    node.querySelector('[data-names]').onsubmit = event => { event.preventDefault(); run({ type: 'rename', names: Object.fromEntries(new FormData(event.currentTarget)), people: Object.fromEntries([...node.querySelectorAll('[data-person-voice]')].map(s => [s.dataset.personVoice, s.value || null])) }); };
    node.querySelectorAll('[data-listen]').forEach(button => { button.onclick = () => {stopSample();stopSample=listen?.(current.voices.find(v => v.id === button.dataset.listen)) || (()=>{});}; });
    node.querySelector('[data-create]').onsubmit = event => { event.preventDefault(); run({ type: 'create', name: node.querySelector('#voice-create').value, segment_ids: segments }); };
    node.querySelector('[data-assign]')?.addEventListener('submit', event => { event.preventDefault(); run({ type: 'assign', voice_id: node.querySelector('#voice-assign').value || null, segment_ids: segments }); });
    node.querySelector('[data-merge]').onsubmit = event => { event.preventDefault(); run({ type: 'merge', from: node.querySelector('#voice-from').value, target: node.querySelector('#voice-target').value }); };
    const preview = () => {
      const from = current.voices.find(v => v.id === node.querySelector('#voice-from').value), target = current.voices.find(v => v.id === node.querySelector('#voice-target').value);
      node.querySelector('[data-preview]').textContent = from && target ? `${from.passages} passage${from.passages>1?'s':''} de « ${from.name} » rejoindront « ${target.name} » (${target.passages} passages). Les identités d’origine restent conservées ; cette action est annulable.` : 'Choisissez deux voix.';
      const list=node.querySelector('[data-preview-passages]');list.replaceChildren();for(const row of from?.preview || []){const item=document.createElement('li');item.textContent=`${Math.floor(row.start/60)}:${String(Math.floor(row.start%60)).padStart(2,'0')} · ${row.text}`;list.append(item);}
    };
    node.querySelectorAll('[data-merge] select').forEach(select => { select.onchange = preview; }); preview();
    node.querySelector('[data-undo]').onclick = () => run({ type: 'undo' });
    hydrate?.(node, current).catch(error => { node.querySelector('[role=alert]').textContent = error.message; });
  }
  render(); node.showModal();
  (selected ? [...node.querySelectorAll('input[name]')].find(input => input.name === selected) : null)?.focus();
  return node;
}

export function playVoiceSample(url,sample,player,failed=()=>{}){
  if(!sample)return ()=>{};
  player?.pause();const audio=new Audio(url);let stopped=false;
  const stop=()=>{stopped=true;audio.pause();audio.removeAttribute('src');audio.load();};
  audio.addEventListener('loadedmetadata',()=>{if(!stopped)audio.currentTime=sample.start;},{once:true});
  audio.addEventListener('timeupdate',()=>{if(audio.currentTime>=sample.end)stop();});
  audio.addEventListener('error',()=>{if(!stopped){failed('Cet extrait ne peut pas être lu. Le fichier original reste conservé.');stop();}},{once:true});
  audio.play().catch(()=>{if(!stopped){failed('La lecture de l’extrait n’a pas démarré. Réessayez.');stop();}});
  return stop;
}
