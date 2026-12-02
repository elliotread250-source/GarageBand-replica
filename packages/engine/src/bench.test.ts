import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BLOCK_SIZE, PPQ } from '@gbr/shared';
import { describe, expect, it } from 'vitest';
import type { ClipData } from './audio-player';
import { Engine } from './engine';
import { notesToEvents } from './offline';
import { CMD } from './queue';
import { registerSoundFont } from './soundfont/bank';
import { parseSf2 } from './soundfont/sf2';
import type { ParamValues } from './types';

/**
 * Performance budget (spec 1.2): 32 tracks (16 instrument + 16 audio), each with 4 effects, in real time.
 * Run with BENCH=1. Reports the engine load: render time divided by the audio's duration on one core.
 */
const SR = 44100;
const here = dirname(fileURLToPath(import.meta.url));
const sf2 = join(here, '..', '..', '..', 'apps', 'desktop', 'resources', 'content', 'soundfonts', 'FluidR3_GM.sf2');

const fx = (typeId: string, state: ParamValues = {}) => ({ typeId, state });
const vocalChain = [fx('channel-eq', { hpOn: 1, hpFreq: 80, hsGain: 2 }), fx('compressor', { threshold: -18, ratio: 3, model: 1 }), fx('de-esser', { range: 6 }), fx('reverb', { mix: 0.2 })];
const instChain = [fx('channel-eq', { lsGain: 2 }), fx('compressor', { threshold: -16, ratio: 2.5 }), fx('chorus', { mix: 0.3 }), fx('echo', { mix: 0.2 })];
const guitarChain = [fx('pedalboard', { s0type: 15, s1type: 27 }), fx('amp-designer', { amp: 8, gain: 7 }), fx('compressor', { threshold: -20 }), fx('channel-eq', { hsGain: 1 })];
const heavyChain = [fx('amp-designer', { amp: 17, gain: 8 }), fx('space-designer', { ir: 13 }), fx('pitch-correction', { response: 20 }), fx('compressor', {})];

function clip(id: string): ClipData {
  const n = SR * 4;
  const left = new Float32Array(n);
  for (let i = 0; i < n; i++) left[i] = 0.2 * Math.sin((2 * Math.PI * 196 * i) / SR) * (0.6 + 0.4 * Math.sin((2 * Math.PI * 2 * i) / SR));
  return { id, sampleRate: SR, channels: [left] };
}

/** Four-note chords on every beat, held for a beat, for 16 bars. */
const chords = notesToEvents(Array.from({ length: 64 }, (_, beat) => [0, 4, 7, 11].map((d) => ({ tick: beat * PPQ, length: PPQ - 20, note: 48 + d + (beat % 4) * 2, velocity: 96 }))).flat());

function bench(audioChain: readonly { typeId: string; state: ParamValues }[], seconds = 6) {
  const e = new Engine({ sampleRate: SR, realtime: false });
  const font = existsSync(sf2);
  for (let t = 0; t < 16; t++) {
    // Half sampled (when the General MIDI library is present), half synthesised.
    const instrument: { typeId: string; state: ParamValues } = font && t % 2 === 0 ? { typeId: 'sampler', state: { font: 0, bank: 0, program: t * 3 } } : { typeId: 'analog', state: { osc2Level: 0.6, unisonVoices: 2, filter1Cutoff: 1500 } };
    e.handleMessage({ type: 'setTrack', slot: t, config: { instrument, effects: instChain, events: chords, echoSend: 0.2, reverbSend: 0.2 } });
  }
  for (let t = 16; t < 32; t++) {
    e.handleMessage({ type: 'loadClip', clip: clip(`c${t}`) });
    e.handleMessage({ type: 'setTrack', slot: t, config: { effects: [...audioChain], audio: [{ clip: `c${t}`, start: 0, end: PPQ * 64, origin: 0, gain: 1, reverse: false, fadeIn: true, fadeOut: true }], reverbSend: 0.2 } });
  }
  e.handleMessage({ type: 'setMasterEffects', effects: [fx('channel-eq', {}), fx('compressor', { threshold: -10 }), fx('limiter', { gain: 3 }), fx('direction-mixer', {})] });
  e.queue.push(CMD.play);
  const total = Math.ceil((seconds * SR) / BLOCK_SIZE) * BLOCK_SIZE;
  const left = new Float32Array(total);
  const right = new Float32Array(total);
  // Warm up (JIT, effect construction), then measure.
  for (let pos = 0; pos < SR / 2; pos += BLOCK_SIZE) e.process(left, right, pos, BLOCK_SIZE);
  const start = performance.now();
  let worst = 0;
  for (let pos = 0; pos < total; pos += BLOCK_SIZE) {
    const t0 = performance.now();
    e.process(left, right, pos, BLOCK_SIZE);
    worst = Math.max(worst, performance.now() - t0);
  }
  const elapsed = (performance.now() - start) / 1000;
  return { load: elapsed / seconds, worstBlockMs: worst, blockMs: (BLOCK_SIZE / SR) * 1000, font };
}

describe.runIf(process.env.BENCH === '1')('performance budget (spec 1.2)', () => {
  if (existsSync(sf2)) {
    const bytes = readFileSync(sf2);
    const parsed = parseSf2(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
    registerSoundFont('gm', parsed.meta, parsed.data);
  }
  // Typical sessions must fit in one core; the guitar-rig and heavy (16 convolution reverbs as inserts) cases are reported.
  for (const [name, chain, gate] of [['dry audio', [], true], ['vocal', vocalChain, true], ['guitar', guitarChain, false], ['heavy', heavyChain, false]] as const) {
    it(`32 tracks with 4 effects each (${name} audio chains)${gate ? ' render faster than real time' : ': report'}`, () => {
      const r = bench(chain);
      const line = `[bench] ${name}: load ${(r.load * 100).toFixed(1)} % of one core, worst block ${r.worstBlockMs.toFixed(2)} ms of ${r.blockMs.toFixed(2)} ms${r.font ? '' : ' (no SoundFont: synth instruments only)'}`;
      console.warn(line);
      if (process.env.BENCH_OUT) appendFileSync(process.env.BENCH_OUT, `${line}\n`);
      if (gate) expect(r.load).toBeLessThan(1);
    }, 300_000);
  }
});
