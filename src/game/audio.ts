import type { WeaponId } from '../engine/types';

export type MusicTrack = 'none' | 'title' | 'arena' | 'boss' | 'victory' | 'gameover';

// Pentatonic / heroic 8-bit frequency helper (MIDI note -> Hz)
function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

const TRACKS: Record<
  Exclude<MusicTrack, 'none'>,
  { bpm: number; loop: boolean; lead: number[]; bass: number[] }
> = {
  title: {
    bpm: 126,
    loop: true,
    lead: [69, 0, 72, 76, 79, 0, 76, 74, 72, 0, 69, 67, 69, 0, 72, 76],
    bass: [45, 45, 52, 45, 48, 48, 55, 48, 43, 43, 50, 43, 45, 45, 52, 45],
  },
  arena: {
    bpm: 148,
    loop: true,
    lead: [
      74, 0, 77, 81, 0, 79, 77, 74, 72, 0, 74, 77, 81, 84, 81, 77,
      74, 0, 77, 81, 86, 0, 84, 81, 79, 77, 76, 74, 72, 74, 77, 0,
    ],
    bass: [
      50, 50, 57, 50, 48, 48, 55, 48, 46, 46, 53, 46, 48, 48, 55, 52,
      50, 50, 57, 50, 53, 53, 60, 53, 46, 46, 53, 46, 45, 45, 52, 45,
    ],
  },
  boss: {
    bpm: 172,
    loop: true,
    lead: [
      69, 70, 73, 76, 73, 70, 69, 0, 76, 77, 81, 77, 76, 73, 70, 69,
      81, 0, 82, 81, 77, 76, 73, 70, 69, 73, 76, 79, 81, 0, 76, 0,
    ],
    bass: [
      45, 45, 45, 57, 46, 46, 46, 58, 45, 45, 45, 57, 43, 43, 48, 43,
      45, 45, 57, 45, 46, 46, 58, 46, 45, 45, 52, 45, 43, 44, 45, 45,
    ],
  },
  victory: {
    bpm: 138,
    loop: false,
    lead: [72, 76, 79, 84, 0, 79, 84, 88, 0, 86, 84, 88, 91, 91, 0, 0],
    bass: [48, 55, 52, 60, 48, 55, 60, 64, 53, 60, 55, 62, 60, 60, 0, 0],
  },
  gameover: {
    bpm: 108,
    loop: false,
    lead: [76, 75, 74, 72, 0, 69, 68, 67, 64, 0, 62, 60, 0, 0, 0, 0],
    bass: [48, 47, 46, 45, 45, 44, 43, 41, 40, 40, 38, 36, 0, 0, 0, 0],
  },
};

