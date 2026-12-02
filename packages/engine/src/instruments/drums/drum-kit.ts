import { Biquad } from '../../dsp/biquad';
import { Compressor } from '../../effects/dynamics';
import { Reverb } from '../../effects/reverb';
import type { ParamSpec, ProcessContext } from '../../types';
import { setState } from '../../types';
import { dbToGain } from '../../util/math';
import { InsertFx } from '../poly';
import { Sampler, type SamplerVoice } from '../sampler/sampler';
import { DrumMachine } from './drum-machine';

/**
 * E9: acoustic drum kit. Multi-velocity drum samples from the bundled General MIDI library (Standard, Room,
 * Power, Jazz, Brush, Electronic and Orchestra kits), arranged as pieces with their own level, tuning, decay,
 * pan and kit select (swap one piece for another kit's), kick in/out mic blend, snare tone, hi-hat openness
 * by CC 4, overheads, room and compression. Without the sample library it plays the hybrid drum synth.
 */
export const KITS = ['Standard', 'Room', 'Power', 'Jazz', 'Brush', 'Electronic', 'Orchestra'] as const;
const KIT_PROGRAMS = [0, 8, 16, 32, 40, 24, 48];
export const PIECES = ['Kick', 'Snare', 'Side Stick', 'Hi-Hat', 'Floor Tom', 'Low Tom', 'High Tom', 'Ride', 'Crash 1', 'Crash 2', 'Claps', 'Percussion'] as const;
const NOTE_PIECE: Record<number, number> = {
  35: 0, 36: 0, 38: 1, 40: 1, 37: 2, 42: 3, 44: 3, 46: 3, 41: 4, 43: 4, 45: 5, 47: 5, 48: 6, 50: 6, 51: 7, 53: 7, 59: 7, 49: 8, 55: 8, 52: 9, 57: 9, 39: 10,
};
/** About how long each piece rings, for the Decay control (seconds). */
const NATURAL = [0.7, 0.9, 0.35, 1.2, 1.6, 1.4, 1.2, 4, 4.5, 4.5, 0.6, 1.2];
export const pieceOf = (note: number): number => NOTE_PIECE[note] ?? 11;

export const DRUM_KIT_PARAMS: ParamSpec[] = [
  { id: 'kit', name: 'Kit', min: 0, max: KITS.length - 1, default: 0, curve: 'enum', options: KITS, automatable: false },
  ...PIECES.flatMap((name, i): ParamSpec[] => [
    { id: `k${i}Level`, name: `${name} Level`, min: -40, max: 12, default: 0, unit: 'dB', curve: 'db' },
    { id: `k${i}Tune`, name: `${name} Tune`, min: -12, max: 12, default: 0, unit: 'st' },
    { id: `k${i}Decay`, name: `${name} Decay`, min: 0.1, max: 1, default: 1 },
    { id: `k${i}Pan`, name: `${name} Pan`, min: -1, max: 1, default: 0 },
    { id: `k${i}Kit`, name: `${name} Kit`, min: 0, max: KITS.length, default: 0, curve: 'enum', options: ['Same as Kit', ...KITS], automatable: false },
  ]),
  { id: 'kickMic', name: 'Kick In/Out', min: 0, max: 1, default: 0.5 },
  { id: 'snareTone', name: 'Snare Top/Bottom', min: 0, max: 1, default: 0.5 },
  { id: 'overheads', name: 'Overheads', min: 0, max: 1, default: 0.5 },
  { id: 'room', name: 'Room', min: 0, max: 1, default: 0.25 },
  { id: 'roomSize', name: 'Room Size', min: 0, max: 1, default: 0.4 },
  { id: 'compression', name: 'Compression', min: 0, max: 1, default: 0.2 },
];

export class DrumKit extends Sampler {
  override readonly typeId: string = 'drumkit';
  private readonly fallback: DrumMachine;
  private readonly room: InsertFx;
  private readonly comp: InsertFx;
  private readonly overheadHp = new Biquad();
  private readonly l = new Float64Array(128);
  private readonly r = new Float64Array(128);
  private readonly sl = new Float64Array(128);
  private readonly sr = new Float64Array(128);
  private hatClosed = 1;
  private tail = 0;
  private dirtyKit = true;
  private ids: Map<string, number> | null = null;

  constructor(sampleRate = 44100) {
    super(sampleRate, DRUM_KIT_PARAMS);
    // Sample-library drums are bank 128.
    this.setParam(this.idx('bank'), 128);
    this.fallback = new DrumMachine(sampleRate);
    setState(this.fallback, { saturation: 0, punch: 0.15, roomLevel: 0, crush: 0, click: 0.3, p9Decay: 1.5, p10Decay: 1.5 });
    this.room = new InsertFx(new Reverb(sampleRate));
    this.comp = new InsertFx(new Compressor(sampleRate));
  }

  private idx(id: string): number {
    this.ids ??= new Map(this.params.map((p, i) => [p.id, i]));
    return this.ids.get(id) ?? -1;
  }
  private val(id: string): number {
    return this.values[this.idx(id)]!;
  }

  protected override paramChanged(): void {
    this.dirtyKit = true;
  }

  private refresh(): void {
    this.dirtyKit = false;
    const sr = this.sampleRate;
    const size = this.val('roomSize');
    this.room.set({ size, decay: 0.3 + size * 1.6, preDelay: 6 + size * 20, damping: 0.45, lowCut: 150, mix: 1 });
    const c = this.val('compression');
    this.comp.set({ threshold: -6 - c * 24, ratio: 2 + c * 4, attack: 8, release: 120, knee: 6, autoGain: 1, model: 2, mix: 0.4 + 0.6 * c });
    this.overheadHp.set('highpass', 3500, 0.7, 0, sr);
  }

