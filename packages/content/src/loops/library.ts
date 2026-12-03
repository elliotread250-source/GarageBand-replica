import { findDrummer } from '../drummer/drummers';
import { generateDrummer } from '../drummer/generate';
import { patchId } from '../patches/build';
import { findPatch } from '../patches/library';
import { type LoopNote, type Recipe, type Role, type Scale, compose } from './compose';

/**
 * The loop library (spec 15): more than 3,000 original loops, generated from recipes so the installer carries no
 * audio. Green loops are MIDI on a software instrument, blue loops are the same parts rendered to audio when they
 * are added, yellow loops are drummer regions. Every loop has instrument, genre and descriptor keywords, a key and
 * scale (or none for drums), a length and an original tempo.
 */

export const LOOP_INSTRUMENTS = ['All Drums', 'Kits', 'Beats', 'Percussion', 'Shaker', 'Tambourine', 'Bass', 'Guitars', 'Piano', 'Elec Piano', 'Organ', 'Clav', 'Synths', 'Strings', 'Horn', 'Woodwind', 'Mallets', 'Bells', 'Vocals', 'Textures', 'FX'] as const;
export const LOOP_GENRES = ['Rock/Blues', 'Electronic', 'Hip Hop', 'Urban', 'Jazz', 'Country/Folk', 'Orchestral', 'World', 'Cinematic', 'Experimental', 'Other Genre'] as const;
/** Descriptor pairs, shown side by side in the Loop Browser. */
export const LOOP_DESCRIPTORS = [['Single', 'Ensemble'], ['Clean', 'Distorted'], ['Acoustic', 'Electric'], ['Relaxed', 'Intense'], ['Cheerful', 'Dark'], ['Dry', 'Processed'], ['Grooving', 'Arrhythmic'], ['Melodic', 'Dissonant'], ['Part', 'Fill']] as const;
export const DRUM_INSTRUMENTS = ['Kits', 'Beats', 'Percussion', 'Shaker', 'Tambourine'] as const;

export type LoopInstrument = (typeof LOOP_INSTRUMENTS)[number];
export type LoopGenre = (typeof LOOP_GENRES)[number];
export type LoopDescriptor = (typeof LOOP_DESCRIPTORS)[number][number];
export type LoopKind = 'midi' | 'audio' | 'drummer';

export interface LoopDef {
  id: string;
  name: string;
  /** Sound pack the loop ships in (packs can be removed and installed again). */
  pack: string;
  kind: LoopKind;
  instrument: LoopInstrument;
  genre: LoopGenre;
  descriptors: LoopDescriptor[];
  /** Pitch class of the loop's key, or null for drums and untuned sounds. */
  key: number | null;
  scale: Scale | 'neither';
  beats: number;
  tempo: number;
  /** Instrument patch (green and blue loops) or kit patch (drum loops). */
  patchId: string;
  recipe?: Recipe;
  drummer?: { id: string; settings: Record<string, number | string | boolean>; seed: number };
  /** Notes written out (the user's own loops); generated loops have a recipe or a drummer instead. */
  notes?: LoopNote[];
  /** Track volume a new track for this loop starts at: chords on instruments that ignore velocity (organs, choirs) play quieter. */
  volumeDb?: number;
}

// ---------------------------------------------------------------- families

type Ref = readonly [path: string, name: string];
const P = (path: string, ...names: string[]): Ref[] => names.map((n) => [path, n] as const);
const SB = 'Synthesizer/Bass';
const SL = 'Synthesizer/Lead';
const SP = 'Synthesizer/Pad';
const SPL = 'Synthesizer/Plucked';
const SBELL = 'Synthesizer/Bell';
const SFX = 'Synthesizer/FX';
const SCAPE = 'Synthesizer/Soundscape';
const SRH = 'Synthesizer/Rhythmic';
const SCL = 'Synthesizer/Classics';
const SSB = 'Synthesizer/Strings and Brass';

interface Family {
  instrument: LoopInstrument;
  role: Role;
  count: number;
  patches: Ref[];
  kind?: LoopKind;
  octave?: number;
  beats?: readonly number[];
  sevenths?: boolean;
  energy?: [number, number];
  distorted?: boolean;
  dissonant?: boolean;
  /** Descriptors that always apply. */
  tags?: LoopDescriptor[];
}
interface DrumFamily {
  instrument: (typeof DRUM_INSTRUMENTS)[number];
  count: number;
  drummers: string[];
  /** Settings every loop of the family uses (percussion-only loops switch the kit sections off). */
  settings?: Record<string, number | string | boolean>;
  percPieces?: string[];
}
interface Genre {
  genre: LoopGenre;
  pack: string;
  tempo: [number, number];
  minor: number;
  adjectives: string[];
  families: Family[];
  drums: DrumFamily[];
}

const PERC_ONLY = { kickSnare: false, cymbals: false, perc: true };

