/**
 * Reads a plain-language description of a song ("a sad piano ballad in A minor at 70 bpm with strings",
 * "upbeat house track, 2 minutes", "lofi beat with a melody C E G A G E") into a specification the composer
 * follows. Everything not mentioned is chosen to suit the style and mood.
 */

export type Genre =
  | 'pop' | 'rock' | 'metal' | 'punk' | 'indie' | 'hiphop' | 'trap' | 'lofi' | 'house' | 'edm' | 'techno' | 'synthwave'
  | 'jazz' | 'blues' | 'funk' | 'disco' | 'rnb' | 'reggae' | 'country' | 'folk' | 'ballad' | 'cinematic' | 'ambient'
  | 'classical' | 'latin' | 'gospel';
export type Mood = 'happy' | 'sad' | 'dark' | 'chill' | 'energetic' | 'epic' | 'romantic' | 'mysterious' | 'dreamy' | 'angry';
export type Instrument =
  | 'piano' | 'epiano' | 'acoustic-guitar' | 'electric-guitar' | 'bass' | 'drums' | 'strings' | 'synth' | 'pad' | 'organ'
  | 'brass' | 'flute' | 'choir' | 'bells' | 'marimba' | 'harp' | 'arp' | 'violin' | 'cello' | 'sax' | 'vocal';

export interface SongSpec {
  text: string;
  genre: Genre;
  mood: Mood;
  tempo: number;
  key: { root: number; mode: 'major' | 'minor' };
  timeSignature: { numerator: number; denominator: number };
  /** Target length in seconds. */
  seconds: number;
  /** Instruments asked for (empty: the style's own band). */
  instruments: Instrument[];
  /** Only the instruments asked for ("just piano"). */
  only: boolean;
  drums: boolean;
  /** A melody given as notes (MIDI pitches with lengths in beats). */
  melody: { pitch: number; beats: number }[];
  /** Busier or simpler than usual (-1 to 1). */
  busy: number;
  title: string;
  /** What was understood, for showing back. */
  understood: string[];
}

const GENRES: [Genre, RegExp][] = [
  ['lofi', /\blo-?fi\b|\bchillhop\b|\bstudy\b/],
  ['trap', /\btrap\b|\bdrill\b|\b808s?\b/],
  ['hiphop', /\bhip[- ]?hop\b|\brap\b|\bboom ?bap\b|\bbeat\b(?! ?(drop|it))/],
  ['house', /\bhouse\b|\bdeep house\b|\bclub\b/],
  ['techno', /\btechno\b|\brave\b|\bwarehouse\b/],
  ['edm', /\bedm\b|\bdubstep\b|\btrance\b|\bdance\b|\belectronic\b|\bfestival\b/],
  ['synthwave', /\bsynth ?wave\b|\bretro ?wave\b|\b80s\b|\beighties\b|\boutrun\b/],
  ['metal', /\bmetal\b|\bheavy\b|\bthrash\b/],
  ['punk', /\bpunk\b/],
  ['indie', /\bindie\b|\balternative\b|\balt\b/],
  ['rock', /\brock\b|\bgrunge\b|\banthem\b/],
  ['jazz', /\bjazz\b|\bjazzy\b|\bswing\b|\bbebop\b|\bbossa\b/],
  ['blues', /\bblues\b|\bbluesy\b|\b12[- ]bar\b/],
  ['funk', /\bfunk\b|\bfunky\b|\bgroove\b/],
  ['disco', /\bdisco\b|\bnu[- ]disco\b/],
  ['rnb', /\br&b\b|\brnb\b|\bsoul\b|\bneo[- ]soul\b|\bslow jam\b/],
  ['gospel', /\bgospel\b|\bchurch\b|\bhymn\b/],
  ['reggae', /\breggae\b|\bska\b|\bdub\b|\bisland\b/],
  ['latin', /\blatin\b|\bsalsa\b|\breggaeton\b|\bsamba\b|\btango\b/],
  ['country', /\bcountry\b|\bwestern\b|\bbluegrass\b/],
  ['folk', /\bfolk\b|\bacoustic\b|\bcampfire\b|\bsinger[- ]songwriter\b/],
  ['cinematic', /\bcinematic\b|\bfilm\b|\bmovie\b|\bsoundtrack\b|\btrailer\b|\bscore\b|\borchestral\b|\bepic\b/],
  ['ambient', /\bambient\b|\batmospheric\b|\bmeditat|\bspace\b|\bdrone\b/],
  ['classical', /\bclassical\b|\bbaroque\b|\bsonata\b|\bwaltz\b|\bminuet\b|\bnocturne\b/],
  ['ballad', /\bballad\b|\blove song\b|\bslow song\b|\blullaby\b/],
  ['pop', /\bpop\b|\bcatchy\b|\bradio\b|\bsummer\b/],
];

