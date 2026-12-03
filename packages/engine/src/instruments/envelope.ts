/**
 * Analog-style ADSR evaluated at control rate. Coefficients are shared by all
 * voices of an instrument; each voice only owns its level and stage.
 */
export const ENV_IDLE = 0;
export const ENV_ATTACK = 1;
export const ENV_DECAY = 2;
export const ENV_SUSTAIN = 3;
export const ENV_RELEASE = 4;

export class EnvelopeShape {
  attackCoef = 0;
  decayCoef = 0;
  sustain = 1;
  releaseCoef = 0;

  /** Times in seconds; `step` is the number of samples between advance() calls. */
  set(sampleRate: number, step: number, attack: number, decay: number, sustain: number, release: number): void {
    const k = step / sampleRate;
    // Attack aims at 1.3 so the curve reaches 1.0 in `attack` seconds with a slightly convex shape.
    this.attackCoef = Math.exp((-k * 1.4663) / Math.max(attack, 0.0002));
    // Decay and release reach -60 dB in the stated time.
    this.decayCoef = Math.exp((-k * 6.9078) / Math.max(decay, 0.0005));
    this.releaseCoef = Math.exp((-k * 6.9078) / Math.max(release, 0.0005));
    this.sustain = sustain;
  }
}

export class Envelope {
  level = 0;
  stage = ENV_IDLE;

  /** Starts the attack from the current level, so retriggers never click. */
  gateOn(): void {
    this.stage = ENV_ATTACK;
  }

  gateOff(): void {
    if (this.stage !== ENV_IDLE) this.stage = ENV_RELEASE;
  }

  kill(): void {
    this.level = 0;
    this.stage = ENV_IDLE;
  }

  advance(shape: EnvelopeShape): number {
    switch (this.stage) {
      case ENV_ATTACK:
        this.level = 1.3 + (this.level - 1.3) * shape.attackCoef;
        if (this.level >= 1) {
          this.level = 1;
          this.stage = ENV_DECAY;
        }
        break;
      case ENV_DECAY:
        this.level = shape.sustain + (this.level - shape.sustain) * shape.decayCoef;
        if (this.level - shape.sustain < 0.0005) {
          this.level = shape.sustain;
          this.stage = ENV_SUSTAIN;
        }
        break;
      case ENV_SUSTAIN:
        this.level = shape.sustain;
        break;
      case ENV_RELEASE:
        this.level *= shape.releaseCoef;
        if (this.level < 0.0002) {
          this.level = 0;
          this.stage = ENV_IDLE;
        }
        break;
      default:
        this.level = 0;
    }
    return this.level;
  }
}
