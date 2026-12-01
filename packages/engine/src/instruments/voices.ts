/**
 * Polyphony management shared by every instrument: voice allocation with
 * oldest/quietest stealing, sustain and sostenuto pedals, and mono/legato
 * note priority. Instruments supply the voices; this class decides which
 * voice plays which note.
 */
export interface VoiceLike {
  /** True from start() until the voice has fully faded out. */
  active: boolean;
  /** MIDI note currently assigned, or -1. */
  note: number;
  /** True once release() was called and the voice is fading. */
  releasing: boolean;
  /** Allocation order stamp; larger = newer. */
  age: number;
  /** Starts or retriggers the voice. `legato` = glide from the previous note without retriggering envelopes. */
  start(note: number, velocity: number, legato: boolean): void;
  release(): void;
  /** Current loudness estimate (0..1) used to pick the least audible voice to steal. */
  level(): number;
}

export const VOICE_MODE = { poly: 0, mono: 1, legato: 2 } as const;

export class VoiceAllocator<V extends VoiceLike> {
  private stamp = 1;
  private sustain = false;
  private sostenuto = false;
  /** Notes whose key is physically down. */
  private readonly held = new Uint8Array(128);
  /** Notes released while the sustain pedal was down. */
  private readonly sustained = new Uint8Array(128);
  /** Notes captured by the sostenuto pedal. */
  private readonly sostenutoHeld = new Uint8Array(128);
  /** Mono mode: stack of held notes, most recent last. */
  private readonly stack = new Int16Array(32);
  private readonly stackVel = new Float32Array(32);
  private stackSize = 0;
  mode: number = VOICE_MODE.poly;
  polyphony: number;

  constructor(readonly voices: V[], polyphony = voices.length) {
    this.polyphony = polyphony;
  }

  noteOn(note: number, velocity: number): void {
    if (note < 0 || note > 127) return;
    this.held[note] = 1;
    this.sustained[note] = 0;
    if (this.mode !== VOICE_MODE.poly) {
      this.pushStack(note, velocity);
      const voice = this.voices[0]!;
      const legato = this.mode === VOICE_MODE.legato && voice.active && !voice.releasing;
      voice.age = this.stamp++;
      voice.start(note, velocity, legato);
      return;
    }
    const voice = this.pick(note);
    voice.age = this.stamp++;
    voice.start(note, velocity, false);
  }

  noteOff(note: number): void {
    if (note < 0 || note > 127) return;
    this.held[note] = 0;
    if (this.mode !== VOICE_MODE.poly) {
      const wasTop = this.stackSize > 0 && this.stack[this.stackSize - 1] === note;
      this.removeFromStack(note);
      const voice = this.voices[0]!;
      if (this.stackSize > 0) {
        if (wasTop && voice.active) {
          // Fall back to the previous held note without retriggering.
          const i = this.stackSize - 1;
          voice.start(this.stack[i]!, this.stackVel[i]!, true);
        }
        return;
      }
      if (this.sustain) this.sustained[note] = 1;
      else if (voice.note === note || wasTop) voice.release();
      return;
    }
    if (this.sustain) {
      this.sustained[note] = 1;
      return;
    }
    if (this.sostenutoHeld[note]) return;
    this.releaseNote(note);
  }

  setSustain(on: boolean): void {
    if (this.sustain === on) return;
    this.sustain = on;
    if (on) return;
    for (let n = 0; n < 128; n++) {
      if (this.sustained[n] && !this.held[n]) {
        this.sustained[n] = 0;
        if (!this.sostenutoHeld[n]) this.releaseNote(n);
      }
    }
  }

  setSostenuto(on: boolean): void {
    if (this.sostenuto === on) return;
    this.sostenuto = on;
    for (let n = 0; n < 128; n++) {
      if (on) this.sostenutoHeld[n] = this.held[n]!;
      else if (this.sostenutoHeld[n]) {
        this.sostenutoHeld[n] = 0;
        if (!this.held[n] && !(this.sustain && this.sustained[n])) this.releaseNote(n);
      }
    }
  }

  allNotesOff(): void {
    this.held.fill(0);
    this.sustained.fill(0);
    this.sostenutoHeld.fill(0);
    this.stackSize = 0;
    this.sustain = false;
    this.sostenuto = false;
    for (const v of this.voices) if (v.active && !v.releasing) v.release();
  }

  activeCount(): number {
    let n = 0;
    for (const v of this.voices) if (v.active) n++;
    return n;
  }

  private releaseNote(note: number): void {
    for (const v of this.voices) if (v.active && !v.releasing && v.note === note) v.release();
  }

  private pick(note: number): V {
    const voices = this.voices;
    const limit = Math.min(this.polyphony, voices.length);
    // 1. A voice already playing this note (retrigger in place, as a piano does).
    for (let i = 0; i < limit; i++) {
      const v = voices[i]!;
      if (v.active && v.note === note) return v;
    }
    // 2. A free voice.
    for (let i = 0; i < limit; i++) if (!voices[i]!.active) return voices[i]!;
    // 3. The quietest releasing voice; otherwise the oldest held voice.
    let best = voices[0]!;
    let bestScore = Infinity;
    for (let i = 0; i < limit; i++) {
      const v = voices[i]!;
      const score = v.releasing ? v.level() : 2 + v.age / this.stamp;
      if (score < bestScore) {
        bestScore = score;
        best = v;
      }
    }
    return best;
  }

  private pushStack(note: number, velocity: number): void {
    this.removeFromStack(note);
    if (this.stackSize === this.stack.length) {
      this.stack.copyWithin(0, 1);
      this.stackVel.copyWithin(0, 1);
      this.stackSize--;
    }
    this.stack[this.stackSize] = note;
    this.stackVel[this.stackSize] = velocity;
    this.stackSize++;
  }

  private removeFromStack(note: number): void {
    for (let i = 0; i < this.stackSize; i++) {
      if (this.stack[i] === note) {
        this.stack.copyWithin(i, i + 1, this.stackSize);
        this.stackVel.copyWithin(i, i + 1, this.stackSize);
        this.stackSize--;
        return;
      }
    }
  }
}