const MOODS: [Mood, RegExp][] = [
  ['sad', /\bsad\b|\bmelanchol|\bheartbr|\bcrying\b|\blonely\b|\bgloomy\b|\bsorrow|\bmourn|\bbitter ?sweet\b|\bnostalg/],
  ['dark', /\bdark\b|\bscary\b|\bspooky\b|\bhorror\b|\bsinister\b|\bominous\b|\bevil\b|\bhaunt/],
  ['angry', /\bangry\b|\baggressive\b|\brage\b|\bfurious\b|\bhard\b/],
  ['epic', /\bepic\b|\bheroic\b|\btriumph|\bpowerful\b|\bmajestic\b|\bbig\b/],
  ['romantic', /\bromantic\b|\blove\b|\btender\b|\bwedding\b|\bsweet\b/],
  ['mysterious', /\bmyster|\bsuspense|\btense\b|\bspy\b|\bcurious\b/],
  ['dreamy', /\bdream|\bfloating\b|\bethereal\b|\bheaven|\bmagical\b|\bwonder/],
  ['chill', /\bchill\b|\brelax|\bcalm\b|\bmellow\b|\bpeaceful\b|\bsoft\b|\bgentle\b|\blaid[- ]back\b|\bsleep/],
  ['energetic', /\benerget|\bupbeat\b|\bfast\b|\bhype\b|\bexcit|\bparty\b|\bpumped\b|\bdriving\b|\bbouncy\b/],
  ['happy', /\bhappy\b|\bjoy|\bcheer|\bbright\b|\bsunny\b|\bfun\b|\bplayful\b|\buplifting\b|\bhopeful\b/],
];

const INSTRUMENTS: [Instrument, RegExp][] = [
  ['epiano', /\belectric piano\b|\be-?piano\b|\brhodes\b|\bwurli/],
  ['piano', /\bpiano\b|\bkeys\b|\bkeyboard\b/],
  ['electric-guitar', /\belectric guitar\b|\bdistorted guitar\b|\bguitar solo\b|\briff/],
  ['acoustic-guitar', /\bacoustic guitar\b|\bguitar\b|\bstrum/],
  ['bass', /\bbass(?! drum)\b|\bbassline\b|\b808\b/],
  ['drums', /\bdrums?\b|\bbeat\b|\bdrummer\b|\bpercussion\b|\bgroove\b/],
  ['violin', /\bviolins?\b|\bfiddle\b/],
  ['cello', /\bcellos?\b/],
  ['strings', /\bstrings?\b|\borchestra\b|\bstring section\b/],
  ['pad', /\bpads?\b|\batmospher/],
  ['synth', /\bsynths?\b|\bsynthesizer\b|\blead synth\b/],
  ['organ', /\borgan\b/],
  ['brass', /\bbrass\b|\bhorns?\b|\btrumpets?\b|\btrombone\b/],
  ['sax', /\bsax(ophone)?\b/],
  ['flute', /\bflutes?\b|\bwhistle\b/],
  ['choir', /\bchoir\b|\bchoral\b|\bvoices\b/],
  ['vocal', /\bvocals?\b|\bsinging\b|\bsinger\b|\bhumming\b/],
  ['bells', /\bbells?\b|\bmusic box\b|\bglockenspiel\b|\bchimes?\b/],
  ['marimba', /\bmarimba\b|\bvibraphone\b|\bxylophone\b|\bkalimba\b/],
  ['harp', /\bharp\b/],
  ['arp', /\barp(eggio)?s?\b|\bsequence\b/],
];

