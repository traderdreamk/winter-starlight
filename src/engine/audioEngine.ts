/**
 * Pure Web Audio API Christmas Music Box + Soft Winter Pad Synthesizer.
 * Zero external MP3 files, zero network latency, gentle celesta-like timbre.
 */

interface NoteStep {
  midi: number | null; // null = rest
  chord?: number[]; // soft accompaniment notes
  beats: number;
}

// Gentle, original-feeling festive winter lullaby in F Major (6/8 sway, warm & unhurried)
const MELODY_SEQUENCE: NoteStep[] = [
  // Phrase A
  { midi: 72, chord: [53, 60, 65], beats: 1.5 }, // C5
  { midi: 74, beats: 0.5 }, // D5
  { midi: 72, beats: 1.0 }, // C5
  { midi: 69, chord: [57, 60, 65], beats: 2.0 }, // A4
  { midi: null, beats: 1.0 },

  { midi: 72, chord: [53, 60, 65], beats: 1.5 }, // C5
  { midi: 74, beats: 0.5 }, // D5
  { midi: 72, beats: 1.0 }, // C5
  { midi: 69, chord: [57, 60, 65], beats: 2.0 }, // A4
  { midi: null, beats: 1.0 },

  // Phrase B
  { midi: 79, chord: [55, 62, 67], beats: 2.0 }, // G5
  { midi: 79, beats: 1.0 }, // G5
  { midi: 76, chord: [48, 55, 64], beats: 2.0 }, // E5
  { midi: null, beats: 1.0 },

  { midi: 77, chord: [53, 60, 65], beats: 2.0 }, // F5
  { midi: 77, beats: 1.0 }, // F5
  { midi: 72, chord: [53, 57, 60], beats: 2.0 }, // C5
  { midi: null, beats: 1.0 },

  // Phrase C
  { midi: 74, chord: [58, 62, 65], beats: 2.0 }, // D5
  { midi: 74, beats: 1.0 }, // D5
  { midi: 77, chord: [58, 62, 65], beats: 1.5 }, // F5
  { midi: 76, beats: 0.5 }, // E5
  { midi: 74, beats: 1.0 }, // D5

  { midi: 72, chord: [53, 60, 65], beats: 1.5 }, // C5
  { midi: 74, beats: 0.5 }, // D5
  { midi: 72, beats: 1.0 }, // C5
  { midi: 69, chord: [57, 60, 65], beats: 2.0 }, // A4
  { midi: null, beats: 1.0 },

  // Phrase D (warm resolution)
  { midi: 79, chord: [55, 60, 64], beats: 2.0 }, // G5
  { midi: 77, beats: 1.0 }, // F5
  { midi: 76, chord: [48, 55, 62], beats: 1.5 }, // E5
  { midi: 74, beats: 0.5 }, // D5
  { midi: 72, beats: 1.0 }, // C5

  { midi: 77, chord: [53, 60, 65], beats: 3.0 }, // F5
  { midi: null, beats: 2.0 },
];

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export class ChristmasAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private timerId: number | null = null;
  private stepIndex = 0;
  private isPlaying = false;
  private readonly beatSeconds = 0.54;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.0001;
      this.masterGain.connect(this.ctx.destination);
    }
    return this.ctx;
  }

  public async start(): Promise<boolean> {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return false;

    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        return false;
      }
    }

    if (this.isPlaying) return true;
    this.isPlaying = true;

    const now = ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setValueAtTime(
      Math.max(this.masterGain.gain.value, 0.0001),
      now
    );
    this.masterGain.gain.exponentialRampToValueAtTime(0.32, now + 1.2);

    this.scheduleNext();
    return true;
  }

  public stop(): void {
    if (!this.isPlaying) return;
    this.isPlaying = false;

    if (this.timerId !== null) {
      window.clearTimeout(this.timerId);
      this.timerId = null;
    }

    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(
        Math.max(this.masterGain.gain.value, 0.0001),
        now
      );
      this.masterGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.45);
    }
  }

  public async toggle(): Promise<boolean> {
    if (this.isPlaying) {
      this.stop();
      return false;
    }
    return this.start();
  }

  /** Play a delicate crystal chime on card tap or wish launch */
  public playChime(pitchMidi = 81): void {
    if (!this.isPlaying || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    this.triggerMusicBoxNote(pitchMidi, now, 0.14, 1.8);
    this.triggerMusicBoxNote(pitchMidi + 7, now + 0.09, 0.09, 1.5);
  }

  public get active(): boolean {
    return this.isPlaying;
  }

  public dispose(): void {
    this.stop();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
      this.masterGain = null;
    }
  }

  private scheduleNext(): void {
    if (!this.isPlaying || !this.ctx || !this.masterGain) return;

    const step = MELODY_SEQUENCE[this.stepIndex % MELODY_SEQUENCE.length];
    this.stepIndex = (this.stepIndex + 1) % MELODY_SEQUENCE.length;

    const now = this.ctx.currentTime + 0.04;
    if (step.midi !== null) {
      this.triggerMusicBoxNote(step.midi, now, 0.2, 2.3);
    }
    if (step.chord) {
      step.chord.forEach((note, idx) => {
        this.triggerSoftPadNote(note, now + idx * 0.045, 0.065, 2.8);
      });
    }

    const delayMs = Math.round(step.beats * this.beatSeconds * 1000);
    this.timerId = window.setTimeout(() => {
      this.scheduleNext();
    }, delayMs);
  }

  private triggerMusicBoxNote(
    midi: number,
    startTime: number,
    peakGain: number,
    duration: number
  ): void {
    if (!this.ctx || !this.masterGain) return;

    const freq = midiToFreq(midi);

    // Fundamental sine + gentle 2nd & 3rd bell-like overtone
    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const gain1 = this.ctx.createGain();
    const gain2 = this.ctx.createGain();

    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(freq, startTime);

    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(freq * 2, startTime);

    gain1.gain.setValueAtTime(0.0001, startTime);
    gain1.gain.linearRampToValueAtTime(peakGain, startTime + 0.015);
    gain1.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    gain2.gain.setValueAtTime(0.0001, startTime);
    gain2.gain.linearRampToValueAtTime(peakGain * 0.16, startTime + 0.01);
    gain2.gain.exponentialRampToValueAtTime(0.0001, startTime + duration * 0.45);

    osc1.connect(gain1);
    osc2.connect(gain2);
    gain1.connect(this.masterGain);
    gain2.connect(this.masterGain);

    osc1.start(startTime);
    osc2.start(startTime);
    osc1.stop(startTime + duration + 0.05);
    osc2.stop(startTime + duration * 0.5 + 0.05);
  }

  private triggerSoftPadNote(
    midi: number,
    startTime: number,
    peakGain: number,
    duration: number
  ): void {
    if (!this.ctx || !this.masterGain) return;

    const freq = midiToFreq(midi);
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, startTime);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(920, startTime);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.25);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);

    osc.start(startTime);
    osc.stop(startTime + duration + 0.06);
  }
}
