import { type Effect, ParamStore, type ParamSpec, type ProcessContext } from '../types';
import { SYNC_LABELS, divisionSeconds } from '../util/sync';

const PARAMS: readonly ParamSpec[] = [
  { id: 'time', name: 'Time', min: 1, max: 2000, default: 375, unit: 'ms', curve: 'exp' },
  { id: 'sync', name: 'Tempo Sync', min: 0, max: 1, default: 1, curve: 'bool' },
  { id: 'division', name: 'Note Value', min: 0, max: SYNC_LABELS.length - 1, default: 8, curve: 'enum', options: SYNC_LABELS },
  { id: 'feedback', name: 'Repeat', min: 0, max: 0.95, default: 0.35 },
  { id: 'color', name: 'Colour', min: -1, max: 1, default: -0.3 },
  { id: 'pingPong', name: 'Ping-Pong', min: 0, max: 1, default: 0, curve: 'bool' },
  { id: 'mix', name: 'Mix', min: 0, max: 1, default: 0.3 },
];
const TIME = 0, SYNC = 1, DIVISION = 2, FEEDBACK = 3, COLOR = 4, PING = 5, MIX = 6;
const MAX_SECONDS = 4;

/** Echo: one stereo delay with feedback, tone shaping in the feedback path and optional ping-pong. */
export class Echo extends ParamStore implements Effect {
  readonly typeId = 'echo';
  readonly latency = 0;
  private readonly bufL: Float32Array;
  private readonly bufR: Float32Array;
  private readonly mask: number;
  private write = 0;
  private delay: number;
  private lpL = 0;
  private lpR = 0;
  private hpL = 0;
  private hpR = 0;

  constructor(private readonly sampleRate = 44100) {
    super(PARAMS);
    let size = 1;
    while (size < sampleRate * MAX_SECONDS) size <<= 1;
    this.bufL = new Float32Array(size);
    this.bufR = new Float32Array(size);
    this.mask = size - 1;
    this.delay = this.targetDelay(120);
  }

  reset(): void {
    this.bufL.fill(0);
    this.bufR.fill(0);
    this.lpL = this.lpR = this.hpL = this.hpR = 0;
  }

  tailSeconds(): number {
    const fb = this.values[FEEDBACK]!;
    const seconds = this.delay / this.sampleRate;
    // Time for the repeats to fall 60 dB.
    return fb <= 0.001 ? seconds : Math.min(30, seconds * (1 + Math.log(0.001) / Math.log(fb)));
  }

  private targetDelay(tempo: number): number {
    const v = this.values;
    const seconds = v[SYNC]! > 0.5 ? divisionSeconds(v[DIVISION]!, tempo) : v[TIME]! * 0.001;
    return Math.max(8, Math.min(this.bufL.length - 4, seconds * this.sampleRate));
  }

  process(l: Float32Array, r: Float32Array, frames: number, ctx: ProcessContext): void {
    const v = this.values;
    const bufL = this.bufL;
    const bufR = this.bufR;
    const mask = this.mask;
    const feedback = v[FEEDBACK]!;
    const mix = v[MIX]!;
    const ping = v[PING]! > 0.5;
    const color = v[COLOR]!;
    // Negative colour darkens each repeat, positive thins it out.
    const lpHz = color < 0 ? 18000 * Math.pow(600 / 18000, -color) : 18000;
    const hpHz = color > 0 ? 20 * Math.pow(1500 / 20, color) : 20;
    const lpA = 1 - Math.exp((-2 * Math.PI * lpHz) / this.sampleRate);
    const hpA = 1 - Math.exp((-2 * Math.PI * hpHz) / this.sampleRate);
    const target = this.targetDelay(ctx.tempo);
    // Glide to a new delay time over the block so tempo changes bend the echo instead of clicking.
    const step = (target - this.delay) / frames;
    let delay = this.delay;
    let w = this.write;
    let lpL = this.lpL, lpR = this.lpR, hpL = this.hpL, hpR = this.hpR;
    for (let i = 0; i < frames; i++) {
      delay += step * 0.25;
      const pos = w - delay;
      const i0 = Math.floor(pos);
      const frac = pos - i0;
      let wetL = bufL[i0 & mask]! * (1 - frac) + bufL[(i0 + 1) & mask]! * frac;
      let wetR = bufR[i0 & mask]! * (1 - frac) + bufR[(i0 + 1) & mask]! * frac;
      lpL += (wetL - lpL) * lpA;
      lpR += (wetR - lpR) * lpA;
      hpL += (lpL - hpL) * hpA;
      hpR += (lpR - hpR) * hpA;
      wetL = lpL - hpL;
      wetR = lpR - hpR;
      const inL = l[i]!;
      const inR = r[i]!;
      if (ping) {
        bufL[w] = (inL + inR) * 0.5 + wetR * feedback;
        bufR[w] = wetL * feedback;
      } else {
        bufL[w] = inL + wetL * feedback;
        bufR[w] = inR + wetR * feedback;
      }
      l[i] = inL * (1 - mix) + wetL * mix;
      r[i] = inR * (1 - mix) + wetR * mix;
      w = (w + 1) & mask;
    }
    this.delay = delay;
    this.write = w;
    this.lpL = Math.abs(lpL) < 1e-20 ? 0 : lpL;
    this.lpR = Math.abs(lpR) < 1e-20 ? 0 : lpR;
    this.hpL = Math.abs(hpL) < 1e-20 ? 0 : hpL;
    this.hpR = Math.abs(hpR) < 1e-20 ? 0 : hpR;
  }
}