/** Tempo ranges and a few defaults per style. */
export const GENRE_INFO: Record<Genre, { tempo: [number, number]; minorBias: number; seconds: number }> = {
  pop: { tempo: [100, 124], minorBias: 0.25, seconds: 120 }, rock: { tempo: [110, 140], minorBias: 0.35, seconds: 120 },
  metal: { tempo: [130, 170], minorBias: 0.9, seconds: 110 }, punk: { tempo: [160, 190], minorBias: 0.4, seconds: 90 },
  indie: { tempo: [100, 130], minorBias: 0.45, seconds: 120 }, hiphop: { tempo: [84, 96], minorBias: 0.65, seconds: 100 },
  trap: { tempo: [130, 150], minorBias: 0.85, seconds: 100 }, lofi: { tempo: [70, 88], minorBias: 0.4, seconds: 100 },
  house: { tempo: [120, 126], minorBias: 0.6, seconds: 130 }, edm: { tempo: [124, 130], minorBias: 0.6, seconds: 120 },
  techno: { tempo: [126, 134], minorBias: 0.85, seconds: 130 }, synthwave: { tempo: [96, 112], minorBias: 0.6, seconds: 120 },
  jazz: { tempo: [100, 150], minorBias: 0.35, seconds: 110 }, blues: { tempo: [76, 104], minorBias: 0.15, seconds: 110 },
  funk: { tempo: [98, 112], minorBias: 0.5, seconds: 110 }, disco: { tempo: [114, 124], minorBias: 0.45, seconds: 120 },
  rnb: { tempo: [68, 92], minorBias: 0.5, seconds: 110 }, reggae: { tempo: [70, 86], minorBias: 0.3, seconds: 110 },
  country: { tempo: [92, 120], minorBias: 0.1, seconds: 110 }, folk: { tempo: [84, 110], minorBias: 0.3, seconds: 110 },
  ballad: { tempo: [62, 78], minorBias: 0.45, seconds: 120 }, cinematic: { tempo: [70, 100], minorBias: 0.7, seconds: 100 },
  ambient: { tempo: [60, 80], minorBias: 0.45, seconds: 120 }, classical: { tempo: [72, 108], minorBias: 0.4, seconds: 100 },
  latin: { tempo: [92, 110], minorBias: 0.55, seconds: 110 }, gospel: { tempo: [70, 96], minorBias: 0.15, seconds: 110 },
};

const MOOD_FOR_GENRE: Partial<Record<Genre, Mood>> = {
  metal: 'angry', punk: 'energetic', trap: 'dark', lofi: 'chill', house: 'energetic', edm: 'energetic', techno: 'dark',
  synthwave: 'dreamy', ambient: 'dreamy', ballad: 'romantic', cinematic: 'epic', blues: 'sad', rnb: 'romantic', reggae: 'chill',
  gospel: 'happy', disco: 'happy', funk: 'energetic', jazz: 'chill', country: 'happy', folk: 'chill', classical: 'romantic',
};

const GENRE_FOR_MOOD: Record<Mood, Genre> = {
  happy: 'pop', sad: 'ballad', dark: 'cinematic', chill: 'lofi', energetic: 'rock', epic: 'cinematic', romantic: 'ballad',
  mysterious: 'cinematic', dreamy: 'ambient', angry: 'metal',
};

