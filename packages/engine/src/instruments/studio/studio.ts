import type { ParamSpec, ProcessContext } from '../../types';
import { Sampler, type SamplerVoice } from '../sampler/sampler';

/**
 * E12: Studio Strings and Studio Horns. Sampled sections and soloists with articulations, switched by
 * key switches C0-B0 (MIDI 24-35, which do not sound), by the Articulation control, or per note
 * (controller 119 just before the note). Dynamics follow the mod wheel (level and brightness crossfade);
 * vibrato, attack, release and section size; chords are auto-voiced so a section's players share the notes.
 */
export const STRING_INSTRUMENTS = ['String Section', 'Violins', 'Violas', 'Cellos', 'Basses', 'Solo Violin', 'Solo Viola', 'Solo Cello', 'Disco Strings'] as const;
export const HORN_INSTRUMENTS = ['Horn Section', 'Trumpet', 'Trumpet Section', 'Trombone', 'Alto Sax', 'Tenor Sax', 'Baritone Sax', 'Funk Horn Stabs', 'Pop Horn Section', 'Mariachi Brass'] as const;
export const STRING_ARTICULATIONS = ['Sustain', 'Legato', 'Staccato', 'Spiccato', 'Pizzicato', 'Tremolo', 'Trill (Half)', 'Trill (Whole)', 'Fall', 'Crescendo'] as const;
export const HORN_ARTICULATIONS = ['Sustain', 'Staccato', 'Fall (Short)', 'Fall (Long)', 'Doit', 'Rip', 'Growl', 'Shake', 'Swell'] as const;

/** [program, octave shift, section players]. */
const STRING_SOURCES: readonly [number, number, number][] = [[48, 0, 3], [40, 0, 3], [41, 0, 3], [42, 0, 3], [43, 0, 2], [40, 0, 1], [41, 0, 1], [42, 0, 1], [48, 1, 3]];
const HORN_SOURCES: readonly [number, number, number][] = [[61, 0, 3], [56, 0, 1], [56, 0, 3], [57, 0, 1], [65, 0, 1], [66, 0, 1], [67, 0, 1], [61, 0, 3], [61, 0, 3], [56, 0, 3]];
/** A second layer some sections add (saxes in the pop section, an octave in the disco strings). */
const SECOND_LAYER: Record<string, [number, number]> = { 'Pop Horn Section': [65, 0], 'Disco Strings': [48, 12], 'Horn Section': [66, 0] };

/** Articulation controller for per-note articulations (sent just before the note). */
export const ARTICULATION_CC = 119;

function studioParams(horns: boolean): ParamSpec[] {
  const instruments = horns ? HORN_INSTRUMENTS : STRING_INSTRUMENTS;
  const arts = horns ? HORN_ARTICULATIONS : STRING_ARTICULATIONS;
  return [
    { id: 'instrument', name: 'Instrument', min: 0, max: instruments.length - 1, default: 0, curve: 'enum', options: instruments, automatable: false },
    { id: 'articulation', name: 'Articulation', min: 0, max: arts.length - 1, default: 0, curve: 'enum', options: arts },
    { id: 'dynamics', name: 'Dynamics', min: 0, max: 1, default: 0.75 },
    { id: 'wheelDynamics', name: 'Mod Wheel Controls Dynamics', min: 0, max: 1, default: 1, curve: 'bool' },
    { id: 'studioVibrato', name: 'Vibrato', min: 0, max: 1, default: 0.3 },
    { id: 'sectionSize', name: 'Section Size', min: 0, max: 1, default: 0.6 },
    { id: 'autoVoicing', name: 'Auto Voicing', min: 0, max: 1, default: 1, curve: 'bool' },
  ];
}

abstract class Studio extends Sampler {
  private ids: Map<string, number> | null = null;
  private keyswitch = -1;
  private lastParam = -1;
  private nextArticulation = -1;
  private layer = 0;
  private player = 0;
  private held = 0;
  protected abstract readonly horns: boolean;
  private vibPhase = 0;

  protected val(id: string): number {
    this.ids ??= new Map(this.params.map((p, i) => [p.id, i]));
    return this.values[this.ids.get(id) ?? 0]!;
  }

  private names(): readonly string[] {
    return this.horns ? HORN_INSTRUMENTS : STRING_INSTRUMENTS;
  }

  /** The articulation in force: a key switch, unless the control moved since. */
  articulation(): number {
    const param = Math.round(this.val('articulation'));
    if (param !== this.lastParam) {
      this.lastParam = param;
      this.keyswitch = -1;
    }
    return this.keyswitch >= 0 ? this.keyswitch : param;
  }

  private source(): [number, number, number] {
    const i = Math.round(this.val('instrument'));
    return (this.horns ? HORN_SOURCES : STRING_SOURCES)[i] ?? [48, 0, 3];
  }

  protected override presetFor(): [number, number] {
    if (this.layer === 1) return [0, SECOND_LAYER[this.names()[Math.round(this.val('instrument'))]!]?.[0] ?? 48];
    const [program] = this.source();
    // Pizzicato and tremolo strings have their own General MIDI programs.
    const art = this.currentArt;
    if (!this.horns && art === 4) return [0, 45];
    if (!this.horns && art === 5) return [0, 44];
    return [0, program];
  }

  private currentArt = 0;

  override controlChange(controller: number, value: number): void {
    if (controller === ARTICULATION_CC) {
      this.nextArticulation = value;
      return;
    }
    super.controlChange(controller, value);
  }

