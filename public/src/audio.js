const PIANO_SAMPLES = 'https://gleitz.github.io/midi-js-soundfonts/FluidR3_GM/acoustic_grand_piano-mp3';
const NOTE_NAMES = ['C','Cs','D','Ds','E','F','Fs','G','Gs','A','As','B'];

export const INSTRUMENTS = {
  piano:  { label: 'Piano',  hint: 'sampled acoustic piano' },
  harp:   { label: 'Harp',   hint: 'bright plucked harp' },
  guitar: { label: 'Guitar', hint: 'warm nylon guitar' },
  synth:  { label: 'Synth',  hint: 'glassy synth lead' },
  strings:{ label: 'Strings',hint: 'bowed orchestral strings' }
};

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

  pluck(freq, velocity = .6, instrument = 'piano') {
    if (!this.context) return;
    if (instrument === 'piano') {
      this.playSampledPiano(freq, velocity);
      return;
    }
    const now = this.context.currentTime;
    const v = Math.max(.08, Math.min(1, velocity));
    const voice = this.context.createGain();
    const filter = this.context.createBiquadFilter();
    const output = this.context.createGain();
    const settings = {
      harp:   { type:'triangle', cutoff:7200, peak:.25, attack:.006, decay:2.5, release:2.7, harmonics:[2,3.01], harmonicGain:.16 },
      guitar: { type:'triangle', cutoff:3900, peak:.27, attack:.004, decay:1.65, release:1.9, harmonics:[2,3], harmonicGain:.11 },
      synth:  { type:'sawtooth', cutoff:5200, peak:.19, attack:.025, decay:1.25, release:1.5, harmonics:[1.005,2], harmonicGain:.24 },
      strings:{ type:'sawtooth', cutoff:4600, peak:.17, attack:.22, decay:2.8, release:3.1, harmonics:[1.003,2], harmonicGain:.2 }
    }[instrument] || { type:'triangle', cutoff:5000, peak:.2, attack:.01, decay:2, release:2.2, harmonics:[2], harmonicGain:.15 };

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(settings.cutoff, now);
    filter.Q.value = instrument === 'guitar' ? .8 : .35;
    voice.gain.setValueAtTime(.0001, now);
    voice.gain.exponentialRampToValueAtTime(settings.peak * (.45 + v * .75), now + settings.attack);
    voice.gain.exponentialRampToValueAtTime(.0001, now + settings.decay);
    voice.connect(filter).connect(output).connect(this.master);
    output.gain.value = 1;

    const fundamental = this.context.createOscillator();
    fundamental.type = settings.type;
    fundamental.frequency.setValueAtTime(freq, now);
    fundamental.connect(voice);
    fundamental.start(now);
    fundamental.stop(now + settings.release);

    settings.harmonics.forEach((ratio, index) => {
      const overtone = this.context.createOscillator();
      const overtoneGain = this.context.createGain();
      overtone.type = instrument === 'synth' ? 'sawtooth' : 'sine';
      overtone.frequency.setValueAtTime(freq * ratio, now);
      overtoneGain.gain.value = settings.harmonicGain / (index + 1);
      overtone.connect(overtoneGain).connect(voice);
      overtone.start(now);
      overtone.stop(now + settings.release * (index === 0 ? .8 : .55));
    });

    if (instrument === 'strings') {
      const lfo = this.context.createOscillator();
      const depth = this.context.createGain();
      lfo.frequency.value = 5.2;
      depth.gain.value = 4.2;
      lfo.connect(depth).connect(fundamental.detune);
      lfo.start(now);
      lfo.stop(now + settings.release);
    }
  }

  async playSampledPiano(freq, velocity) {
    try {
      const buffer = await this.loadPianoSample(freq);
      if (!this.context || this.context.state === 'closed') return;
      const source = this.context.createBufferSource();
      const gain = this.context.createGain();
      const midi = Math.round(69 + 12 * Math.log2(freq / 440));
      const sampledMidi = Math.max(36, Math.min(84, midi));
      source.buffer = buffer;
      source.playbackRate.value = 2 ** ((midi - sampledMidi) / 12);
      gain.gain.value = .35 + velocity * .5;
      source.connect(gain).connect(this.master);
      source.start();
    } catch {
      // Keep piano available if the external sample host is unavailable.
      this.pluckFallbackPiano(freq, velocity);
    }
  }

  pluckFallbackPiano(freq, velocity) {
    const now = this.context.currentTime;
    const osc = this.context.createOscillator();
    const gain = this.context.createGain();
    const filter = this.context.createBiquadFilter();
    osc.type = 'triangle';
    osc.frequency.value = freq;
    filter.type = 'lowpass';
    filter.frequency.value = 6200;
    gain.gain.setValueAtTime(.0001, now);
    gain.gain.exponentialRampToValueAtTime(.12 + velocity * .22, now + .008);
    gain.gain.exponentialRampToValueAtTime(.0001, now + 1.8);
    osc.connect(filter).connect(gain).connect(this.master);
    osc.start(now);
    osc.stop(now + 1.9);
  }
}