/** Pure Web Audio API 8-bit chiptune music & SFX synthesizer (zero external audio files). */
export class RetroAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private muted = false;
  private currentTrack: MusicTrack = 'none';
  private stepIndex = 0;
  private stepTimer: number | null = null;
  private tempoBoost = 1;

  unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) return;
      this.ctx = new AudioCtor();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.28;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.28, this.ctx.currentTime, 0.02);
    }
    return this.muted;
  }

  setTrack(track: MusicTrack, tempoBoost = 1): void {
    if (this.currentTrack === track && Math.abs(this.tempoBoost - tempoBoost) < 0.05) return;
    this.stopMusic();
    this.currentTrack = track;
    this.tempoBoost = tempoBoost;
    if (track === 'none') return;

    const spec = TRACKS[track];
    const stepMs = (60 / (spec.bpm * tempoBoost) / 2) * 1000;
    this.stepIndex = 0;

    if (typeof window !== 'undefined') {
      this.stepTimer = window.setInterval(() => this.playMusicStep(), stepMs);
    }
  }

  stopMusic(): void {
    if (this.stepTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.stepTimer);
    }
    this.stepTimer = null;
    this.currentTrack = 'none';
  }

  private playMusicStep(): void {
    if (this.muted || !this.ctx || !this.masterGain || this.currentTrack === 'none') return;
    if (this.ctx.state !== 'running') return;
    const spec = TRACKS[this.currentTrack];
    const idx = this.stepIndex;
    if (!spec.loop && idx >= spec.lead.length) {
      this.stopMusic();
      return;
    }
    const leadMidi = spec.lead[idx % spec.lead.length];
    const bassMidi = spec.bass[idx % spec.bass.length];
    const now = this.ctx.currentTime;

    if (leadMidi > 0) {
      this.tone('square', midiToHz(leadMidi), 0.11, 0.09, now);
    }
    if (bassMidi > 0) {
      this.tone('triangle', midiToHz(bassMidi), 0.14, 0.12, now);
    }
    if (this.currentTrack === 'boss' || this.currentTrack === 'arena') {
      if (idx % 4 === 2) {
        this.noiseBurst(0.035, 0.045, 3200, now);
      }
    }
    this.stepIndex += 1;
  }

  private tone(
    type: OscillatorType,
    freq: number,
    duration: number,
    volume: number,
    startTime?: number,
    endFreq?: number
  ): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const t0 = startTime ?? this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + duration);
    }
    gain.gain.setValueAtTime(volume, t0);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + duration);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(t0);
    osc.stop(t0 + duration + 0.01);
  }

  private noiseBurst(
    duration: number,
    volume: number,
    cutoffHz: number,
    startTime?: number
  ): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const t0 = startTime ?? this.ctx.currentTime;
    const bufferSize = Math.max(1, Math.floor(this.ctx.sampleRate * duration));
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoffHz, t0);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(volume, t0);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(t0);
  }

  playShoot(weapon: WeaponId): void {
    this.unlock();
    switch (weapon) {
      case 'sunbolt':
        this.tone('square', 680, 0.08, 0.14, undefined, 260);
        break;
      case 'scatter':
        this.noiseBurst(0.12, 0.24, 1800);
        this.tone('sawtooth', 260, 0.11, 0.16, undefined, 75);
        break;
      case 'lance':
        this.tone('sawtooth', 1240, 0.16, 0.16, undefined, 320);
        this.tone('square', 880, 0.14, 0.1, undefined, 440);
        break;
      case 'repeater':
        this.tone('square', 820, 0.05, 0.11, undefined, 420);
        break;
      case 'mortar':
        this.tone('triangle', 220, 0.18, 0.2, undefined, 68);
        this.noiseBurst(0.14, 0.16, 900);
        break;
    }
  }

  playDryClick(): void {
    this.unlock();
    this.tone('square', 170, 0.04, 0.08, undefined, 110);
  }

  playJump(): void {
    this.unlock();
    this.tone('square', 240, 0.12, 0.12, undefined, 560);
  }

  playStomp(): void {
    this.unlock();
    this.tone('triangle', 320, 0.12, 0.22, undefined, 90);
    this.tone('square', 620, 0.09, 0.14, undefined, 920);
  }

  playBash(): void {
    this.unlock();
    this.noiseBurst(0.09, 0.18, 2200);
    this.tone('sawtooth', 420, 0.1, 0.14, undefined, 150);
  }

  /** Ascending pentatonic chime pitch-shifted by current shard combo! */
  playShardPickup(combo: number): void {
    this.unlock();
    const scale = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26, 28];
    const idx = Math.min(Math.max(0, combo - 1), scale.length - 1);
    const freq = midiToHz(72 + scale[idx]);
    this.tone('triangle', freq, 0.1, 0.18, undefined, freq * 1.18);
  }

  playPowerUp(): void {
    this.unlock();
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [60, 64, 67, 72].forEach((m, i) => {
      this.tone('square', midiToHz(m), 0.09, 0.13, t + i * 0.055);
    });
  }

  playExplosion(big = false): void {
    this.unlock();
    this.noiseBurst(big ? 0.34 : 0.16, big ? 0.32 : 0.2, big ? 750 : 1200);
    this.tone('sawtooth', big ? 130 : 190, big ? 0.3 : 0.14, 0.18, undefined, 36);
  }

  playHit(): void {
    this.unlock();
    this.tone('square', 340, 0.05, 0.1, undefined, 180);
  }

  playHurt(): void {
    this.unlock();
    this.noiseBurst(0.18, 0.24, 900);
    this.tone('sawtooth', 260, 0.22, 0.2, undefined, 70);
  }

  playBossPhase(): void {
    this.unlock();
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [57, 60, 64, 69, 76].forEach((m, i) => {
      this.tone('sawtooth', midiToHz(m), 0.12, 0.16, t + i * 0.06);
    });
  }

  playSecret(): void {
    this.unlock();
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [72, 76, 79, 84, 88, 91].forEach((m, i) => {
      this.tone('square', midiToHz(m), 0.11, 0.14, t + i * 0.055);
    });
  }
}