  override noteOn(note: number, velocity: number): void {
    // Key switches C0-B0 change the articulation and make no sound.
    if (note >= 24 && note <= 35) {
      const arts = this.horns ? HORN_ARTICULATIONS : STRING_ARTICULATIONS;
      if (note - 24 < arts.length) {
        // Remember the control's position too, so only a later move of the control overrides the switch.
        this.lastParam = Math.round(this.val('articulation'));
        this.keyswitch = note - 24;
      }
      return;
    }
    this.currentArt = this.nextArticulation >= 0 ? this.nextArticulation : this.articulation();
    this.nextArticulation = -1;
    this.held++;
    const [, , players] = this.source();
    const size = this.val('sectionSize');
    // A section is several players: extra layers, slightly detuned and late.
    const count = players > 1 ? 1 + Math.round(size * (players - 1)) : 1;
    for (let p = 0; p < count; p++) {
      this.layer = 0;
      this.player = p;
      super.noteOn(note, velocity);
    }
    const second = SECOND_LAYER[this.names()[Math.round(this.val('instrument'))]!];
    if (second) {
      this.layer = 1;
      this.player = 0;
      super.noteOn(note + second[1], velocity);
    }
    this.layer = 0;
    this.player = 0;
  }

  override noteOff(note: number): void {
    if (note >= 24 && note <= 35) return;
    this.held = Math.max(0, this.held - 1);
    super.noteOff(note);
  }

  protected override adjustVoice(v: SamplerVoice): void {
    const art = this.currentArt;
    const [, octave] = this.source();
    v.basePitchCents += octave * 1200;
    // Section players: a few cents apart.
    if (this.player > 0) v.basePitchCents += (this.player % 2 ? 1 : -1) * (4 + 3 * this.player);
    v.tag = art + this.player * 100 + this.layer * 1000;
    const players = Math.max(1, this.player + 1);
    v.gain *= 1 / Math.sqrt(players);
    if (this.layer === 1) v.gain *= 0.6;
    // Auto-voicing: in a chord each note is a share of the section, so chords are not louder than unisons.
    if (this.val('autoVoicing') >= 0.5 && this.held > 1) v.gain *= 1 / Math.sqrt(this.held);
    const strings = !this.horns;
    const short = strings ? art === 2 || art === 3 : art === 1;
    if (short) {
      // Short notes speak at once: brass and string samples swell in, which a short decay would cut off.
      v.vol.attack = Math.min(v.vol.attack, 0.008);
      v.gain *= this.horns ? 3 : 2;
      v.vol.sustain = 0;
      v.vol.decay = strings && art === 3 ? 0.12 : 0.22;
      v.vol.release = 0.08;
    }
    if ((strings && art === 9) || (!strings && art === 8)) {
      // Crescendo / swell: a slow rise.
      v.vol.attack = Math.max(v.vol.attack, 1.2);
    }
    if (strings && art === 1) v.vol.attack = Math.max(v.vol.attack, 0.08);
  }

  protected override modulate(v: SamplerVoice): void {
    const art = v.tag % 100;
    const t = v.time;
    const rt = v.releaseTime;
    let cents = 0;
    let gain = 1;
    if (this.horns) {
      if (art === 5 && t < 0.12) cents -= 500 * (1 - t / 0.12); // rip up into the note
      if (rt >= 0 && (art === 2 || art === 3)) cents -= (art === 2 ? 700 : 1400) * Math.min(1, rt / (art === 2 ? 0.25 : 0.6)); // fall
      if (rt >= 0 && art === 4) cents += 500 * Math.min(1, rt / 0.3); // doit
      if (art === 6) gain *= 1 + 0.3 * Math.sin(2 * Math.PI * 28 * t); // growl
      if (art === 7) cents += 150 * (Math.sin(2 * Math.PI * 6.5 * t) > 0 ? 1 : 0); // shake (lip trill)
    } else {
      if (art === 6 || art === 7) cents += (art === 6 ? 100 : 200) * (Math.sin(2 * Math.PI * 7 * t) > 0 ? 1 : 0); // trill
      if (rt >= 0 && art === 8) cents -= 1200 * Math.min(1, rt / 0.5); // fall
    }
    // Vibrato: grows in after the attack.
    const vib = this.val('studioVibrato') * Math.min(1, t / 0.4);
    cents += vib * 18 * Math.sin(this.vibPhase + (v.tag % 7));
    // Dynamics: the mod wheel (or the control) crossfades soft and loud: level and brightness together.
    const dyn = this.val('wheelDynamics') >= 0.5 ? Math.max(0.05, this.modWheel) : this.val('dynamics');
    gain *= 0.25 + 0.75 * dyn;
    v.extraFilterCents = (dyn - 1) * 2400;
    v.extraCents = cents;
    v.extraGain = gain;
  }

  override process(outL: Float32Array, outR: Float32Array, offset: number, frames: number, ctx: ProcessContext): void {
    this.vibPhase = (this.vibPhase + (2 * Math.PI * 5.4 * frames) / this.sampleRate) % (2 * Math.PI);
    super.process(outL, outR, offset, frames, ctx);
  }

  override reset(): void {
    super.reset();
    this.keyswitch = -1;
    this.held = 0;
    this.nextArticulation = -1;
  }
}

export class StudioStrings extends Studio {
  override readonly typeId: string = 'studio-strings';
  protected readonly horns = false;
  constructor(sampleRate = 44100) {
    // The mod wheel plays dynamics here, not the sampler's vibrato.
    super(sampleRate, studioParams(false), { vibrato: 0 });
  }
}

export class StudioHorns extends Studio {
  override readonly typeId: string = 'studio-horns';
  protected readonly horns = true;
  constructor(sampleRate = 44100) {
    super(sampleRate, studioParams(true), { vibrato: 0 });
  }
}