const NOTE = /\b([A-Ga-g])([#♯b♭]?)(-?\d)?\b/;
const LETTER: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };

/** A small, stable hash, so the same description always makes the same song. */
export function hashText(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function pick<T>(list: [T, RegExp][], text: string): T | undefined {
  return list.find(([, re]) => re.test(text))?.[0];
}

function parseKey(text: string): { root: number; mode: 'major' | 'minor' } | undefined {
  const m = /\bin (?:the key of )?([a-g])\s*([#♯b♭]|sharp|flat)?\s*(major|minor|maj|min|m)?\b/i.exec(text) ?? /\bkey(?: of)?:? ([a-g])\s*([#♯b♭]|sharp|flat)?\s*(major|minor|maj|min|m)?\b/i.exec(text);
  if (!m) return undefined;
  const acc = (m[2] ?? '').toLowerCase();
  const root = (LETTER[m[1]!.toLowerCase()]! + (acc === '#' || acc === '♯' || acc === 'sharp' ? 1 : acc === 'b' || acc === '♭' || acc === 'flat' ? -1 : 0) + 12) % 12;
  const q = (m[3] ?? '').toLowerCase();
  return { root, mode: q.startsWith('min') || q === 'm' ? 'minor' : 'major' };
}

function parseSeconds(text: string): number | undefined {
  const min = /(\d+(?:\.\d+)?)\s*(?:min|minutes?|mins?)\b/.exec(text);
  const sec = /(\d+)\s*(?:s|sec|secs|seconds?)\b/.exec(text);
  const bars = /(\d+)\s*bars?\b/.exec(text);
  let s: number | undefined;
  if (min) s = Number(min[1]) * 60 + (sec ? Number(sec[1]) : 0);
  else if (sec) s = Number(sec[1]);
  if (s !== undefined) return Math.max(10, Math.min(600, s));
  if (bars) return -Math.max(2, Math.min(256, Number(bars[1])));
  if (/\bshort\b|\bquick\b|\bjingle\b|\bintro\b|\bloop\b/.test(text)) return 40;
  if (/\blong\b|\bfull song\b|\bextended\b/.test(text)) return 210;
  return undefined;
}

/** "melody C D E G" / "notes: E4 D4 C4" / "starts with C E G": notes as MIDI pitches, a quarter note each. */
function parseMelody(original: string): { pitch: number; beats: number }[] {
  const m = /(?:melody|notes?|tune|starts? with|goes)\s*(?:like|of|is|:)?\s*((?:[A-Ga-g][#♯b♭]?-?\d?(?:\s*[,\s-]\s*|$)){3,})/.exec(original);
  if (!m) return [];
  const out: { pitch: number; beats: number }[] = [];
  let last = 64;
  for (const tok of m[1]!.split(/[\s,-]+/).filter(Boolean)) {
    const n = NOTE.exec(tok);
    if (!n) continue;
    const pc = (LETTER[n[1]!.toLowerCase()]! + (n[2] === '#' || n[2] === '♯' ? 1 : n[2] === 'b' || n[2] === '♭' ? -1 : 0) + 12) % 12;
    let pitch: number;
    if (n[3] !== undefined) pitch = (Number(n[3]) + 1) * 12 + pc;
    else {
      // Without octaves, each note goes to the nearest one after the last.
      pitch = last - 6 + ((pc - (last - 6)) % 12 + 12) % 12;
      while (pitch < 57) pitch += 12;
      while (pitch > 81) pitch -= 12;
    }
    out.push({ pitch, beats: 1 });
    last = pitch;
  }
  return out.slice(0, 32);
}

const NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const LABEL: Record<Genre, string> = {
  pop: 'Pop', rock: 'Rock', metal: 'Metal', punk: 'Punk', indie: 'Indie', hiphop: 'Hip Hop', trap: 'Trap', lofi: 'Lo-fi',
  house: 'House', edm: 'EDM', techno: 'Techno', synthwave: 'Synthwave', jazz: 'Jazz', blues: 'Blues', funk: 'Funk',
  disco: 'Disco', rnb: 'R&B', reggae: 'Reggae', country: 'Country', folk: 'Folk', ballad: 'Ballad', cinematic: 'Cinematic',
  ambient: 'Ambient', classical: 'Classical', latin: 'Latin', gospel: 'Gospel',
};
export const genreLabel = (g: Genre): string => LABEL[g];
export const keyLabel = (k: SongSpec['key']): string => `${NAMES[k.root]} ${k.mode}`;

/** Reads a description. `variation` changes the choices the description leaves open ("Try Another"). */
export function describeSong(original: string, variation = 0): SongSpec {
  const text = ` ${original.toLowerCase().replace(/[“”"']/g, '')} `;
  const seed = hashText(text) + variation * 7919;
  const rand = mulberry32(seed);
  const understood: string[] = [];

  let mood = pick(MOODS, text);
  let genre = pick(GENRES, text);
  if (!genre) genre = mood ? GENRE_FOR_MOOD[mood] : 'pop';
  if (!mood) mood = MOOD_FOR_GENRE[genre] ?? 'happy';

  const bpm = /(\d{2,3})\s*(?:bpm|beats per minute)\b/.exec(text) ?? /\bat (\d{2,3})\b/.exec(text) ?? /\btempo (?:of )?(\d{2,3})\b/.exec(text);
  const info = GENRE_INFO[genre];
  let tempo: number;
  if (bpm) tempo = Math.max(40, Math.min(220, Number(bpm[1])));
  else {
    const [lo, hi] = info.tempo;
    let t = lo + rand() * (hi - lo);
    if (/\bslow\b|\bcalm\b|\bsleep/.test(text)) t = lo * 0.92;
    if (/\bfast\b|\bupbeat\b|\benerget/.test(text)) t = hi * 1.04;
    tempo = Math.round(t);
  }

  let key = parseKey(original);
  if (!key) {
    const minor = mood === 'sad' || mood === 'dark' || mood === 'mysterious' || mood === 'angry' ? true : mood === 'happy' ? false : rand() < info.minorBias;
    const roots = minor ? [9, 4, 2, 7, 0, 5, 11] : [0, 7, 2, 5, 9, 4, 10];
    key = { root: roots[Math.floor(rand() * 4)]!, mode: minor ? 'minor' : 'major' };
  }
  const timeSignature = /\bwaltz\b|\b3\/4\b|\bthree four\b|\bminuet\b/.test(text) ? { numerator: 3, denominator: 4 } : /\b6\/8\b/.test(text) ? { numerator: 6, denominator: 8 } : { numerator: 4, denominator: 4 };

  const parsedSeconds = parseSeconds(text);
  const barSeconds = (60 / tempo) * timeSignature.numerator * (4 / timeSignature.denominator);
  const seconds = parsedSeconds === undefined ? info.seconds : parsedSeconds < 0 ? -parsedSeconds * barSeconds : parsedSeconds;

  const instruments: Instrument[] = [];
  for (const [inst, re] of INSTRUMENTS) {
    if (!re.test(text)) continue;
    // "acoustic guitar" is matched by both guitar patterns; keep one.
    if (inst === 'acoustic-guitar' && instruments.includes('electric-guitar') && !/\bacoustic\b/.test(text)) continue;
    if (inst === 'piano' && instruments.includes('epiano') && !/\b(?<!electric )piano\b/.test(text.replace(/electric piano/g, ''))) continue;
    if (inst === 'strings' && (instruments.includes('violin') || instruments.includes('cello')) && !/\bstrings?\b|\borchestra\b/.test(text)) continue;
    instruments.push(inst);
  }
  const only = /\b(just|only|solo|alone)\b/.test(text) && instruments.length > 0;
  const noDrums = /\bno (drums|beat|percussion)\b|\bwithout (drums|a beat|percussion)\b|\bdrumless\b/.test(text);
  const drumsWanted = instruments.includes('drums');
  const drums = !noDrums && (drumsWanted || (!only && !['ambient', 'classical'].includes(genre) && !(genre === 'cinematic' && mood !== 'epic' && mood !== 'angry')));

  const busy = /\bsimple\b|\bminimal\b|\bsparse\b|\beasy\b|\bgentle\b/.test(text) ? -0.6 : /\bbusy\b|\bcomplex\b|\bintricate\b|\bwild\b|\bcrazy\b/.test(text) ? 0.6 : 0;
  const melody = parseMelody(original);

  understood.push(`${genreLabel(genre)}, ${mood}`, `${tempo} BPM`, keyLabel(key));
  if (timeSignature.numerator !== 4) understood.push(`${timeSignature.numerator}/${timeSignature.denominator}`);
  understood.push(`about ${seconds >= 60 ? `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, '0')} min` : `${Math.round(seconds)} s`}`);
  if (melody.length) understood.push(`your melody (${melody.length} notes)`);
  if (!drums) understood.push('no drums');

  const words = original.replace(/\b\d{2,3}\s*bpm\b/gi, '').match(/[A-Za-z']+/g) ?? [];
  const stop = new Set(['a', 'an', 'the', 'with', 'and', 'in', 'at', 'of', 'song', 'track', 'tune', 'make', 'me', 'some', 'kind', 'like', 'that', 'is', 'for', 'to', 'it', 'please', 'want', 'i', 'my', 'bpm', 'minor', 'major', 'key', 'minute', 'minutes', 'seconds']);
  const title = words.filter((w) => !stop.has(w.toLowerCase())).slice(0, 4).map((w) => w[0]!.toUpperCase() + w.slice(1).toLowerCase()).join(' ') || `${genreLabel(genre)} Sketch`;

  return { text: original, genre, mood, tempo, key, timeSignature, seconds, instruments, only, drums, melody, busy, title, understood };
}

/** A seeded random number generator (0 to 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
