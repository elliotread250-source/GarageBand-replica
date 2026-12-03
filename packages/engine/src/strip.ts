import type { Arpeggiator } from './arp';
import { BLOCK_SIZE, EV } from '@gbr/shared';
import type { AudioPlayer } from './audio-player';
import { DelayLine } from './dsp/delay-line';
import type { InputStage } from './input';
import type { Effect, Instrument, ProcessContext } from './types';

export { EV };
const MAX_BLOCK_EVENTS = 512;
const FIELDS = 4; // offset, kind, d1, d2

export interface EffectSlot {
  effect: Effect;
  bypass: boolean;
}

/**
 * One channel strip: events -> instrument -> insert effects -> pan -> fader,
 * with post-fader sends. Stereo throughout.
 */
export class TrackStrip {
  instrument: Instrument | null = null;
  /** A second instrument layered with the first (piano and pad, piano and strings...). */
  layer: Instrument | null = null;
  private readonly layerL = new Float32Array(128);
  private readonly layerR = new Float32Array(128);
  /** Audio regions (audio tracks), or null. Mixed in before the insert effects. */
  audio: AudioPlayer | null = null;
  /** Live audio input (audio tracks that listen to the interface), or null. */
  input: InputStage | null = null;
  /** Plug-in delay compensation: extra samples of delay so every track lines up with the slowest chain. */
  compDelay = 0;
  private compL: DelayLine | null = null;
  private compR: DelayLine | null = null;

  /** Latency of the insert chain in samples (bypassed effects do not count). */
  latency(): number {
    let n = 0;
    for (const slot of this.effects) if (!slot.bypass) n += slot.effect.latency;
    return n;
  }
  effects: EffectSlot[] = [];
  /** Sorted scheduled events: [tick, kind, d1, d2] per event. */
  events: Int32Array = new Int32Array(0);
  cursor = 0;
  liveInput = false;

  gain = 1;
  pan = 0;
  mute = false;
  solo = false;
  echoSend = 0;
  reverbSend = 0;

  readonly bufL = new Float32Array(BLOCK_SIZE);
  readonly bufR = new Float32Array(BLOCK_SIZE);
  /** Last applied gains, for click-free ramps. */
  private curL = 0;
  private curR = 0;
  private curEcho = 0;
  private curReverb = 0;
  private first = true;
  /** Events for the current block. */
  private readonly blockEvents = new Int32Array(MAX_BLOCK_EVENTS * FIELDS);
  /** The arpeggiator in front of the instrument (E14), and the events it plays. */
  arp: Arpeggiator | null = null;
  private readonly arpEvents = new Int32Array(MAX_BLOCK_EVENTS * FIELDS);
  private blockEventCount = 0;
  /** Scheduled notes currently held, so stop/locate/cycle can release them. */
  private readonly sounding = new Uint8Array(128);
  private soundingCount = 0;
  private silentSamples = 0;
  peakL = 0;
  peakR = 0;
  rmsL = 0;
  rmsR = 0;
  active = false;

  pushEvent(offset: number, kind: number, d1: number, d2: number): void {
    if (this.blockEventCount >= MAX_BLOCK_EVENTS) return;
    const o = this.blockEventCount * FIELDS;
    const e = this.blockEvents;
    e[o] = offset;
    e[o + 1] = kind;
    e[o + 2] = d1;
    e[o + 3] = d2;
    this.blockEventCount++;
  }

  /** Emits scheduled events with tick < endTick, placing each at the sample offset given by `offsetOf`. */
  scheduleUntil(endTick: number, blockOffset: number, maxOffset: number, offsetOf: (tick: number) => number): void {
    const ev = this.events;
    const len = ev.length;
    let c = this.cursor;
    while (c < len && ev[c]! < endTick) {
      let off = offsetOf(ev[c]!);
      off = off < blockOffset ? blockOffset : off > maxOffset ? maxOffset : off;
      const kind = ev[c + 1]!;
      const d1 = ev[c + 2]!;
      if (kind === EV.noteOn) {
        if (this.sounding[d1]! < 255) this.sounding[d1] = this.sounding[d1]! + 1;
        this.soundingCount++;
      } else if (kind === EV.noteOff && this.sounding[d1]! > 0) {
        this.sounding[d1] = this.sounding[d1]! - 1;
        this.soundingCount--;
      }
      this.pushEvent(off, kind, d1, ev[c + 3]!);
      c += FIELDS;
    }
    this.cursor = c;
  }

