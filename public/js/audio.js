// Kingdom Wars — Multi-Layered Medieval Acoustic Audio Engine
// Synthesizes convolution hall reverb, filtered noise textures, brass formants,
// metallic anvil/sword partials, war drums, parchment foley, and scene-adaptive ambience.

class MedievalAudioEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.sfxGain = null;
    this.ambGain = null;
    this.reverbNode = null;
    this.reverbSend = null;
    this.noiseBuffers = {};
    this.ambientNodes = null;
    this.currentScene = null;

    const saved = this._loadPrefs();
    this.muted = saved.muted;
    this.masterVol = saved.masterVol;
    this.sfxVol = saved.sfxVol;
    this.ambVol = saved.ambVol;
  }

  _loadPrefs() {
    try {
      const raw = JSON.parse(localStorage.getItem('kw_audio_prefs') || '{}');
      return {
        muted: Boolean(raw.muted),
        masterVol: typeof raw.masterVol === 'number' ? raw.masterVol : 0.78,
        sfxVol: typeof raw.sfxVol === 'number' ? raw.sfxVol : 0.85,
        ambVol: typeof raw.ambVol === 'number' ? raw.ambVol : 0.32,
      };
    } catch {
      return { muted: false, masterVol: 0.78, sfxVol: 0.85, ambVol: 0.32 };
    }
  }

  _savePrefs() {
    try {
      localStorage.setItem(
        'kw_audio_prefs',
        JSON.stringify({
          muted: this.muted,
          masterVol: this.masterVol,
          sfxVol: this.sfxVol,
          ambVol: this.ambVol,
        })
      );
    } catch {}
  }

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();

      // Master bus with warm limiter/compressor
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 18;
      comp.ratio.value = 4;
      comp.attack.value = 0.005;
      comp.release.value = 0.16;

      this.masterGain = this.ctx.createGain();
      this.sfxGain = this.ctx.createGain();
      this.ambGain = this.ctx.createGain();

      // Synthesized stone-hall / canyon convolution reverb (1.9s warm decay)
      this.reverbNode = this.ctx.createConvolver();
      this.reverbNode.buffer = this._createImpulseResponse(1.85, 2.7);
      this.reverbSend = this.ctx.createGain();
      this.reverbSend.gain.value = 0.34;

      const reverbFilter = this.ctx.createBiquadFilter();
      reverbFilter.type = 'lowpass';
      reverbFilter.frequency.value = 2600;

      this.sfxGain.connect(comp);
      this.sfxGain.connect(this.reverbSend);
      this.reverbSend.connect(this.reverbNode);
      this.reverbNode.connect(reverbFilter);
      reverbFilter.connect(comp);

      this.ambGain.connect(comp);
      comp.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      this._buildNoiseBuffers();
      this._applyVolumes();
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (this.currentScene && !this.ambientNodes) {
      this.setScene(this.currentScene);
    }
    return true;
  }

  _createImpulseResponse(durationSec, decay) {
    const rate = this.ctx.sampleRate;
    const len = Math.floor(rate * durationSec);
    const buf = this.ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        // Early reflections + smooth diffused stone-hall tail
        const env = Math.pow(1 - t, decay);
        const white = Math.random() * 2 - 1;
        lp = lp * 0.62 + white * 0.38;
        data[i] = lp * env * (i < rate * 0.04 ? 0.85 : 0.52);
      }
    }
    return buf;
  }

  _buildNoiseBuffers() {
    const rate = this.ctx.sampleRate;
    // 2s white noise
    const wb = this.ctx.createBuffer(1, rate * 2, rate);
    const wd = wb.getChannelData(0);
    for (let i = 0; i < wd.length; i++) wd[i] = Math.random() * 2 - 1;
    this.noiseBuffers.white = wb;

    // 3s pink/brown wind noise
    const bb = this.ctx.createBuffer(1, rate * 3, rate);
    const bd = bb.getChannelData(0);
    let last = 0;
    for (let i = 0; i < bd.length; i++) {
      const w = Math.random() * 2 - 1;
      last = (last + 0.03 * w) / 1.03;
      bd[i] = Math.max(-1, Math.min(1, last * 4.5));
    }
    this.noiseBuffers.brown = bb;
  }

  _applyVolumes() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const m = this.muted ? 0 : this.masterVol;
    this.masterGain.gain.setTargetAtTime(m, now, 0.04);
    this.sfxGain.gain.setTargetAtTime(this.sfxVol, now, 0.04);
    this.ambGain.gain.setTargetAtTime(this.ambVol, now, 0.08);
  }

  setMuted(flag) {
    this.muted = Boolean(flag);
    this._savePrefs();
    this._applyVolumes();
  }

  setVolumes({ master, sfx, amb }) {
    if (typeof master === 'number') this.masterVol = Math.max(0, Math.min(1, master));
    if (typeof sfx === 'number') this.sfxVol = Math.max(0, Math.min(1, sfx));
    if (typeof amb === 'number') this.ambVol = Math.max(0, Math.min(1, amb));
    this._savePrefs();
    this._applyVolumes();
  }

  // Adaptive Ambient Soundscape ('lobby' | 'castle' | 'world')
  setScene(scene) {
    this.currentScene = scene;
    if (!this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    if (!this.ambientNodes) {
      // Layer 1: Filtered wind bed
      const windSrc = this.ctx.createBufferSource();
      windSrc.buffer = this.noiseBuffers.brown;
      windSrc.loop = true;

      const windFilter = this.ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 340;
      windFilter.Q.value = 1.2;

      // Slow LFO modulating wind sweep
      const lfo = this.ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 0.09;
      const lfoGain = this.ctx.createGain();
      lfoGain.gain.value = 140;
      lfo.connect(lfoGain);
      lfoGain.connect(windFilter.frequency);

      const windGain = this.ctx.createGain();
      windGain.gain.value = 0.22;

      windSrc.connect(windFilter);
      windFilter.connect(windGain);
      windGain.connect(this.ambGain);

      // Layer 2: Warm medieval modal drone (D2 + A2 fifth harmonic pad)
      const drone1 = this.ctx.createOscillator();
      const drone2 = this.ctx.createOscillator();
      drone1.type = 'triangle';
      drone2.type = 'sine';
      drone1.frequency.value = 73.42; // D2
      drone2.frequency.value = 110.0; // A2

      const droneLP = this.ctx.createBiquadFilter();
      droneLP.type = 'lowpass';
      droneLP.frequency.value = 240;

      const droneGain = this.ctx.createGain();
      droneGain.gain.value = 0.08;

      drone1.connect(droneLP);
      drone2.connect(droneLP);
      droneLP.connect(droneGain);
      droneGain.connect(this.ambGain);

      windSrc.start(now);
      lfo.start(now);
      drone1.start(now);
      drone2.start(now);

      this.ambientNodes = { windFilter, windGain, droneLP, droneGain, drone1, drone2 };
    }

    const a = this.ambientNodes;
    if (scene === 'world') {
      a.windFilter.frequency.setTargetAtTime(460, now, 0.5);
      a.windGain.gain.setTargetAtTime(0.32, now, 0.5);
      a.droneGain.gain.setTargetAtTime(0.10, now, 0.5);
      a.drone1.frequency.setTargetAtTime(65.41, now, 0.6); // C2
      a.drone2.frequency.setTargetAtTime(98.0, now, 0.6);  // G2
    } else if (scene === 'castle') {
      a.windFilter.frequency.setTargetAtTime(280, now, 0.5);
      a.windGain.gain.setTargetAtTime(0.18, now, 0.5);
      a.droneGain.gain.setTargetAtTime(0.06, now, 0.5);
      a.drone1.frequency.setTargetAtTime(73.42, now, 0.6); // D2
      a.drone2.frequency.setTargetAtTime(110.0, now, 0.6); // A2
    } else {
      a.windFilter.frequency.setTargetAtTime(340, now, 0.5);
      a.windGain.gain.setTargetAtTime(0.24, now, 0.5);
      a.droneGain.gain.setTargetAtTime(0.09, now, 0.5);
    }
  }

  // ---- Internal synthesis primitives ----
  _noiseBurst(start, dur, filterType, freq, q, gainPeak, endFreq = null) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffers.white;
    const flt = this.ctx.createBiquadFilter();
    flt.type = filterType;
    flt.frequency.setValueAtTime(freq, start);
    if (endFreq) flt.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), start + dur);
    flt.Q.value = q;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(gainPeak, start + Math.min(0.015, dur * 0.25));
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);

    src.connect(flt);
    flt.connect(g);
    g.connect(this.sfxGain);
    src.start(start);
    src.stop(start + dur + 0.02);
  }

  _drumHit(start, pitchStart = 128, pitchEnd = 46, dur = 0.28, vol = 0.5) {
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(pitchStart, start);
    osc.frequency.exponentialRampToValueAtTime(pitchEnd, start + dur * 0.65);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, start);
    g.gain.linearRampToValueAtTime(vol, start + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);

    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(start);
    osc.stop(start + dur + 0.02);

    // Drumhead skin transient
    this._noiseBurst(start, 0.07, 'bandpass', 240, 1.4, vol * 0.45, 95);
  }

  _brassVoice(start, freq, dur, vol = 0.22) {
    // Dual detuned sawtooth oscillators through warm brass formant filter
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(vol, start + Math.min(0.09, dur * 0.22));
    g.gain.setValueAtTime(vol * 0.88, start + dur * 0.72);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(freq * 2.2, start);
    lp.frequency.linearRampToValueAtTime(freq * 5.2, start + Math.min(0.14, dur * 0.3));
    lp.frequency.exponentialRampToValueAtTime(freq * 2.0, start + dur);
    lp.Q.value = 1.6;

    for (const detune of [-7, 7]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, start);
      osc.detune.value = detune;
      osc.connect(lp);
      osc.start(start);
      osc.stop(start + dur + 0.03);
    }

    // Sub reinforcement triangle
    const sub = this.ctx.createOscillator();
    sub.type = 'triangle';
    sub.frequency.setValueAtTime(freq * 0.5, start);
    const subG = this.ctx.createGain();
    subG.gain.value = 0.4;
    sub.connect(subG);
    subG.connect(lp);
    sub.start(start);
    sub.stop(start + dur + 0.03);

    lp.connect(g);
    g.connect(this.sfxGain);
  }

  _metallicStrike(start, baseFreq, dur, vol = 0.2) {
    // Inharmonic partials for forged iron / steel / gold coin resonance
    const ratios = [1.0, 1.41, 2.13, 2.91, 4.18];
    ratios.forEach((r, idx) => {
      const osc = this.ctx.createOscillator();
      osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(baseFreq * r, start);
      const g = this.ctx.createGain();
      const pVol = vol / (idx * 0.85 + 1);
      g.gain.setValueAtTime(0.0001, start);
      g.gain.linearRampToValueAtTime(pVol, start + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, start + dur / (1 + idx * 0.35));
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(start);
      osc.stop(start + dur + 0.02);
    });
  }

  _pluckedLute(start, freq, dur = 0.65, vol = 0.18) {
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, start);

    const osc2 = this.ctx.createOscillator();
    osc2.type = 'sawtooth';
    osc2.frequency.setValueAtTime(freq * 2, start);

    const flt = this.ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(freq * 5.5, start);
    flt.frequency.exponentialRampToValueAtTime(freq * 1.4, start + dur);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(vol, start + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);

    const g2 = this.ctx.createGain();
    g2.gain.value = 0.25;

    osc.connect(flt);
    osc2.connect(g2);
    g2.connect(flt);
    flt.connect(g);
    g.connect(this.sfxGain);

    osc.start(start);
    osc2.start(start);
    osc.stop(start + dur + 0.02);
    osc2.stop(start + dur + 0.02);
  }

  // ---- Public Multi-Layered Sound Effects ----
  play(kind) {
    if (!this.unlock()) return;
    if (this.muted) return;
    const now = this.ctx.currentTime + 0.005;

    switch (kind) {
      case 'ui_click': {
        // Parchment rustle + walnut wood tap + subtle bronze latch
        this._noiseBurst(now, 0.055, 'bandpass', 1800, 1.5, 0.12, 900);
        this._drumHit(now, 210, 95, 0.06, 0.22);
        this._metallicStrike(now + 0.008, 1240, 0.08, 0.04);
        break;
      }

      case 'seal': {
        // Wax seal stamp thud + parchment crease + resonant seal ring
        this._drumHit(now, 155, 58, 0.18, 0.42);
        this._noiseBurst(now, 0.09, 'bandpass', 1400, 1.1, 0.16, 650);
        this._pluckedLute(now + 0.04, 293.66, 0.45, 0.12);
        break;
      }

      case 'coins': {
        // Cascading medieval gold sovereign coins
        [0, 0.055, 0.105, 0.17].forEach((dt, i) => {
          this._metallicStrike(now + dt, 1850 + i * 210, 0.26, 0.12);
        });
        this._noiseBurst(now, 0.14, 'highpass', 3200, 0.8, 0.07);
        break;
      }

      case 'build_start': {
        // Blacksmith hammer on anvil + heavy timber drop + mortar dust
        this._metallicStrike(now, 740, 0.32, 0.22);
        this._drumHit(now + 0.04, 140, 52, 0.22, 0.42);
        this._noiseBurst(now + 0.03, 0.14, 'bandpass', 850, 0.9, 0.22, 320);
        this._metallicStrike(now + 0.21, 820, 0.26, 0.18);
        break;
      }

      case 'build_done': {
        // Double anvil cadence + warm royal fifth brass chord
        this._metallicStrike(now, 680, 0.22, 0.16);
        this._metallicStrike(now + 0.14, 910, 0.28, 0.18);
        this._brassVoice(now + 0.18, 220.0, 0.58, 0.17);
        this._brassVoice(now + 0.22, 329.63, 0.62, 0.15);
        this._pluckedLute(now + 0.25, 440.0, 0.65, 0.14);
        break;
      }

      case 'train_start': {
        // Unsheathing steel blade + heavy leather boot march
        this._noiseBurst(now, 0.22, 'bandpass', 1400, 3.2, 0.18, 4200);
        this._metallicStrike(now + 0.04, 1480, 0.25, 0.12);
        this._drumHit(now + 0.12, 115, 48, 0.16, 0.34);
        this._drumHit(now + 0.28, 110, 46, 0.16, 0.30);
        break;
      }

      case 'train_done': {
        // Military snare taps + short bugle call
        for (let i = 0; i < 4; i++) {
          this._noiseBurst(now + i * 0.065, 0.045, 'bandpass', 1200, 1.8, 0.14);
        }
        this._brassVoice(now + 0.24, 293.66, 0.26, 0.16);
        this._brassVoice(now + 0.42, 440.0, 0.46, 0.18);
        break;
      }

      case 'march_horn': {
        // Layered War Horn + War Drums + Distant Gallop
        this._drumHit(now, 118, 42, 0.36, 0.55);
        this._drumHit(now + 0.24, 112, 40, 0.34, 0.48);
        this._drumHit(now + 0.48, 125, 44, 0.42, 0.58);
        this._brassVoice(now + 0.06, 146.83, 0.85, 0.22); // D3
        this._brassVoice(now + 0.18, 220.0, 0.95, 0.20);  // A3
        this._brassVoice(now + 0.42, 293.66, 0.85, 0.17); // D4
        // Hoofbeat echoes
        [0.62, 0.72, 0.84, 0.95, 1.08].forEach((dt, i) => {
          this._noiseBurst(now + dt, 0.04, 'bandpass', 520, 1.8, 0.12 * (1 - i * 0.15));
        });
        break;
      }

      case 'scout': {
        // Fast wind whoosh + double horse hooves + brass click
        this._noiseBurst(now, 0.28, 'bandpass', 600, 1.4, 0.16, 1900);
        this._drumHit(now + 0.07, 170, 75, 0.09, 0.20);
        this._drumHit(now + 0.16, 165, 72, 0.09, 0.18);
        this._metallicStrike(now + 0.22, 1620, 0.14, 0.08);
        break;
      }

      case 'battle_win': {
        // Steel sword clash + war drum + triumphant brass triad
        this._metallicStrike(now, 1180, 0.28, 0.22);
        this._noiseBurst(now, 0.16, 'bandpass', 2400, 1.5, 0.20, 900);
        this._drumHit(now + 0.06, 124, 44, 0.34, 0.52);
        this._metallicStrike(now + 0.14, 1420, 0.26, 0.18);
        this._brassVoice(now + 0.22, 293.66, 0.45, 0.19);
        this._brassVoice(now + 0.38, 369.99, 0.52, 0.18);
        this._brassVoice(now + 0.52, 440.0, 0.85, 0.22);
        this._brassVoice(now + 0.52, 587.33, 0.85, 0.14);
        break;
      }

      case 'battle_lose': {
        // Heavy shield crunch + somber iron bell toll + low minor horn
        this._drumHit(now, 105, 36, 0.42, 0.56);
        this._noiseBurst(now, 0.22, 'lowpass', 720, 1.1, 0.24, 220);
        this._metallicStrike(now + 0.08, 310, 1.15, 0.22);
        this._brassVoice(now + 0.16, 146.83, 0.95, 0.20);
        this._brassVoice(now + 0.24, 174.61, 0.95, 0.16); // F3 minor
        break;
      }

      case 'alarm': {
        // Urgent castle watchtower bell + distant danger horn
        this._metallicStrike(now, 490, 0.85, 0.24);
        this._metallicStrike(now + 0.42, 490, 0.85, 0.22);
        this._brassVoice(now + 0.12, 138.59, 0.72, 0.18);
        break;
      }

      case 'fanfare': {
        // Grand royal brass + lute flourish
        const notes = [293.66, 369.99, 440.0, 587.33];
        notes.forEach((f, i) => {
          this._pluckedLute(now + i * 0.09, f, 0.8, 0.16);
          this._brassVoice(now + 0.12 + i * 0.11, f * 0.5, 0.75, 0.16);
        });
        this._drumHit(now + 0.1, 130, 48, 0.35, 0.45);
        this._drumHit(now + 0.45, 135, 50, 0.42, 0.50);
        break;
      }

      case 'research':
      case 'heal': {
        // Warm medieval harp/lute arpeggio + parchment shimmer
        this._noiseBurst(now, 0.12, 'bandpass', 2200, 1.4, 0.10, 1100);
        [293.66, 369.99, 440.0, 587.33].forEach((f, i) => {
          this._pluckedLute(now + i * 0.075, f, 0.65, 0.15);
        });
        break;
      }

      default:
        this.play('ui_click');
    }
  }
}

export const audio = new MedievalAudioEngine();
