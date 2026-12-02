/// <reference lib="webworker" />
import { type AudioMetadata, muxM4a, muxOggOpus, resampleSinc as resample } from '@gbr/engine';

/** Feeds planar float audio to a WebCodecs encoder one second at a time and waits for it to finish. */
async function feed(encoder: AudioEncoder, channels: Float32Array[], sampleRate: number): Promise<void> {
  const total = channels[0]?.length ?? 0;
  const step = sampleRate;
  for (let start = 0; start < total; start += step) {
    const n = Math.min(step, total - start);
    const data = new Float32Array(n * channels.length);
    channels.forEach((ch, c) => data.set(ch.subarray(start, start + n), c * n));
    const frame = new AudioData({ format: 'f32-planar', sampleRate, numberOfFrames: n, numberOfChannels: channels.length, timestamp: Math.round((start / sampleRate) * 1e6), data });
    encoder.encode(frame);
    frame.close();
  }
  await encoder.flush();
  encoder.close();
}

const tagsOf = (m: AudioMetadata): Record<string, string> => ({ TITLE: m.title ?? '', ARTIST: m.artist ?? '', ALBUM: m.album ?? '', COMPOSER: m.composer ?? '' });

/** Ogg Opus at 48 kHz (the song is resampled from 44.1 kHz). */
export async function encodeOggOpus(left: Float32Array, right: Float32Array, kbps: number, meta: AudioMetadata): Promise<Uint8Array> {
  const config: AudioEncoderConfig = { codec: 'opus', sampleRate: 48000, numberOfChannels: 2, bitrate: kbps * 1000 };
  if (typeof AudioEncoder === 'undefined' || !(await AudioEncoder.isConfigSupported(config)).supported) throw new Error('Ogg (Opus) encoding is not available on this computer.');
  const l = resample(left, 44100, 48000);
  const r = resample(right, 44100, 48000);
  const packets: Uint8Array[] = [];
  const durations: number[] = [];
  let failure: unknown = null;
  const encoder = new AudioEncoder({
    output: (chunk) => {
      const b = new Uint8Array(chunk.byteLength);
      chunk.copyTo(b);
      packets.push(b);
      durations.push(Math.round(((chunk.duration ?? 20000) * 48000) / 1e6));
    },
    error: (e) => {
      failure = e;
    },
  });
  encoder.configure(config);
  await feed(encoder, [l, r], 48000);
  if (failure) throw failure;
  // libopus looks ahead 6.5 ms: decoders skip that many samples.
  return muxOggOpus(packets, durations, { inputSampleRate: 44100, channels: 2, preSkip: 312, totalSamples48k: l.length, tags: tagsOf(meta) });
}

/** AAC-LC in an MPEG-4 file (.m4a, and .m4r for ringtones). */
export async function encodeM4a(left: Float32Array, right: Float32Array, kbps: number, meta: AudioMetadata): Promise<Uint8Array> {
  const config: AudioEncoderConfig = { codec: 'mp4a.40.2', sampleRate: 44100, numberOfChannels: 2, bitrate: kbps * 1000 };
  if (typeof AudioEncoder === 'undefined' || !(await AudioEncoder.isConfigSupported(config)).supported) throw new Error('AAC encoding is not available on this computer.');
  const frames: Uint8Array[] = [];
  let asc: Uint8Array | null = null;
  let failure: unknown = null;
  const encoder = new AudioEncoder({
    output: (chunk, metadata) => {
      const desc = metadata?.decoderConfig?.description;
      if (desc && !asc) asc = desc instanceof ArrayBuffer ? new Uint8Array(desc.slice(0)) : new Uint8Array((desc as ArrayBufferView).buffer.slice(0));
      const b = new Uint8Array(chunk.byteLength);
      chunk.copyTo(b);
      frames.push(b);
    },
    error: (e) => {
      failure = e;
    },
  });
  encoder.configure(config);
  await feed(encoder, [left, right], 44100);
  if (failure) throw failure;
  return muxM4a(frames, {
    sampleRate: 44100,
    channels: 2,
    // AAC-LC, 44.1 kHz, stereo, when the encoder does not say.
    audioSpecificConfig: asc ?? new Uint8Array([0x12, 0x10]),
    priming: 2112,
    totalSamples: left.length,
    bitrate: kbps * 1000,
    title: meta.title,
    artist: meta.artist,
  });
}
