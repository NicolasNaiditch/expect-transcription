// Information de sortie et confirmation humaine ; aucune inférence d’annulation d’écho USB.
export function observeAudioOutput(host, { read } = {}) {
  host.innerHTML = '<p class="field-hint" data-route role="status">Sortie audio : lecture des informations disponibles…</p><label>Votre écoute<select data-listen-kind><option value="">À confirmer</option><option value="speakers">Enceintes</option><option value="headphones">Casque</option><option value="conference">Haut-parleur de conférence</option></select></label><p class="field-hint" data-warning></p>';
  let signature = null, disposed = false, reading = false;
  const choice = host.querySelector('select'), warning = host.querySelector('[data-warning]');
  function warn() {
    warning.textContent = choice.value === 'speakers' ? 'Les enceintes peuvent renvoyer la visio dans votre micro. Un casque limite ce doublon ; le traitement logiciel ne garantit pas son retrait.'
      : choice.value === 'headphones' ? 'Casque déclaré : le son de la visio reste séparé de celui de la pièce.'
      : choice.value === 'conference' ? 'Vérifiez que ce haut-parleur retire lui-même l’écho. Une connexion USB ne le garantit pas.'
      : 'Type d’écoute inconnu : confirmez-le. Avec des enceintes, le micro peut reprendre la visio.';
  }
  choice.onchange = warn; warn();
  async function refresh(changedByEvent=false) {
    if (reading || disposed) return;
    reading = true;
    try {
      let value;
      try { value = await read?.(); } catch {}
      if (!value?.name) {
        const devices = await navigator.mediaDevices?.enumerateDevices?.() || [];
        const device = devices.find(d => d.kind === 'audiooutput' && d.deviceId === 'default');
        value = { device_id: device?.groupId || device?.deviceId, name: device?.label || 'Non indiquée par le système', transport: 'unknown', data_source: 'unknown' };
      }
      if (disposed) return;
      const next = JSON.stringify([value.device_id,value.name, value.transport, value.data_source]);
      if (signature !== next || changedByEvent) {
        const changed = signature !== null || changedByEvent; signature = next;
        choice.value = value.data_source === 'ispk' ? 'speakers' : value.data_source === 'hdpn' ? 'headphones' : '';
        host.querySelector('[data-route]').textContent = `${changed ? 'Sortie audio modifiée' : 'Sortie audio'} : ${value.name}.`;
        warn();
      }
    } catch { if (!disposed) host.querySelector('[data-route]').textContent = 'Sortie audio non indiquée. Confirmez votre type d’écoute.'; }
    finally { reading = false; }
  }
  const timer = setInterval(refresh, 10000);
  const onDeviceChange=()=>refresh(true);
  navigator.mediaDevices?.addEventListener?.('devicechange', onDeviceChange); refresh();
  return () => { disposed = true; clearInterval(timer); navigator.mediaDevices?.removeEventListener?.('devicechange', onDeviceChange); };
}
