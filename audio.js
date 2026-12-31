const PIANO_SAMPLES = 'https://gleitz.github.io/midi-js-soundfonts/FluidR3_GM/acoustic_grand_piano-mp3';
const NOTE_NAMES = ['C','Cs','D','Ds','E','F','Fs','G','Gs','A','As','B'];

export class Synth {
  constructor() { this.context = null; this.master = null; this.samples = new Map(); this.loading = new Map(); }

  async start() {
    if (!this.context) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) throw new Error('Web Audio is not supported in this browser.');
      this.context = new Ctx({ latencyHint: 'interactive' });
      this.master = this.context.createGain();
      this.master.gain.value = .62;
      const limiter = this.context.createDynamicsCompressor();
      limiter.threshold.value = -14;
      limiter.ratio.value = 8;
      this.master.connect(limiter).connect(this.context.destination);
    }
    if (this.context.state === 'suspended') await this.context.resume();
  }

  async loadPianoSample(freq) {
    const midi = Math.max(36, Math.min(84, Math.round(69 + 12 * Math.log2(freq / 440))));
    if (this.samples.has(midi)) return this.samples.get(midi);
    if (this.loading.has(midi)) return this.loading.get(midi);
    const promise = (async () => {
      const name = NOTE_NAMES[midi % 12] + (Math.floor(midi / 12) - 1);
      const response = await fetch(`${PIANO_SAMPLES}/${name}.mp3`);
      if (!response.ok) throw new Error(`Piano sample unavailable (${response.status})`);
      const buffer = await this.context.decodeAudioData(await response.arrayBuffer());
      this.samples.set(midi, buffer);
      return buffer;
    })().finally(() => this.loading.delete(midi));
    this.loading.set(midi, promise);
    return promise;
  }

  pluck(freq, velocity = .6, style = 'piano') {
    if (!this.context) return;
    if (style === 'piano') {
      this.playSampledPiano(freq, velocity);
      return;
    }
    this.playSynthString(freq, velocity);
  }

  async playSampledPiano(freq, velocity) {
    try {
      const buffer = await this.loadPianoSample(freq);
      const source = this.context.createBufferSource();
      const gain = this.context.createGain();
      const midi = Math.round(69 + 12 * Math.log2(freq / 440));
      source.buffer = buffer;
      source.playbackRate.value = 2 ** ((midi - Math.max(36, Math.min(84, midi))) / 12);
      gain.gain.value = .35 + velocity * .5;
      source.connect(gain).connect(this.master);
      source.start();
    } catch (error) {
      // Keep the instrument playable if the external sample host is unavailable.
      this.playSynthString(freq, velocity, 'piano');
    }
  }

  playSynthString(freq, velocity, style = 'string') {
    const now = this.context.currentTime;
    const gain = this.context.createGain();
    const filter = this.context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(style === 'piano' ? 2200 + velocity * 9000 : 6000, now);
    gain.gain.setValueAtTime(.0001, now);
    gain.gain.exponentialRampToValueAtTime(.12 + velocity * .22, now + .008);
    gain.gain.exponentialRampToValueAtTime(.0001, now + (style === 'piano' ? 1.8 : 2.7));
    filter.connect(gain).connect(this.master);
    const fundamental = this.context.createOscillator();
    fundamental.type = style === 'piano' ? 'triangle' : 'sawtooth';
    fundamental.frequency.setValueAtTime(freq, now);
    fundamental.connect(filter);
    fundamental.start(now);
    fundamental.stop(now + 3);
    const overtone = this.context.createOscillator();
    const overtoneGain = this.context.createGain();
    overtone.type = 'sine';
    overtone.frequency.setValueAtTime(freq * 2.01, now);
    overtoneGain.gain.value = .18;
    overtone.connect(overtoneGain).connect(filter);
    overtone.start(now);
    overtone.stop(now + 1.1);
  }
}
