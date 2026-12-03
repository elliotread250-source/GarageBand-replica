import { PPQ } from '@gbr/shared';
import { TempoMap, type TempoPoint } from '../tempo-map';
import { detectOnsets } from './onsets';
import { correctionRatio, pitchTrack, psolaShift } from './psola';
import { stretchByMap } from './wsola';

/** Everything that turns a region's audio file into what it should sound like. */
export interface VariantRequest {
  channels: readonly Float32Array[];
  sampleRate: number;
  tempo: TempoPoint[];
  /** Tick where the file's first sample sits (region start minus offset). */
  origin: number;
  followTempo: boolean;
  /** Tempo the material was recorded at (for Follow Tempo). */
  sourceTempo: number;
  /** Flex markers: the source moment `src` (seconds into the file) moved to content tick `dst`. */
  flex: readonly { src: number; dst: number }[];
  /** Time Quantize for audio: content tick of a transient -> where it should go (null = off). */
  quantize: ((contentTick: number) => number) | null;
  /** Semitones, formant-preserving. */
  transpose: number;
  correction: { amount: number; key: { root: number; mode: 'major' | 'minor' } | null } | null;
}

function mono(channels: readonly Float32Array[]): Float32Array {
  if (channels.length === 1) return channels[0]!;
  const n = channels[0]!.length;
  const out = new Float32Array(n);
  for (const ch of channels) for (let i = 0; i < n; i++) out[i] = out[i]! + ch[i]! / channels.length;
  return out;
}

/** True when the region plays its file as it is (no stretch, no pitch change). */
export function isPlain(r: Pick<VariantRequest, 'followTempo' | 'flex' | 'quantize' | 'transpose' | 'correction'>): boolean {
  return !r.followTempo && r.flex.length === 0 && !r.quantize && r.transpose === 0 && !(r.correction && r.correction.amount > 0);
}

/**
 * Renders a region's variant of its file: a time map (Follow Tempo, flex markers,
 * audio Time Quantize) drives the transient-preserving stretch, then PSOLA applies
 * Transpose and Pitch Correction. Sample 0 of the result plays at the region origin.
 */
export function renderVariant(req: VariantRequest, onsetsCache?: number[]): Float32Array[] {
  const sr = req.sampleRate;
  const duration = (req.channels[0]?.length ?? 0) / sr;
  const tempo = new TempoMap();
  tempo.set(req.tempo);
  const t0 = tempo.ticksToSeconds(req.origin);
  const natural = (c: number) => (req.followTempo ? (c * 60) / (PPQ * req.sourceTempo) : tempo.ticksToSeconds(req.origin + c) - t0);
  const naturalInv = (s: number) => (req.followTempo ? (s * PPQ * req.sourceTempo) / 60 : tempo.secondsToTicks(t0 + s) - req.origin);

  const needsMap = req.followTempo || req.flex.length > 0 || req.quantize !== null;
  let channels: Float32Array[] = req.channels.map((c) => c);
  const onsets = onsetsCache ?? (needsMap ? detectOnsets(mono(req.channels), sr) : []);

  if (needsMap) {
    // Anchors (content tick, source seconds): the start, quantized transients, flex markers, the end.
    const anchors: { c: number; s: number }[] = [{ c: 0, s: 0 }];
    const explicit = req.flex.map((f) => ({ c: f.dst, s: f.src }));
    if (req.quantize) {
      for (const o of onsets) {
        const s = o / sr;
        if (explicit.some((e) => Math.abs(e.s - s) < 0.03)) continue;
        anchors.push({ c: req.quantize(naturalInv(s)), s });
      }
    }
    anchors.push(...explicit);
    anchors.push({ c: naturalInv(duration), s: duration });
    anchors.sort((a, b) => a.c - b.c);
    // Keep the map monotonic: drop anchors that would run the source backwards.
    const mono: { c: number; s: number }[] = [];
    for (const a of anchors) {
      const last = mono[mono.length - 1];
      if (!last || (a.c > last.c && a.s > last.s)) mono.push(a);
    }
    const srcAt = (c: number): number => {
      if (c <= 0) return natural(c);
      for (let i = 1; i < mono.length; i++) {
        const b = mono[i]!;
        if (c <= b.c) {
          const a = mono[i - 1]!;
          return a.s + ((c - a.c) / (b.c - a.c)) * (b.s - a.s);
        }
      }
      const last = mono[mono.length - 1]!;
      return last.s + (natural(c) - natural(last.c));
    };
    const endTick = mono[mono.length - 1]!.c;
    const outLength = Math.max(1, Math.ceil((tempo.ticksToSeconds(req.origin + endTick) - t0) * sr));
    const map = (n: number) => srcAt(tempo.secondsToTicks(t0 + n / sr) - req.origin) * sr;
    channels = stretchByMap(req.channels, outLength, map, { transients: onsets, sampleRate: sr });
  }

  const pitchy = req.transpose !== 0 || (req.correction !== null && req.correction.amount > 0);
  if (pitchy) {
    const track = pitchTrack(mono(channels), sr);
    const shift = 2 ** (req.transpose / 12);
    channels = channels.map((ch) => {
      const corr = req.correction ? correctionRatio(req.correction.amount, req.correction.key) : () => 1;
      return psolaShift(ch, sr, (s, f0) => shift * corr(s, f0 / shift), track);
    });
  }
  return channels;
}