const GENRES: Genre[] = [
  {
    genre: 'Electronic', pack: 'Electronic Essentials', tempo: [118, 132], minor: 0.65,
    adjectives: ['Neon', 'Circuit', 'Midnight', 'Voltage', 'Prism', 'Orbit', 'Static', 'Chrome', 'Laser', 'Hyperlight', 'Pulse', 'Afterglow'],
    families: [
      { instrument: 'Bass', role: 'bass', count: 60, octave: 2, patches: P(SB, 'Sub Bass', 'Analog Saw Bass', 'Acid Bass', 'Reese Bass', 'House Organ Bass', 'Deep House Pluck Bass', 'Tech Stab Bass', 'Electro Bass', 'Synthwave Bass', 'Disco Octave Bass', 'Wavetable Bass', 'Pulse Width Bass') },
      { instrument: 'Synths', role: 'stabs', count: 50, octave: 4, patches: [...P(SCL, 'House Keys', 'Classic Poly Synth', 'Fat Poly'), ...P(SRH, 'Sidechain Chords', 'Rhythm Chords'), ...P(SPL, 'Chord Pluck', 'Deep House Pluck')] },
      { instrument: 'Synths', role: 'arp', count: 60, octave: 4, patches: [...P(SPL, 'Analog Pluck', 'Trance Pluck', 'Future Pluck', 'Delay Pluck', 'Wavetable Pluck'), ...P(SL, 'Square Lead', 'Chiptune Lead'), ...P(SRH, 'Filter Sequence', 'Eighth-Note Pulse')] },
      { instrument: 'Synths', role: 'melody', count: 45, octave: 5, patches: P(SL, 'Classic Saw Lead', 'Detuned Super Saw Lead', 'Trance Lead', 'Big Room Lead', 'Future Bass Lead', 'Retro Wave Lead', 'Dream Lead') },
      { instrument: 'Synths', role: 'pad', count: 45, octave: 4, beats: [16, 32], energy: [0.3, 0.6], patches: P(SP, 'Warm Analog Pad', 'Lush Chorus Pad', 'Detuned Saw Pad', 'Night Drive Pad', 'Trance Gate Pad', 'Vintage Poly Pad', '80s Soft Pad', 'Dream Pad') },
      { instrument: 'Bells', role: 'bells', count: 25, octave: 5, patches: P(SBELL, 'FM Bell', 'Glass Bell', 'Crystal Bells', 'Digital Chime', 'Ice Bell') },
      { instrument: 'Vocals', role: 'stabs', count: 25, octave: 4, kind: 'audio', tags: ['Processed'], patches: [...P(SP, 'Ooh Voices Pad', 'Aah Voices Pad', 'Choir Pad'), ...P(SRH, 'Chopped Voices'), ...P(SL, 'Vocal Formant Lead')] },
      { instrument: 'Textures', role: 'pad', count: 30, octave: 4, kind: 'audio', beats: [16, 32], energy: [0.3, 0.5], patches: P(SCAPE, 'Deep Space', 'Radio Static Dreams', 'Solar Flare', 'Aurora', 'Glass Rain', 'Morning Mist') },
      { instrument: 'FX', role: 'fx', count: 25, octave: 4, kind: 'audio', beats: [8, 16], patches: P(SFX, 'Riser', 'Downlifter', 'Noise Sweep', 'Laser Zap', 'Glitch Burst') },
    ],
    drums: [
      { instrument: 'Beats', count: 90, drummers: ['nova', 'kai', 'lux', 'zed', 'ember'] },
      { instrument: 'Percussion', count: 20, drummers: ['nova', 'kai'], settings: PERC_ONLY, percPieces: ['clap', 'cowbell', 'conga'] },
      { instrument: 'Shaker', count: 12, drummers: ['nova', 'lux'], settings: PERC_ONLY, percPieces: ['shaker'] },
    ],
  },
  {
    genre: 'Hip Hop', pack: 'Hip Hop Pack', tempo: [80, 98], minor: 0.75,
    adjectives: ['Boulevard', 'Concrete', 'Smoke', 'Vinyl', 'Late Night', 'Crown', 'Corner', 'Gold Chain', 'Rooftop', 'Basement', 'Metro', 'Dusty'],
    families: [
      { instrument: 'Bass', role: 'bass', count: 50, octave: 1, patches: P(SB, '808 Sub', 'Trap Glide 808', 'Distorted 808', 'Deep Round Bass', 'Lo-Fi Bass', 'Funk Synth Bass') },
      { instrument: 'Elec Piano', role: 'chords', count: 45, octave: 4, sevenths: true, energy: [0.4, 0.7], patches: P('Electric Piano', 'Classic Electric Piano', 'Suitcase Tremolo', 'Mellow Late Night', 'Lo-Fi Keys', 'Reed Classic') },
      { instrument: 'Piano', role: 'chords', count: 35, octave: 4, sevenths: true, energy: [0.4, 0.7], patches: P('Piano', 'Lo-Fi Tape Piano', 'Felt Piano', 'Upright Piano', 'Mellow Grand') },
      { instrument: 'Bells', role: 'bells', count: 25, octave: 5, patches: [...P(SBELL, 'Music Box Synth', 'Toy Bell', 'Bell Pad'), ...P('Harpsichord and Keyboard Oddities', 'Music Box', 'Celesta')] },
      { instrument: 'Strings', role: 'stabs', count: 20, octave: 4, patches: P('Orchestral', 'Staccato Strings', 'Pizzicato Strings', 'String Ensemble') },
      { instrument: 'Synths', role: 'melody', count: 25, octave: 5, patches: P(SL, 'West Coast Lead', 'Soft Sine Lead', 'Portamento Square', 'Whistle Lead') },
      { instrument: 'Synths', role: 'pad', count: 20, octave: 4, beats: [16, 32], energy: [0.3, 0.5], patches: P(SP, 'Dark Pad', 'Tape Pad', 'Hollow Pad', 'Breathy Pad') },
      { instrument: 'Vocals', role: 'pad', count: 20, octave: 4, kind: 'audio', energy: [0.3, 0.6], tags: ['Processed'], patches: P(SP, 'Ooh Voices Pad', 'Aah Voices Pad') },
      { instrument: 'FX', role: 'fx', count: 15, octave: 3, kind: 'audio', beats: [8], patches: P(SFX, 'Vinyl Stop', 'Tape Rewind', 'Sub Drop') },
    ],
    drums: [
      { instrument: 'Beats', count: 100, drummers: ['tariq', 'jada', 'milo'] },
      { instrument: 'Percussion', count: 15, drummers: ['tariq', 'milo'], settings: PERC_ONLY, percPieces: ['clap', 'cowbell'] },
      { instrument: 'Shaker', count: 10, drummers: ['milo'], settings: PERC_ONLY, percPieces: ['shaker'] },
    ],
  },
  {
    genre: 'Urban', pack: 'Soul and R&B Pack', tempo: [70, 104], minor: 0.5,
    adjectives: ['Velvet', 'Silk', 'Honey', 'Satin', 'Moonlit', 'Smooth', 'Sunday', 'Uptown', 'Candle', 'Amber', 'Cashmere', 'Slow Burn'],
    families: [
      { instrument: 'Bass', role: 'bass', count: 40, octave: 2, patches: [...P('Bass', 'Fingerstyle Electric Bass', 'Modern Active Bass', 'Muted Electric Bass', 'Slap Bass', 'Fretless Bass'), ...P(SB, 'Funk Synth Bass', 'Rubber Bass')] },
      { instrument: 'Elec Piano', role: 'chords', count: 45, octave: 4, sevenths: true, patches: P('Electric Piano', 'Classic Electric Piano', 'Chorus Tine', 'Phased Tine', 'Reed Tremolo Soul', 'Electric Grand', 'FM Ballad Keys') },
      { instrument: 'Organ', role: 'chords', count: 25, octave: 4, sevenths: true, patches: P('Organ', 'Gospel Organ', 'Soul Organ', 'Ballad Organ', 'Jazz Organ') },
      { instrument: 'Clav', role: 'riff', count: 20, octave: 3, patches: P('Clav', 'Classic Clav', 'Funky Wah Clav', 'Muted Clav', 'Phaser Clav') },
      { instrument: 'Strings', role: 'pad', count: 20, octave: 4, beats: [16, 32], energy: [0.3, 0.6], patches: P('Orchestral', 'String Ensemble', 'Chamber Strings', 'Violins 1') },
      { instrument: 'Horn', role: 'stabs', count: 25, octave: 4, patches: P('Studio Horns', 'Funk Horn Stabs', 'Pop Horn Section', 'Studio Horn Section') },
      { instrument: 'Woodwind', role: 'melody', count: 20, octave: 4, kind: 'audio', patches: P('Woodwind and Solo Reeds', 'Alto Sax', 'Tenor Sax', 'Soprano Sax') },
      { instrument: 'Guitars', role: 'strum', count: 25, octave: 3, kind: 'audio', patches: P('Guitar', 'Clean Electric Guitar', 'Chorus Clean Electric', 'Funk Electric', 'Warm Jazz Guitar') },
      { instrument: 'Vocals', role: 'pad', count: 15, octave: 4, kind: 'audio', energy: [0.3, 0.6], patches: P('Orchestral', 'Mixed Choir Aahs', 'Choir Oohs') },
    ],
    drums: [
      { instrument: 'Kits', count: 60, drummers: ['desmond', 'lyle', 'corinne', 'vic', 'winston'] },
      { instrument: 'Tambourine', count: 15, drummers: ['corinne', 'lyle'], settings: { ...PERC_ONLY }, percPieces: ['tambourine'] },
      { instrument: 'Percussion', count: 15, drummers: ['desmond', 'vic'], settings: PERC_ONLY, percPieces: ['clap', 'conga'] },
    ],
  },
  {
    genre: 'Rock/Blues', pack: 'Rock and Blues Pack', tempo: [96, 148], minor: 0.4,
    adjectives: ['Highway', 'Thunder', 'Garage', 'Amp', 'Rusty', 'Gravel', 'Diesel', 'Juke Joint', 'Crossroads', 'Overdrive', 'Stomp', 'Muscle Car'],
    families: [
      { instrument: 'Bass', role: 'bass', count: 45, octave: 2, patches: P('Bass', 'Picked Electric Bass', 'Rock Bass', 'Fingerstyle Electric Bass', 'Vintage Hollow Bass', 'Fuzz Bass') },
      { instrument: 'Guitars', role: 'riff', count: 50, octave: 3, kind: 'audio', distorted: true, energy: [0.7, 1], patches: P('Guitar', 'Crunch Electric', 'Hard Rock Guitar', 'Lead Distortion Guitar', 'Muted Electric Guitar') },
      { instrument: 'Guitars', role: 'strum', count: 35, octave: 3, kind: 'audio', patches: P('Guitar', 'Steel-String Acoustic', 'Strummed Acoustic', 'Twelve-String Acoustic', 'Clean Electric Guitar', 'Tremolo Electric') },
      { instrument: 'Guitars', role: 'melody', count: 20, octave: 4, kind: 'audio', distorted: true, patches: P('Guitar', 'Lead Distortion Guitar', 'Slide Guitar', 'Crunch Electric') },
      { instrument: 'Organ', role: 'chords', count: 30, octave: 4, patches: P('Organ', 'Classic Rock Organ', 'Blues Organ', 'Dirty Overdriven Organ', 'Full Drawbars', 'Combo Organ Bright') },
      { instrument: 'Piano', role: 'chords', count: 30, octave: 4, patches: P('Piano', 'Bright Pop Grand', 'Honky-Tonk Piano', 'Saloon Upright', 'Piano on a Stage') },
      { instrument: 'Woodwind', role: 'melody', count: 12, octave: 4, kind: 'audio', patches: P('Woodwind and Solo Reeds', 'Blues Harp', 'Harmonica') },
    ],
    drums: [
      { instrument: 'Kits', count: 110, drummers: ['rowan', 'dmitri', 'wes', 'marta', 'thorsten', 'cass', 'ines', 'felix', 'hollis', 'pia', 'abe'] },
      { instrument: 'Tambourine', count: 15, drummers: ['rowan', 'wes'], settings: PERC_ONLY, percPieces: ['tambourine'] },
      { instrument: 'Shaker', count: 12, drummers: ['pia', 'ines'], settings: PERC_ONLY, percPieces: ['shaker'] },
    ],
  },
  {
    genre: 'Jazz', pack: 'Jazz Pack', tempo: [92, 160], minor: 0.45,
    adjectives: ['Blue Note', 'Smoky', 'Uptown', 'Bebop', 'Late Set', 'Brass Rail', 'Velvet Room', 'Cool', 'Swing Street', 'Midnight', 'Basement Club', 'Satin'],
    families: [
      { instrument: 'Bass', role: 'walking', count: 45, octave: 2, patches: P('Bass', 'Upright Jazz Bass', 'Fretless Bass', 'Acoustic Bass Guitar') },
      { instrument: 'Piano', role: 'chords', count: 45, octave: 4, sevenths: true, patches: P('Piano', 'Jazz Grand', 'Studio Grand', 'Mellow Grand') },
      { instrument: 'Elec Piano', role: 'chords', count: 25, octave: 4, sevenths: true, patches: P('Electric Piano', 'Mellow Late Night', 'Classic Electric Piano', 'Suitcase Tremolo') },
      { instrument: 'Mallets', role: 'melody', count: 20, octave: 5, patches: P('Mallet', 'Vibraphone', 'Marimba') },
      { instrument: 'Woodwind', role: 'melody', count: 30, octave: 4, kind: 'audio', patches: P('Woodwind and Solo Reeds', 'Tenor Sax', 'Alto Sax', 'Soprano Sax', 'Baritone Sax') },
      { instrument: 'Horn', role: 'melody', count: 20, octave: 4, kind: 'audio', patches: P('Orchestral', 'Trumpet', 'Muted Trumpet', 'Trombone') },
      { instrument: 'Guitars', role: 'chords', count: 25, octave: 3, sevenths: true, kind: 'audio', patches: P('Guitar', 'Warm Jazz Guitar', 'Nylon Classical Guitar') },
      { instrument: 'Organ', role: 'chords', count: 15, octave: 4, sevenths: true, patches: P('Organ', 'Jazz Organ', 'Soul Organ') },
    ],
    drums: [
      { instrument: 'Kits', count: 50, drummers: ['sol', 'grace'], settings: { swing: 0.45, swingGrid: '8' } },
      { instrument: 'Percussion', count: 12, drummers: ['sol'], settings: { ...PERC_ONLY, swing: 0.45, swingGrid: '8' }, percPieces: ['conga', 'shaker'] },
    ],
  },
  {
    genre: 'Country/Folk', pack: 'Country and Folk Pack', tempo: [84, 132], minor: 0.25,
    adjectives: ['Prairie', 'Front Porch', 'Back Road', 'Whiskey', 'Harvest', 'Bluegrass', 'Campfire', 'Old Mill', 'Tumbleweed', 'Sunset', 'Hayride', 'Riverbank'],
    families: [
      { instrument: 'Bass', role: 'bass', count: 35, octave: 2, patches: P('Bass', 'Fingerstyle Electric Bass', 'Upright Jazz Bass', 'Acoustic Bass Guitar', 'Vintage Hollow Bass') },
      { instrument: 'Guitars', role: 'strum', count: 50, octave: 3, kind: 'audio', patches: P('Guitar', 'Steel-String Acoustic', 'Strummed Acoustic', 'Twelve-String Acoustic', 'Nylon Classical Guitar') },
      { instrument: 'Guitars', role: 'arp', count: 25, octave: 3, kind: 'audio', patches: [...P('World', 'Five-String Banjo', 'Mandolin', 'Ukulele'), ...P('Guitar', 'Steel-String Acoustic')] },
      { instrument: 'Strings', role: 'melody', count: 25, octave: 5, kind: 'audio', patches: [...P('World', 'Celtic Fiddle'), ...P('Orchestral', 'Solo Violin')] },
      { instrument: 'Guitars', role: 'melody', count: 15, octave: 4, kind: 'audio', patches: P('Guitar', 'Pedal Steel', 'Resonator Guitar', 'Slide Guitar') },
      { instrument: 'Piano', role: 'chords', count: 20, octave: 4, patches: P('Piano', 'Upright Piano', 'Honky-Tonk Piano', 'Saloon Upright') },
      { instrument: 'Woodwind', role: 'melody', count: 12, octave: 4, kind: 'audio', patches: [...P('Woodwind and Solo Reeds', 'Harmonica', 'Accordion'), ...P('World', 'Tin Whistle')] },
    ],
    drums: [
      { instrument: 'Kits', count: 55, drummers: ['dale', 'mae', 'grace', 'otis'] },
      { instrument: 'Shaker', count: 15, drummers: ['mae', 'grace'], settings: PERC_ONLY, percPieces: ['shaker'] },
      { instrument: 'Tambourine', count: 12, drummers: ['dale', 'mae'], settings: PERC_ONLY, percPieces: ['tambourine'] },
    ],
  },
  {
    genre: 'Orchestral', pack: 'Orchestral Pack', tempo: [70, 126], minor: 0.5,
    adjectives: ['Majestic', 'Royal', 'Pastoral', 'Grand Hall', 'Overture', 'Sonata', 'Nocturne', 'Waltz', 'Requiem', 'Crown', 'Allegro', 'Adagio'],
    families: [
      { instrument: 'Strings', role: 'pad', count: 40, octave: 4, beats: [16, 32], energy: [0.3, 0.7], patches: P('Orchestral', 'String Ensemble', 'Violins 1', 'Violas', 'Cellos', 'Chamber Strings', 'Tremolo Strings') },
      { instrument: 'Strings', role: 'arp', count: 35, octave: 4, patches: P('Orchestral', 'Pizzicato Strings', 'Staccato Strings', 'Violins 2') },
      { instrument: 'Strings', role: 'bass', count: 20, octave: 2, patches: P('Orchestral', 'Cellos', 'Double Basses') },
      { instrument: 'Horn', role: 'stabs', count: 25, octave: 4, patches: P('Orchestral', 'Full Brass Section', 'French Horn Section', 'Trumpet Section', 'Trombone Section') },
      { instrument: 'Horn', role: 'melody', count: 20, octave: 4, patches: P('Orchestral', 'French Horn', 'Trumpet', 'Tuba') },
      { instrument: 'Woodwind', role: 'melody', count: 30, octave: 5, patches: P('Orchestral', 'Flute', 'Oboe', 'Clarinet', 'Bassoon', 'Piccolo', 'Woodwind Ensemble') },
      { instrument: 'Strings', role: 'arp', count: 20, octave: 4, patches: P('Orchestral', 'Harp', 'Glissando Harp') },
      { instrument: 'Vocals', role: 'pad', count: 20, octave: 4, energy: [0.3, 0.6], patches: P('Orchestral', 'Mixed Choir Aahs', 'Choir Oohs', 'Boys Choir') },
      { instrument: 'Mallets', role: 'bells', count: 20, octave: 5, patches: P('Mallet', 'Glockenspiel', 'Celesta', 'Tubular Bells', 'Crotales') },
    ],
    drums: [
      { instrument: 'Percussion', count: 25, drummers: ['marisol', 'kofi'], settings: { ...PERC_ONLY, kickSnare: true }, percPieces: ['tambourine', 'cowbell'] },
    ],
  },
  {
    genre: 'World', pack: 'World Music Pack', tempo: [80, 130], minor: 0.55,
    adjectives: ['Silk Road', 'Monsoon', 'Desert', 'Island', 'Mountain', 'Lantern', 'Caravan', 'Spice', 'Harbor', 'Temple', 'Savanna', 'Andes'],
    families: [
      { instrument: 'Guitars', role: 'arp', count: 30, octave: 4, patches: P('World', 'Koto', 'Bright Koto', 'Shamisen', 'Pipa', 'Guzheng') },
      { instrument: 'Guitars', role: 'melody', count: 35, octave: 4, patches: P('World', 'Sitar', 'Oud', 'Saz', 'Bouzouki', 'Kora', 'Ngoni', 'Charango') },
      { instrument: 'Mallets', role: 'arp', count: 25, octave: 4, patches: [...P('Mallet', 'Kalimba', 'Balafon', 'Steel Drums', 'Marimba'), ...P('World', 'Mbira', 'Tenor Steel Pan')] },
      { instrument: 'Woodwind', role: 'melody', count: 30, octave: 5, patches: P('World', 'Pan Flute', 'Shakuhachi', 'Bansuri', 'Dizi', 'Ney', 'Duduk', 'Quena', 'Tin Whistle') },
      { instrument: 'Strings', role: 'melody', count: 20, octave: 4, patches: P('World', 'Erhu', 'Sarangi', 'Celtic Fiddle', 'Hurdy-Gurdy') },
      { instrument: 'Woodwind', role: 'chords', count: 20, octave: 4, patches: P('World', 'Musette Accordion', 'Bandoneon', 'Harmonium') },
      { instrument: 'Bells', role: 'bells', count: 20, octave: 4, patches: P('World', 'Gamelan Metallophone', 'Bonang', 'Temple Bells') },
      { instrument: 'Bass', role: 'bass', count: 20, octave: 2, patches: P('Bass', 'Acoustic Bass Guitar', 'Upright Jazz Bass', 'Fretless Bass') },
      { instrument: 'Percussion', role: 'perc', count: 20, octave: 3, patches: P('World', 'Tabla Tones', 'Djembe Tones', 'Darbuka Tones', 'Frame Drum Tones', 'Udu', 'Log Drum') },
    ],
    drums: [
      { instrument: 'Percussion', count: 60, drummers: ['marisol', 'kofi'] },
      { instrument: 'Shaker', count: 12, drummers: ['marisol', 'kofi'], settings: { kickSnare: false, cymbals: true, perc: false } },
    ],
  },
  {
    genre: 'Cinematic', pack: 'Cinematic Pack', tempo: [72, 140], minor: 0.8,
    adjectives: ['Epic', 'Shadow', 'Horizon', 'Titan', 'Eclipse', 'Odyssey', 'Fallen', 'Rising', 'Frontier', 'Vanguard', 'Storm', 'Monolith'],
    families: [
      { instrument: 'Strings', role: 'arp', count: 35, octave: 3, energy: [0.7, 1], patches: [...P('Orchestral', 'Staccato Strings', 'Cellos'), ...P('Cinematic', 'Hybrid Low Strings'), ...P('Arpeggiator', 'Cinematic Ostinato Strings')] },
      { instrument: 'Strings', role: 'pad', count: 25, octave: 4, beats: [16, 32], patches: P('Cinematic', 'Epic Strings Ensemble', 'Tension Strings') },
      { instrument: 'Horn', role: 'stabs', count: 25, octave: 3, energy: [0.8, 1], distorted: true, patches: P('Cinematic', 'Braam Brass', 'Heroic Horns') },
      { instrument: 'Vocals', role: 'pad', count: 20, octave: 3, patches: P('Cinematic', 'Choir of Doom') },
      { instrument: 'Synths', role: 'pad', count: 25, octave: 3, beats: [16, 32], energy: [0.4, 0.7], patches: [...P('Cinematic', 'Dark Drone', 'Dystopian Pad', 'Ethereal Shimmer'), ...P(SP, 'Cinematic Pad')] },
      { instrument: 'Synths', role: 'arp', count: 25, octave: 3, patches: P('Cinematic', 'Pulsing Ostinato', 'Ticking Clock Pulse') },
      { instrument: 'FX', role: 'fx', count: 30, octave: 3, kind: 'audio', beats: [8, 16], patches: [...P('Cinematic', 'Cinematic Riser', 'Impact Boom', 'Sub Drop', 'Trailer Hit'), ...P(SFX, 'Riser', 'Downlifter')] },
      { instrument: 'Piano', role: 'melody', count: 20, octave: 4, energy: [0.3, 0.6], patches: P('Piano', 'Felt Piano', 'Grand Piano and Strings', 'Classical Hall Grand') },
      { instrument: 'Percussion', role: 'perc', count: 25, octave: 3, patches: [...P('Cinematic', 'Epic Taiko'), ...P('Percussion', 'Taiko Drums', 'Taiko Ensemble'), ...P('Orchestral', 'Timpani')] },
    ],
    drums: [
      { instrument: 'Beats', count: 25, drummers: ['zed', 'ember', 'kai'], settings: { tempoFeel: 'half' } },
    ],
  },
  {
    genre: 'Experimental', pack: 'Experimental Pack', tempo: [70, 150], minor: 0.7,
    adjectives: ['Fractal', 'Quantum', 'Void', 'Glitch', 'Spectral', 'Modular', 'Feedback', 'Entropy', 'Signal', 'Drift', 'Particle', 'Noise Floor'],
    families: [
      { instrument: 'Textures', role: 'pad', count: 40, octave: 3, kind: 'audio', beats: [16, 32], dissonant: true, energy: [0.3, 0.6], patches: P(SCAPE, 'Alien Jungle', 'Machine Room', 'Dark Matter', 'Metallic Forest', 'Haunted Hall', 'Time Stretch Texture', 'Sub Rumble', 'Whispers') },
      { instrument: 'FX', role: 'fx', count: 30, octave: 4, kind: 'audio', beats: [8, 16], dissonant: true, patches: P(SFX, 'Computer Bleeps', 'Sci-Fi Door', 'Glitch Burst', 'Vocoder Robot', 'Siren', 'Laser Zap', 'Alarm') },
      { instrument: 'Synths', role: 'arp', count: 40, octave: 4, dissonant: true, patches: [...P(SRH, 'Sample-and-Hold Bleeps', 'Random Step Filter', 'Morse Pulse', 'Polyrhythm Bells', 'Clockwork', 'Bouncing Ball'), ...P('Arpeggiator', 'Random Bleep Arp', 'Polyrhythmic Arp')] },
      { instrument: 'Synths', role: 'melody', count: 25, octave: 4, dissonant: true, patches: P(SL, 'Theremin Lead', 'Laser Lead', 'Hollow Lead', 'Dirty Mono Lead', 'Acid Lead') },
      { instrument: 'Bass', role: 'bass', count: 30, octave: 1, distorted: true, patches: P(SB, 'Wobble Bass', 'Growl Bass', 'Neuro Bass', 'Gritty Bit Bass', 'Dubstep Yoi') },
    ],
    drums: [
      { instrument: 'Beats', count: 35, drummers: ['kai', 'zed', 'jada'], settings: { complexity: 0.9 } },
    ],
  },
  {
    genre: 'Other Genre', pack: 'Core Loops', tempo: [90, 128], minor: 0.35,
    adjectives: ['Sunny', 'Paper', 'Lemonade', 'Kite', 'Pixel', 'Bubble', 'Daydream', 'Cartoon', 'Carousel', 'Postcard', 'Picnic', 'Marble'],
    families: [
      { instrument: 'Bells', role: 'bells', count: 25, octave: 5, patches: [...P('Harpsichord and Keyboard Oddities', 'Music Box', 'Toy Piano', 'Celesta'), ...P(SBELL, 'Christmas Bells', 'Toy Bell')] },
      { instrument: 'Piano', role: 'chords', count: 35, octave: 4, patches: P('Piano', 'Concert Grand', 'Bright Pop Grand', 'Studio Grand', 'Grand Piano and Pad') },
      { instrument: 'Piano', role: 'arp', count: 20, octave: 4, patches: P('Piano', 'Concert Grand', 'Felt Piano') },
      { instrument: 'Guitars', role: 'strum', count: 25, octave: 4, kind: 'audio', patches: P('World', 'Ukulele', 'Cuatro', 'Charango') },
      { instrument: 'Synths', role: 'arp', count: 25, octave: 5, patches: [...P(SL, '8-Bit Arpeggio Lead', 'Chiptune Lead'), ...P('Arpeggiator', 'Chip Arp')] },
      { instrument: 'Bass', role: 'bass', count: 25, octave: 2, patches: [...P(SB, 'Square Bass', 'Classic Mono Bass', 'Pluck Bass'), ...P('Bass', 'Fingerstyle Electric Bass')] },
      { instrument: 'Mallets', role: 'melody', count: 20, octave: 5, patches: P('Mallet', 'Xylophone', 'Glockenspiel', 'Marimba', 'Vibraphone') },
      { instrument: 'Strings', role: 'stabs', count: 15, octave: 4, patches: P(SSB, 'Analog Strings', 'Bright Synth Strings') },
      { instrument: 'Horn', role: 'stabs', count: 15, octave: 4, patches: P(SSB, 'Synth Brass Section', 'Stab Brass') },
    ],
    drums: [
      { instrument: 'Beats', count: 20, drummers: ['lux', 'nova'], settings: { complexity: 0.3 } },
      { instrument: 'Kits', count: 30, drummers: ['pia', 'mae', 'otis'] },
    ],
  },
];

