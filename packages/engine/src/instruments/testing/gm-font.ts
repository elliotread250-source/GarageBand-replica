import { registerSoundFont } from '../../soundfont/bank';
import { buildSf2, sineSample } from '../../soundfont/build-sf2';
import { GEN, parseSf2 } from '../../soundfont/sf2';

/** The test frequency (at A4) that identifies each General MIDI program in the tiny test library. */
export const programHz = (program: number) => 200 + program * 10;

/** Registers a tiny "General MIDI" library: every program a looped sine whose pitch identifies it. */
export function registerTestGm(programs: number[]): void {
  const samples = programs.map((p) => sineSample(`p${p}`, programHz(p), 69, 1));
  const presets = programs.map((p, i) => ({ name: `Program ${p}`, bank: 0, program: p, zones: [{ sample: i, gens: [[GEN.sampleModes, 1], [GEN.releaseVolEnv, -2400]] as [number, number][] }] }));
  const parsed = parseSf2(buildSf2(samples, presets));
  registerSoundFont('gm', parsed.meta, parsed.data);
}
