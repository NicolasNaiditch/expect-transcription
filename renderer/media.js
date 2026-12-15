// Mélange les sons du micro et de l’ordinateur et conserve leurs pistes audio.
const SILENCE_DB = -55;

function dbfs(analyser, data) {
  analyser.getFloatTimeDomainData(data);
  let sum = 0;
  for (const value of data) sum += value * value;
  return 10 * Math.log10(sum / data.length + 1e-12);
}

const AUDIO_BITS = 32_000;

export async function openCapture({ systemAudio, micro, microId }) {
  // Chromium requiert un flux d’affichage pour le son système. Seules ses pistes audio sont enregistrées.
  const display = systemAudio ? await navigator.mediaDevices.getDisplayMedia({
    video: { frameRate: { max: 1 }, width: { max: 320 }, height: { max: 200 } }, audio: true
  }) : null;
  // getDisplayMedia impose une piste d’affichage à l’ouverture. Libérer cette piste dès que le son est disponible.
  for (const track of display?.getVideoTracks() || []) { display.removeTrack(track); track.stop(); }
  let mic = null, echo = null;
  if (micro) {
    // Annulation d'écho du micro. Quand le son de l'ordinateur est aussi enregistré, on demande le mode « all »
    // (tout le son joué par l'ordinateur, visio comprise) : ce son a déjà sa propre piste et ne doit pas revenir
    // par les enceintes dans le micro. Sinon, `true` laisse Chromium choisir son traitement : sa couverture
    // dépend du système et n'est pas une garantie concernant les autres applications. Ce mode se demande à l'ouverture
    // (Chromium 156 ignore un changement ensuite) ; ce qui est obtenu est relevé tel que Chromium le dit.
    const demande = display?.getAudioTracks()[0]?.readyState === 'live' ? 'all' : 'true';
    const audio = { deviceId: microId ? { exact: microId } : undefined, echoCancellation: demande === 'all' ? { ideal: 'all' } : true, noiseSuppression: true, autoGainControl: true };
    try {
      mic = await navigator.mediaDevices.getUserMedia({ audio });
    } catch (error) {
      display?.getTracks().forEach(track => track.stop());
      // Sous Windows, « applications de bureau » coupé dans la confidentialité du micro donne un refus ou un micro illisible.
      const refuse = ['NotAllowedError', 'SecurityError', 'NotReadableError', 'AbortError'].includes(error.name);
      throw Object.assign(new Error(refuse ? 'Le micro n’est pas autorisé pour Expect Transcription, ou une autre application le garde.'
        : 'Le micro choisi ne répond pas. Branchez-le ou choisissez-en un autre.'), { source: 'micro', refuse });
    }
    echo = echoMode(mic.getAudioTracks()[0], demande);
  }
  return { display, mic, echo };
}

const ECHO_MODES = ['true', 'false', 'all', 'remote-only'];
export function echoMode(track, demande) {
  const supported = track?.getCapabilities?.().echoCancellation;
  const modes = (Array.isArray(supported) ? supported : []).map(String).filter(mode => ECHO_MODES.includes(mode));
  const obtenu = track?.getSettings?.().echoCancellation;
  return { demande, obtenu: obtenu === undefined ? null : String(obtenu), modes };
}

export function echoWarning(mode) {
  if (mode?.demande !== 'all' || mode.obtenu === 'all') return null;
  return { level: 'warn', text: 'L’annulation d’écho de tout l’ordinateur n’est pas confirmée. Le son des enceintes peut revenir dans votre micro : utilisez un casque. Les deux pistes restent conservées.' };
}

export function systemAudioState(display, requested) {
  if (!requested) return 'non-demande';
  const track = display?.getAudioTracks()[0];
  if (!track) return 'refuse';
  // macOS sans autorisation « Audio du système » : la piste naît terminée et muette, sans erreur.
  if (track.readyState === 'ended') return 'muet';
  return 'ok';
}

export class Session {
  constructor({ display, mic, id, onVideo, onAudio, onTracks, onEvent }) {
    Object.assign(this, { display, mic, id, onVideo, onAudio, onTracks, onEvent });
    // Niveau du mélange tous les dixièmes de seconde : le ruban du studio.
    this.history = [];
    this.queue = Promise.resolve();
    this.levels = {};
    this.lastSound = {};
    this.started = 0;
    this.pausedAt = 0;
    this.pausedTotal = 0;
  }