// ---------------------------------------------------------------- build

const NOUNS: Partial<Record<LoopInstrument, Partial<Record<Role, string>> & { default: string }>> = {
  Bass: { default: 'Bass', walking: 'Walking Bass' },
  Synths: { default: 'Synth', arp: 'Arpeggio', melody: 'Lead', pad: 'Pad', stabs: 'Stabs' },
  Piano: { default: 'Piano', arp: 'Piano Arpeggio', melody: 'Piano Melody' },
  'Elec Piano': { default: 'Keys' },
  Organ: { default: 'Organ' },
  Clav: { default: 'Clav Riff' },
  Guitars: { default: 'Guitar', strum: 'Strum', riff: 'Riff', arp: 'Picking', melody: 'Guitar Lead' },
  Strings: { default: 'Strings', arp: 'Ostinato', melody: 'Fiddle', bass: 'Low Strings' },
  Horn: { default: 'Horns', stabs: 'Horn Stabs', melody: 'Horn Line' },
  Woodwind: { default: 'Woodwind', chords: 'Squeezebox' },
  Mallets: { default: 'Mallets', arp: 'Mallet Run' },
  Bells: { default: 'Bells' },
  Vocals: { default: 'Voices' },
  Textures: { default: 'Texture' },
  FX: { default: 'FX' },
  Percussion: { default: 'Hand Drums' },
};
const DRUM_NOUN: Record<(typeof DRUM_INSTRUMENTS)[number], string> = { Kits: 'Drums', Beats: 'Beat', Percussion: 'Percussion', Shaker: 'Shaker', Tambourine: 'Tambourine' };
const CHORDAL: ReadonlySet<Role> = new Set(['chords', 'pad', 'stabs', 'strum']);
/** Engines whose level barely follows velocity, so softer chord voices do not make chords quieter. */
const FLAT_VELOCITY: ReadonlySet<string> = new Set(['organ', 'vocal']);
const ACOUSTIC: ReadonlySet<LoopInstrument> = new Set(['Piano', 'Strings', 'Horn', 'Woodwind', 'Mallets', 'Percussion', 'Kits', 'Shaker', 'Tambourine']);