  protected override presetFor(note: number): [number, number] {
    const piece = pieceOf(note);
    const own = Math.round(this.val(`k${piece}Kit`));
    const kit = own > 0 ? own - 1 : Math.round(this.val('kit'));
    return [128, KIT_PROGRAMS[kit] ?? 0];
  }

  protected override mapNote(note: number): number {
    // CC 4 (hi-hat pedal) lifted: a closed hi-hat note opens up.
    if (note === 42 && this.hatClosed < 0.7) return 46;
    return note;
  }

  protected override adjustVoice(v: SamplerVoice, note: number): void {
    const piece = pieceOf(note);
    v.gain *= dbToGain(this.val(`k${piece}Level`));
    v.basePitchCents += this.val(`k${piece}Tune`) * 100;
    const decay = this.val(`k${piece}Decay`);
    if (piece === 3 && note === 42 && this.hatClosed < 0.7) {
      // Half-open hats ring for longer the further the pedal is up.
      v.vol.sustain = 0;
      v.vol.decay = 0.15 + (1 - this.hatClosed) * 1.2;
    } else if (decay < 0.999) {
      v.vol.sustain = 0;
      v.vol.decay = Math.min(v.vol.decay || NATURAL[piece]!, NATURAL[piece]! * decay * decay);
      v.vol.release = Math.min(v.vol.release, 0.1 + NATURAL[piece]! * decay * 0.3);
    }
    const panOffset = this.val(`k${piece}Pan`);
    if (panOffset !== 0) {
      const native = Math.atan2(v.panR, v.panL) / (Math.PI / 4) - 1;
      const pan = Math.max(-1, Math.min(1, native + panOffset));
      v.panL = Math.cos(((pan + 1) * Math.PI) / 4) * Math.SQRT2;
      v.panR = Math.sin(((pan + 1) * Math.PI) / 4) * Math.SQRT2;
    }
    // Kick out mic (0) is round and boomy; in (1) is all beater. Snare bottom (1) adds the wires' sizzle.
    if (piece === 0) v.filterCents = Math.min(v.filterCents, 6500 + this.val('kickMic') * 7000);
    if (piece === 1) v.filterCents = Math.min(v.filterCents, 8500 + this.val('snareTone') * 5000);
  }

  override noteOn(note: number, velocity: number): void {
    if (this.dirtyKit) this.refresh();
    this.tail = Math.round(this.sampleRate * 2.5);
    if (this.available()) super.noteOn(note, velocity);
    else this.fallback.noteOn(note, velocity);
  }

  override noteOff(note: number): void {
    // Drums ring out; the fallback ignores note-offs too.
    super.noteOff(note);
  }

  override controlChange(controller: number, value: number): void {
    if (controller === 4) {
      this.hatClosed = value / 127;
      return;
    }
    super.controlChange(controller, value);
    this.fallback.controlChange(controller, value);
  }

  override reset(): void {
    super.reset();
    this.fallback.reset();
    this.room.reset();
    this.comp.reset();
    this.overheadHp.reset();
    this.tail = 0;
    this.hatClosed = 1;
  }

  override isIdle(): boolean {
    return super.isIdle() && this.fallback.isIdle() && this.tail <= 0;
  }

  override process(outL: Float32Array, outR: Float32Array, offset: number, frames: number, ctx: ProcessContext): void {
    if (this.dirtyKit) this.refresh();
    if (this.available()) super.process(outL, outR, offset, frames, ctx);
    else {
      // The fallback writes the same range; its level follows the kit's.
      this.fallback.process(outL, outR, offset, frames, ctx);
      const g = dbToGain(this.val('level'));
      for (let i = 0; i < frames; i++) {
        outL[offset + i] = outL[offset + i]! * g;
        outR[offset + i] = outR[offset + i]! * g;
      }
    }
    if (!super.isIdle() || !this.fallback.isIdle()) this.tail = Math.round(this.sampleRate * 2.5);
    else if (this.tail > 0) this.tail -= frames;
    if (this.tail <= 0) return;
    const l = this.l;
    const r = this.r;
    for (let i = 0; i < frames; i++) {
      l[i] = outL[offset + i]!;
      r[i] = outR[offset + i]!;
    }
    // Overheads: more or less of the cymbals and attack over the whole kit.
    const oh = (this.val('overheads') - 0.5) * 1.4;
    if (oh !== 0) {
      for (let i = 0; i < frames; i++) {
        l[i] = l[i]! + this.overheadHp.tickL(l[i]!) * oh;
        r[i] = r[i]! + this.overheadHp.tickR(r[i]!) * oh;
      }
    }
    if (this.val('compression') > 0.01) this.comp.run(l, r, frames, ctx);
    const room = this.val('room');
    if (room > 0.001) {
      const sl = this.sl;
      const sr = this.sr;
      for (let i = 0; i < frames; i++) {
        sl[i] = l[i]!;
        sr[i] = r[i]!;
      }
      this.room.run(sl, sr, frames, ctx);
      for (let i = 0; i < frames; i++) {
        l[i] = l[i]! + sl[i]! * room;
        r[i] = r[i]! + sr[i]! * room;
      }
    }
    for (let i = 0; i < frames; i++) {
      outL[offset + i] = l[i]!;
      outR[offset + i] = r[i]!;
    }
  }
}
