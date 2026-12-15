// Reçoit le son dans un contexte audio à 16 kHz et le convertit en PCM 16 bits, par paquets d'une demi-
// seconde : le mélange, que lit le moteur, et, quand l'ordinateur et le micro sont tous deux là, leurs deux
// pistes séparées (gauche : ordinateur, droite : micro). Les deux viennent des mêmes trames : elles restent
// alignées à l'échantillon près. Pendant la pause, rien n'est écrit : texte et vidéo restent alignés.
const pcm = value => { const v = Math.max(-1, Math.min(1, value)); return v < 0 ? v * 0x8000 : v * 0x7fff; };

class Pcm16k extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.buffer = new Int16Array(8000);
    this.tracks = options?.processorOptions?.pistes ? new Int16Array(16000) : null;
    this.length = 0;
    this.paused = false;
    this.port.onmessage = event => {
      if (event.data === 'pause') this.paused = true;
      if (event.data === 'reprendre') this.paused = false;
      if (event.data === 'vider') this.flush();
    };
  }

  flush() {
    if (!this.length) { this.port.postMessage(null); return; }
    const mix = this.buffer.slice(0, this.length), message = { mix: mix.buffer }, transfer = [mix.buffer];
    if (this.tracks) {
      const tracks = this.tracks.slice(0, this.length * 2);
      message.pistes = tracks.buffer; transfer.push(tracks.buffer);
    }
    this.length = 0;
    this.port.postMessage(message, transfer);
  }

  process(inputs) {
    const channels = inputs[0];
    if (this.paused || !channels || !channels.length) return true;
    const frames = channels[0].length;
    for (let i = 0; i < frames; i += 1) {
      let value = 0;
      for (const channel of channels) value += channel[i];
      if (this.tracks) {
        this.tracks[2 * this.length] = pcm(channels[0][i]);
        this.tracks[2 * this.length + 1] = pcm(channels[1] ? channels[1][i] : 0);
      }
      this.buffer[this.length++] = pcm(value);
      if (this.length === this.buffer.length) this.flush();
    }
    return true;
  }
}

registerProcessor('pcm-16k', Pcm16k);