function build(): LoopDef[] {
  const out: LoopDef[] = [];
  const counters = new Map<string, number>();
  const nameFor = (g: Genre, v: number, noun: string) => {
    const adj = g.adjectives[v % g.adjectives.length]!;
    const base = `${adj} ${noun}`;
    const n = (counters.get(base) ?? 0) + 1;
    counters.set(base, n);
    return `${base} ${String(n).padStart(2, '0')}`;
  };
  GENRES.forEach((g, gi) => {
    const tempoAt = (v: number) => g.tempo[0] + ((v * 13 + gi * 5) % (g.tempo[1] - g.tempo[0] + 1));
    g.families.forEach((f, fi) => {
      for (let v = 0; v < f.count; v++) {
        const minor = ((v * 37 + fi * 11) % 100) / 100 < g.minor;
        const scale: Scale = minor ? 'minor' : 'major';
        const key = (v * 7 + gi * 3 + fi) % 12;
        const [path, pname] = f.patches[v % f.patches.length]!;
        const beatsList = f.beats ?? [16, 16, 16, 8];
        const beats = beatsList[v % beatsList.length]!;
        const [eLo, eHi] = f.energy ?? [0.45, 0.95];
        const energy = Math.round((eLo + (((v * 29) % 10) / 9) * (eHi - eLo)) * 100) / 100;
        const isFill = v % 9 === 8 && f.role !== 'pad' && f.role !== 'fx';
        const textural = f.role === 'pad' || f.role === 'fx' || f.instrument === 'Textures';
        const descriptors: LoopDescriptor[] = [
          ['chords', 'pad', 'stabs', 'strum'].includes(f.role) || f.patches.some(([, n]) => /section|ensemble|choir/i.test(n)) ? 'Ensemble' : 'Single',
          f.distorted ? 'Distorted' : 'Clean',
          ACOUSTIC.has(f.instrument) || /acoustic|nylon|steel-string|banjo|ukulele|mandolin|upright|grand|harp/i.test(pname) ? 'Acoustic' : 'Electric',
          energy >= 0.65 ? 'Intense' : 'Relaxed',
          scale === 'major' ? 'Cheerful' : 'Dark',
          textural || f.kind === 'audio' ? 'Processed' : 'Dry',
          textural ? 'Arrhythmic' : 'Grooving',
          f.dissonant ? 'Dissonant' : 'Melodic',
          isFill ? 'Fill' : 'Part',
          ...(f.tags ?? []),
        ];
        const noun = NOUNS[f.instrument]?.[f.role] ?? NOUNS[f.instrument]?.default ?? f.instrument;
        const name = nameFor(g, v + fi, noun);
        out.push({
          id: `${g.pack}/${name}`.toLowerCase().replace(/[^a-z0-9/]+/g, '-'),
          name,
          pack: g.pack,
          kind: f.kind ?? 'midi',
          instrument: f.instrument,
          genre: g.genre,
          descriptors: [...new Set(descriptors)],
          key: f.role === 'perc' ? null : key,
          scale: f.role === 'perc' ? 'neither' : scale,
          beats,
          tempo: tempoAt(v + fi),
          patchId: patchId(path.split('/'), pname),
          recipe: { role: f.role, key, scale, progression: v + fi, rhythm: isFill ? 7 : (v * 3 + fi) % 8, beats, octave: f.octave ?? 4, seed: gi * 100003 + fi * 1009 + v, sevenths: f.sevenths, energy },
          ...(CHORDAL.has(f.role) && FLAT_VELOCITY.has(findPatch(patchId(path.split('/'), pname))?.instrument?.typeId ?? '') ? { volumeDb: f.sevenths ? -10 : -8 } : {}),
        });
      }
    });
    g.drums.forEach((f, fi) => {
      for (let v = 0; v < f.count; v++) {
        const drummer = findDrummer(f.drummers[v % f.drummers.length]);
        const preset = drummer.presets[(v * 3 + fi) % drummer.presets.length]!;
        const isFill = v % 7 === 6;
        const settings: Record<string, number | string | boolean> = {
          ...(preset.settings as Record<string, number | string | boolean>),
          ...f.settings,
          fill: isFill ? 0.85 : 0.1,
          ...(f.percPieces ? { percPiece: f.percPieces[v % f.percPieces.length]!, percPattern: v % 8 } : {}),
        };
        const beats = isFill ? 4 : v % 5 === 4 ? 32 : 16;
        const loud = Number(settings.loudness ?? 0.5);
        const name = nameFor(g, v + fi * 3, DRUM_NOUN[f.instrument]);
        out.push({
          id: `${g.pack}/${name}`.toLowerCase().replace(/[^a-z0-9/]+/g, '-'),
          name,
          pack: g.pack,
          // Acoustic drummers become drummer regions; machines and hand percussion play as MIDI.
          kind: f.instrument === 'Kits' ? 'drummer' : 'midi',
          instrument: f.instrument,
          genre: g.genre,
          descriptors: [
            f.instrument === 'Kits' || f.instrument === 'Beats' ? 'Ensemble' : 'Single',
            drummer.kitPatchId.includes('lo-fi') || drummer.kitPatchId.includes('industrial') ? 'Distorted' : 'Clean',
            drummer.style.kit === 'machine' ? 'Electric' : 'Acoustic',
            loud >= 0.65 ? 'Intense' : 'Relaxed',
            ...(['Dark', 'Cheerful'] as const).slice(v % 2, v % 2 + 1),
            drummer.style.kit === 'machine' ? 'Processed' : 'Dry',
            'Grooving',
            'Melodic',
            isFill ? 'Fill' : 'Part',
          ],
          key: null,
          scale: 'neither',
          beats,
          tempo: tempoAt(v + fi + 7),
          patchId: drummer.kitPatchId,
          drummer: { id: drummer.id, settings: { ...settings, drummer: drummer.id }, seed: gi * 7919 + fi * 131 + v },
        });
      }
    });
  });
  return out;
}