  async start() {
    const context = new AudioContext({ sampleRate: 48000 });
    const speech = new AudioContext({ sampleRate: 16000 });
    await speech.audioWorklet.addModule('pcm-worklet.js');
    // Le mélange est mono : deux voies identiques ne doublent que le poids du fichier.
    const mixed = context.createMediaStreamDestination();
    mixed.channelCount = 1;
    mixed.channelCountMode = 'explicit';
    const inputs = [['ordinateur', this.display?.getAudioTracks()[0]], ['micro', this.mic?.getAudioTracks()[0]]]
      .filter(([, track]) => track && track.readyState !== 'ended');
    // Les deux sons : chacun sur sa voie d'un même nœud (ordinateur à gauche, micro à droite), sans mélange
    // avant le processeur, qui écrit le mélange et les deux pistes. Un seul son : il arrive tel quel.
    this.pistes = inputs.length === 2;
    const worklet = new AudioWorkletNode(speech, 'pcm-16k', { numberOfInputs: 1, numberOfOutputs: 0, channelCount: this.pistes ? 2 : 1, channelCountMode: 'explicit',
      channelInterpretation: this.pistes ? 'discrete' : 'speakers', processorOptions: { pistes: this.pistes } });
    const merger = this.pistes ? speech.createChannelMerger(2) : null;
    merger?.connect(worklet);
    worklet.port.onmessage = event => {
      if (!event.data) { this.flushed?.(); return; }
      this.onAudio(event.data.mix);
      if (event.data.pistes) this.onTracks?.(event.data.pistes);
    };
    // Sources encore vivantes : à la dernière perdue, le studio arrête la prise au lieu de compter du silence.
    this.active = new Set(inputs.map(([name]) => name));
    for (const [index, [name, track]] of inputs.entries()) {
      const stream = new MediaStream([track]);
      const analyser = context.createAnalyser();
      analyser.fftSize = 2048;
      context.createMediaStreamSource(stream).connect(analyser);
      analyser.connect(mixed);
      const source = speech.createMediaStreamSource(stream);
      if (merger) source.connect(merger, 0, index); else source.connect(worklet);
      this.levels[name] = { analyser, data: new Float32Array(analyser.fftSize), db: -100 };
      this.lastSound[name] = performance.now();
      track.addEventListener('ended', () => {
        if (!this.active.delete(name)) return;
        this.onEvent({ type: 'source-arretee', source: name, restantes: [...this.active] });
      });
    }
    this.mix = context.createAnalyser();
    this.mix.fftSize = 2048;
    context.createMediaStreamSource(mixed.stream).connect(this.mix);
    this.mixData = new Float32Array(this.mix.fftSize);
    this.recorder = new MediaRecorder(new MediaStream(mixed.stream.getAudioTracks()), {
      mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: AUDIO_BITS
    });
    this.recorder.ondataavailable = event => {
      if (!event.data.size) return;
      this.queue = this.queue.then(() => event.data.arrayBuffer()).then(buffer => this.onVideo(buffer));
    };
    Object.assign(this, { context, speech, worklet });
    this.recorder.start(1000);
    this.started = performance.now();
    this.sampler = setInterval(() => {
      if (this.pausedAt) return;
      this.history.push(Math.max(0, Math.min(1, (dbfs(this.mix, this.mixData) + 60) / 60)));
      if (this.history.length > 600) this.history.splice(0, this.history.length - 600);
    }, 100);
  }

  elapsed() {
    const now = this.pausedAt || performance.now();
    return this.started ? (now - this.started - this.pausedTotal) / 1000 : 0;
  }

  measure() {
    const now = performance.now(), result = {};
    for (const [name, level] of Object.entries(this.levels)) {
      level.db = dbfs(level.analyser, level.data);
      if (level.db > SILENCE_DB) this.lastSound[name] = now;
      result[name] = { db: level.db, silence_s: this.pausedAt ? 0 : (now - this.lastSound[name]) / 1000 };
    }
    return result;
  }

  pause() {
    if (this.pausedAt) return;
    this.recorder.pause();
    this.worklet.port.postMessage('pause');
    this.pausedAt = performance.now();
  }

  resume() {
    if (!this.pausedAt) return;
    this.pausedTotal += performance.now() - this.pausedAt;
    this.pausedAt = 0;
    for (const name of Object.keys(this.lastSound)) this.lastSound[name] = performance.now();
    this.worklet.port.postMessage('reprendre');
    this.recorder.resume();
  }

  // Attend le dernier morceau vidéo et le dernier paquet audio avant de rendre la main.
  async stop() {
    const stopped = new Promise(resolve => { this.recorder.onstop = resolve; });
    const flushed = new Promise(resolve => { this.flushed = resolve; });
    if (this.recorder.state !== 'inactive') this.recorder.stop();
    this.worklet.port.postMessage('vider');
    await Promise.race([Promise.all([stopped, flushed]), new Promise(resolve => setTimeout(resolve, 3000))]);
    await this.queue;
    this.release();
  }

  release() {
    clearInterval(this.sampler);
    for (const stream of [this.display, this.mic]) stream?.getTracks().forEach(track => track.stop());
    this.context?.close();
    this.speech?.close();
  }
}

export async function microphones() {
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.filter(device => device.kind === 'audioinput').map((device, index) => ({ id: device.deviceId, nom: device.label || `Micro ${index + 1}` }));
  } catch {
    return [];
  }
}