  /** Moves the playback cursor to the first event at or after `tick`. */
  seek(tick: number): void {
    const ev = this.events;
    let lo = 0;
    let hi = ev.length / FIELDS;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (ev[mid * FIELDS]! < tick) lo = mid + 1;
      else hi = mid;
    }
    this.cursor = lo * FIELDS;
  }

  /**
   * Chases controller state when playback starts mid-song: applies the last
   * sustain, modulation, expression and pitch-bend values before `tick`.
   * Notes already sounding at the playhead are deliberately not retriggered.
   */
  chase(tick: number, offset: number): void {
    const ev = this.events;
    let sustain = -1;
    let mod = -1;
    let expression = -1;
    let bend = -1;
    for (let c = 0; c < this.cursor && ev[c]! < tick; c += FIELDS) {
      const kind = ev[c + 1]!;
      if (kind === EV.controlChange) {
        const cc = ev[c + 2]!;
        if (cc === 64) sustain = ev[c + 3]!;
        else if (cc === 1) mod = ev[c + 3]!;
        else if (cc === 11) expression = ev[c + 3]!;
      } else if (kind === EV.pitchBend) bend = ev[c + 2]!;
    }
    if (sustain >= 0) this.pushEvent(offset, EV.controlChange, 64, sustain);
    if (mod >= 0) this.pushEvent(offset, EV.controlChange, 1, mod);
    if (expression >= 0) this.pushEvent(offset, EV.controlChange, 11, expression);
    if (bend >= 0) this.pushEvent(offset, EV.pitchBend, bend, 0);
  }

  /** Releases every scheduled note still sounding and resets pedals and bend (stop, locate, cycle wrap). */
  releaseScheduled(offset: number): void {
    if (this.soundingCount > 0) {
      for (let n = 0; n < 128; n++) {
        if (this.sounding[n]! > 0) {
          this.pushEvent(offset, EV.noteOff, n, 0);
          this.sounding[n] = 0;
        }
      }
      this.soundingCount = 0;
    }
    this.pushEvent(offset, EV.controlChange, 64, 0);
    this.pushEvent(offset, EV.pitchBend, 8192, 0);
  }

  private dispatch(kind: number, d1: number, d2: number): void {
    if (kind === EV.controlChange) for (const slot of this.effects) slot.effect.controlChange?.(d1, d2);
    const inst = this.instrument;
    if (!inst) return;
    this.send(inst, kind, d1, d2);
    if (this.layer) this.send(this.layer, kind, d1, d2);
  }

  /** The instrument writes its range; a layer is added on top. */
  private renderInstruments(inst: Instrument, l: Float32Array, r: Float32Array, offset: number, n: number, ctx: ProcessContext): void {
    inst.process(l, r, offset, n, ctx);
    const layer = this.layer;
    if (!layer) return;
    layer.process(this.layerL, this.layerR, offset, n, ctx);
    for (let i = offset; i < offset + n; i++) {
      l[i] = l[i]! + this.layerL[i]!;
      r[i] = r[i]! + this.layerR[i]!;
    }
  }

  private send(inst: Instrument, kind: number, d1: number, d2: number): void {
    switch (kind) {
      case EV.noteOn:
        if (d2 > 0) inst.noteOn(d1, d2 / 127);
        else inst.noteOff(d1);
        break;
      case EV.noteOff: inst.noteOff(d1); break;
      case EV.controlChange: inst.controlChange(d1, d2); break;
      case EV.pitchBend: inst.pitchBend((d1 - 8192) / 8192); break;
      case EV.aftertouch: inst.aftertouch(d1 / 127); break;
      default:
    }
  }

  /**
   * Renders one block into bufL/bufR (pre-fader), splitting at event offsets so
   * every note starts on its exact sample. Returns false if the strip is idle
   * and produced silence.
   */
  render(frames: number, ctx: ProcessContext): boolean {
    const inst = this.instrument;
    let count = this.blockEventCount;
    let events = this.blockEvents;
    if (inst && this.arp && this.arp.enabled) {
      count = this.arp.process(this.blockEvents, count, this.arpEvents, frames, ctx);
      events = this.arpEvents;
    }
    const audio = this.audio;
    const input = this.input;
    const monitoring = input !== null && input.hasSignal && input.config.monitor;
    const hasAudio = (audio !== null && audio.wrote) || monitoring;
    const l = this.bufL;
    const r = this.bufR;
    let tail = 0;
    for (const slot of this.effects) if (!slot.bypass) tail = Math.max(tail, slot.effect.tailSeconds());
    // Audio tracks: controllers still reach the effects (Pedalboard macros), even while silent.
    if (!inst) for (let i = 0; i < count; i++) this.dispatch(this.blockEvents[i * FIELDS + 1]!, this.blockEvents[i * FIELDS + 2]!, this.blockEvents[i * FIELDS + 3]!);
    const arpBusy = this.arp !== null && this.arp.enabled && this.arp.busy;
    const sourceIdle = (!inst || (count === 0 && inst.isIdle() && (!this.layer || this.layer.isIdle()) && !arpBusy)) && !hasAudio;
    if (sourceIdle) {
      // Keep rendering until the insert effects have rung out; strips that never sounded skip at once.
      if (this.silentSamples > tail * ctx.sampleRate + 2048 + this.compDelay || (!inst && !this.active)) {
        this.blockEventCount = 0;
        this.active = false;
        return false;
      }
      this.silentSamples += frames;
    } else {
      this.silentSamples = 0;
    }

    if (inst) {
      const e = events;
      let pos = 0;
      for (let i = 0; i < count; i++) {
        const o = i * FIELDS;
        const at = e[o]!;
        if (at > pos) {
          this.renderInstruments(inst, l, r, pos, at - pos, ctx);
          pos = at;
        }
        this.dispatch(e[o + 1]!, e[o + 2]!, e[o + 3]!);
      }
      if (pos < frames) this.renderInstruments(inst, l, r, pos, frames - pos, ctx);
    } else {
      l.fill(0, 0, frames);
      r.fill(0, 0, frames);
    }
    this.blockEventCount = 0;
    if (audio !== null && audio.wrote) {
      const aL = audio.srcL;
      const aR = audio.srcR;
      for (let i = 0; i < frames; i++) {
        l[i] = l[i]! + aL[i]!;
        r[i] = r[i]! + aR[i]!;
      }
    }
    if (monitoring) {
      // Monitoring: the input is heard through the track's effects.
      const iL = input.l;
      const iR = input.r;
      for (let i = 0; i < frames; i++) {
        l[i] = l[i]! + iL[i]!;
        r[i] = r[i]! + iR[i]!;
      }
    }

    for (const slot of this.effects) if (!slot.bypass) slot.effect.process(l, r, frames, ctx);
    if (this.compDelay > 0) {
      this.compL ??= new DelayLine(16384);
      this.compR ??= new DelayLine(16384);
      const d = Math.min(this.compDelay, 16380) + 1;
      for (let i = 0; i < frames; i++) {
        this.compL.write(l[i]!);
        this.compR.write(r[i]!);
        l[i] = this.compL.tap(d);
        r[i] = this.compR.tap(d);
      }
    }
    // Waking from silence: start at the current fader, pan and send levels instead of gliding from old ones
    // (an automated fader that moved while the track was quiet would otherwise let the first notes through).
    if (!this.active) this.first = true;
    this.active = true;
    return true;
  }

  /**
   * Applies pan and fader with per-block ramps, meters the result, and adds it
   * to the master and send buses. `audible` is false when muted or soloed out.
   */
  mix(frames: number, audible: boolean, mL: Float32Array, mR: Float32Array, eL: Float32Array, eR: Float32Array, vL: Float32Array, vR: Float32Array): void {
    const angle = (this.pan + 1) * 0.7853981633974483;
    const g = audible ? this.gain : 0;
    // -3 dB compensated constant-power law: unity at centre.
    const tL = g * Math.cos(angle) * Math.SQRT2;
    const tR = g * Math.sin(angle) * Math.SQRT2;
    const tEcho = audible ? this.echoSend : 0;
    const tReverb = audible ? this.reverbSend : 0;
    if (this.first) {
      this.curL = tL;
      this.curR = tR;
      this.curEcho = tEcho;
      this.curReverb = tReverb;
      this.first = false;
    }
    // Move part of the way each block: mute and solo take roughly 6 ms, without clicks.
    const nL = this.curL + (tL - this.curL) * 0.5;
    const nR = this.curR + (tR - this.curR) * 0.5;
    const sL = (nL - this.curL) / frames;
    const sR = (nR - this.curR) / frames;
    let gL = this.curL;
    let gR = this.curR;
    const l = this.bufL;
    const r = this.bufR;
    const echo = this.curEcho + (tEcho - this.curEcho) * 0.5;
    const reverb = this.curReverb + (tReverb - this.curReverb) * 0.5;
    const sends = echo > 0.0001 || reverb > 0.0001;
    let pL = 0, pR = 0, qL = 0, qR = 0;
    for (let i = 0; i < frames; i++) {
      gL += sL;
      gR += sR;
      const xL = l[i]! * gL;
      const xR = r[i]! * gR;
      mL[i] = mL[i]! + xL;
      mR[i] = mR[i]! + xR;
      if (sends) {
        eL[i] = eL[i]! + xL * echo;
        eR[i] = eR[i]! + xR * echo;
        vL[i] = vL[i]! + xL * reverb;
        vR[i] = vR[i]! + xR * reverb;
      }
      const aL = xL < 0 ? -xL : xL;
      const aR = xR < 0 ? -xR : xR;
      if (aL > pL) pL = aL;
      if (aR > pR) pR = aR;
      qL += xL * xL;
      qR += xR * xR;
    }
    this.curL = Math.abs(nL - tL) < 1e-6 ? tL : nL;
    this.curR = Math.abs(nR - tR) < 1e-6 ? tR : nR;
    this.curEcho = echo;
    this.curReverb = reverb;
    this.peakL = pL;
    this.peakR = pR;
    this.rmsL = Math.sqrt(qL / frames);
    this.rmsR = Math.sqrt(qR / frames);
  }

  /** True while the fader is still ramping towards silence after a mute. */
  fading(): boolean {
    return this.curL > 1e-5 || this.curR > 1e-5;
  }

  reset(): void {
    this.instrument?.reset();
    this.layer?.reset();
    for (const slot of this.effects) slot.effect.reset();
    this.sounding.fill(0);
    this.soundingCount = 0;
    this.blockEventCount = 0;
    this.silentSamples = 0;
  }
}