export const LOOPS: readonly LoopDef[] = build();
const BY_ID = new Map(LOOPS.map((l) => [l.id, l]));
export const findLoop = (id: string): LoopDef | undefined => BY_ID.get(id);
export const LOOP_PACKS: readonly string[] = [...new Set(LOOPS.map((l) => l.pack))];

const PPQ = 960;
/** The notes of a loop in its own key, from tick 0 (drum loops are played by their drummer). */
export function loopNotes(def: LoopDef): LoopNote[] {
  if (def.notes) return def.notes;
  if (def.drummer) {
    return generateDrummer(findDrummer(def.drummer.id), { start: 0, end: def.beats * PPQ, settings: def.drummer.settings, seed: def.drummer.seed, numerator: 4, denominator: 4, crashAtStart: false }).map((n) => ({
      tick: n.tick,
      length: Math.min(n.length, def.beats * PPQ - n.tick),
      pitch: n.pitch,
      velocity: n.velocity,
    }));
  }
  return def.recipe ? compose(def.recipe) : [];
}

/**
 * Semitones that move a loop into the project's key: the nearest way (-6..+5), so a loop never jumps far from its
 * register. Drum loops and loops without a key never transpose.
 */
export function transposeForKey(def: Pick<LoopDef, 'key'>, projectKey: number): number {
  if (def.key === null) return 0;
  let d = (((projectKey - def.key) % 12) + 12) % 12;
  if (d > 5) d -= 12;
  return d;
}

