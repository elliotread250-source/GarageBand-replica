import { Biquad } from '../../dsp/biquad';
import type { ParamSpec, ProcessContext } from '../../types';
import { Random } from '../../util/math';
import { Sampler, type SamplerVoice } from '../sampler/sampler';

/**
 * E8: tape keys. Each key plays a strip of tape about eight seconds long: the sound starts, runs, and
 * stops dead when the tape runs out, however long the key is held. The recordings are this app's own
 * sampled ensembles played through a tape transport: wow and flutter (shared by every key, as one motor
 * drives them all), hiss that grows with the number of strips running, and a band-limited tone. Two
 * sounds can be blended (A/B).
 */
export const TAPE_SOUNDS = ['Flutes', '3 Violins', '16 Strings', '8-Voice Choir', 'Male Choir', 'Female Choir', 'Brass', 'Cello', 'Vibes', 'Church Organ'] as const;
/** General MIDI program and pitch offset (semitones) behind each tape sound. */
const SOURCES: readonly [number, number][] = [[73, 0], [40, 0], [48, 0], [52, 0], [53, -12], [54, 0], [61, 0], [42, 0], [11, 0], [19, 0]];

export const TAPE_KEYS_PARAMS: ParamSpec[] = [
  { id: 'soundA', name: 'Sound A', min: 0, max: TAPE_SOUNDS.length - 1, default: 2, curve: 'enum', options: TAPE_SOUNDS, automatable: false },
  { id: 'soundB', name: 'Sound B', min: 0, max: TAPE_SOUNDS.length - 1, default: 0, curve: 'enum', options: TAPE_SOUNDS, automatable: false },
  { id: 'blend', name: 'A/B Blend', min: 0, max: 1, default: 0 },
  { id: 'length', name: 'Tape Length', min: 2, max: 12, default: 8, unit: 's' },
  { id: 'wow', name: 'Wow', min: 0, max: 1, default: 0.35 },
  { id: 'flutter', name: 'Flutter', min: 0, max: 1, default: 0.3 },
  { id: 'hiss', name: 'Hiss', min: 0, max: 1, default: 0.25 },
  { id: 'toneTape', name: 'Tone', min: 0, max: 1, default: 0.5 },
];

export class TapeKeys extends Sampler {
  override readonly typeId: string = 'tapekeys';
  private readonly random = new Random(0x7a9e);
  private layer = 0;
  private wowPhase = 0;
  private flutterPhase = 0;
  private drift = 0;
  private hissLp = 0;
  private readonly lp = new Biquad();
  private readonly hp = new Biquad();
  private ids: Map<string, number> | null = null;
  private tone = -1;

  constructor(sampleRate = 44100) {
    super(sampleRate, TAPE_KEYS_PARAMS);
  }

  private val(id: string): number {
    this.ids ??= new Map(this.params.map((p, i) => [p.id, i]));
    return this.values[this.ids.get(id) ?? 0]!;
  }

  protected override presetFor(): [number, number] {
    const sound = Math.round(this.val(this.layer === 0 ? 'soundA' : 'soundB'));
    return [0, SOURCES[sound]?.[0] ?? 48];
  }

  override noteOn(note: number, velocity: number): void {
    const blend = this.val('blend');
    if (blend < 0.999) {
      this.layer = 0;
      super.noteOn(note, velocity);
    }
    if (blend > 0.001) {
      this.layer = 1;
      super.noteOn(note, velocity);
    }
    this.layer = 0;
  }

  protected override adjustVoice(v: SamplerVoice): void {
    const blend = this.val('blend');
    const sound = Math.round(this.val(this.layer === 0 ? 'soundA' : 'soundB'));
    v.basePitchCents += (SOURCES[sound]?.[1] ?? 0) * 100;
    // Equal-power A/B blend.
    v.gain *= this.layer === 0 ? Math.cos((blend * Math.PI) / 2) : Math.sin((blend * Math.PI) / 2);
    v.tag = this.layer;
    // Tape plays to its end even while the key is held: no looping sustain.
    v.vol.sustain = 1;
  }

  protected override modulate(v: SamplerVoice): void {
    const length = this.val('length');
    // Pressing a key pulls the tape past the head: it gets to speed in a few tens of milliseconds.
    const startup = v.time < 0.03 ? -40 * (1 - v.time / 0.03) : 0;
    v.extraCents = this.drift + startup;
    // The end of the strip: the sound stops with a short tape run-out.
    if (v.time >= length) v.extraGain = Math.max(0, 1 - (v.time - length) / 0.04);
    if (v.time >= length + 0.05) v.active = false;
  }

  override process(outL: Float32Array, outR: Float32Array, offset: number, frames: number, ctx: ProcessContext): void {
    const sr = this.sampleRate;
    // One capstan motor for every key: slow wow plus faster flutter, as a pitch offset in cents.
    this.wowPhase = (this.wowPhase + (0.55 * frames) / sr) % 1;
    this.flutterPhase = (this.flutterPhase + (7.3 * frames) / sr) % 1;
    this.drift = Math.sin(2 * Math.PI * this.wowPhase) * this.val('wow') * 14 + Math.sin(2 * Math.PI * this.flutterPhase) * this.val('flutter') * 4;
    super.process(outL, outR, offset, frames, ctx);
    const tone = this.val('toneTape');
    if (tone !== this.tone) {
      this.tone = tone;
      this.lp.set('lowpass', 3500 + tone * 9000, 0.6, 0, sr);
      this.hp.set('highpass', 90 - tone * 50, 0.6, 0, sr);
    }
    let running = 0;
    for (const v of this.voices) if (v.active && v.vol.level > 0.01) running++;
    const hiss = this.val('hiss') * 0.004 * Math.sqrt(running);
    for (let i = 0; i < frames; i++) {
      let l = outL[offset + i]!;
      let r = outR[offset + i]!;
      if (hiss > 0) {
        const n = this.random.next() * 2 - 1;
        this.hissLp += (n - this.hissLp) * 0.6;
        l += (n - this.hissLp * 0.5) * hiss;
        r += (n - this.hissLp * 0.5) * hiss;
      }
      outL[offset + i] = this.hp.tickL(this.lp.tickL(l));
      outR[offset + i] = this.hp.tickR(this.lp.tickR(r));
    }
  }

  override reset(): void {
    super.reset();
    this.lp.reset();
    this.hp.reset();
    this.wowPhase = 0;
    this.flutterPhase = 0;
  }
}