export interface LoopFilter {
  keywords?: readonly string[];
  scale?: 'any' | 'major' | 'minor' | 'neither' | 'good-for-both';
  text?: string;
  packs?: ReadonlySet<string>;
  favorites?: ReadonlySet<string>;
  favoritesOnly?: boolean;
}

/** Whether a loop matches a set of keyword buttons (all must match) and the other filters. */
export function loopMatches(l: LoopDef, f: LoopFilter): boolean {
  if (f.packs && !f.packs.has(l.pack)) return false;
  if (f.favoritesOnly && !f.favorites?.has(l.id)) return false;
  for (const k of f.keywords ?? []) {
    if (k === 'All Drums') {
      if (!(DRUM_INSTRUMENTS as readonly string[]).includes(l.instrument)) return false;
    } else if (k !== l.instrument && k !== l.genre && !(l.descriptors as string[]).includes(k)) return false;
  }
  if (f.scale && f.scale !== 'any') {
    if (f.scale === 'good-for-both') {
      if (l.scale !== 'neither') return false;
    } else if (l.scale !== f.scale) return false;
  }
  const q = f.text?.trim().toLowerCase();
  if (q && !`${l.name} ${l.instrument} ${l.genre} ${l.descriptors.join(' ')}`.toLowerCase().includes(q)) return false;
  return true;
}
