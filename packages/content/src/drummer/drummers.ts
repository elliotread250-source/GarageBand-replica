import type { DrummerDef, DrummerGenre, DrummerPreset, DrummerSettings, DrummerStyle } from './types';

/**
 * The 31 drummers (spec 14.2), seven genres. Every name, description and pattern here is original. Pattern
 * banks are per genre; each drummer adds their own feel (swing, ghost notes, looseness, cymbal and fill habits)
 * and kit. Banks run from simplest to busiest (the pattern sliders and the complexity axis pick from them).
 */

const ROCK = {
  kick: ['x-------x-------', 'x-------x-x-----', 'x------xx-------', 'x-x-----x-x-----', 'x-----x-x-x-----', 'x--x--x-x-------', 'x-x---x-x-x--x--', 'x-xx--x-x-x-x-x-'],
  snare: ['----X-------X---', '----X-------X---', '----X-------X--g', '----X--g----X---', '--g-X--g----X-g-', '----X--g-g--X---', '-g--X-g--g--X-gg', '-g--X-gg-g-gX-g-'],
  hat: ['x---x---x---x---', 'x-o-x-o-x-o-x-o-', 'x-x-x-x-x-x-x-x-', 'x-o-x-o-x-o-x-O-', 'x-xox-xox-xox-xo', 'xoxoxoxoxoxoxoxo', 'x-o-x-o-x-o-O---', 'xoxoxoxoxoxoxoOo'],
  perc: ['----x-------x---', '--x---x---x---x-', 'x-x-x-x-x-x-x-x-', '----x--x----x---', 'xoxoxoxoxoxoxoxo', '--x---x---x-xox-', 'x-o-x-o-x-o-x-ox', 'xoxxxoxxxoxxxoxx'],
};
const ALT = {
  kick: ['x-------x-------', 'x-x-----x-x-----', 'x---x---x---x---', 'x-x---x-x-x---x-', 'x--x--x---x-----', 'xx------xx------', 'x-x-x-x-x-x-x-x-', 'x--x-x--x--x-x--'],
  snare: ['----X-------X---', '----X-------X---', '----X-----g-X---', '----X---g---X---', '----X--g----X-g-', '--g-X---g---X--g', '----X--gg---X-gg', '-g-gX-g--g-gX-gg'],
  hat: ['x-x-x-x-x-x-x-x-', 'x-x-x-x-x-x-x-x-', 'xxxxxxxxxxxxxxxx', 'x-O-x-O-x-O-x-O-', 'xoxoxoxoxoxoxoxo', 'O-O-O-O-O-O-O-O-', 'x-xxx-xxx-xxx-xx', 'xoxOxoxOxoxOxoxO'],
  perc: ROCK.perc,
};
const SONG = {
  kick: ['x-------x-------', 'x-------x-------', 'x------xx-------', 'x-----x-x-------', 'x-------x-x-----', 'x--x----x--x----', 'x-----x-x-x-----', 'x--x--x-x--x--x-'],
  snare: ['----x-------x---', '----x-------x---', '----x-------x---', '----x---g---x---', '----x--g----x--g', '--g-x---g---x-g-', '-g--x-g--g--x-g-', '-gg-x-g--gg-x-g-'],
  hat: ['x---x---x---x---', 'x-o-x-o-x-o-x-o-', 'x-o-x-o-x-o-x-o-', 'xoooxoooxoooxooo', 'x-xox-xox-xox-xo', 'xoxoxoxoxoxoxoxo', 'x-o-x-oxx-o-x-ox', 'xoxoxoxoxoxoxoOo'],
  perc: ['x-x-x-x-x-x-x-x-', 'xoxoxoxoxoxoxoxo', 'xoooxoooxoooxooo', 'x-ox-ox-x-ox-ox-', 'xooxxooxxooxxoox', '----x-------x---', 'xoxxxoxxxoxxxoxx', 'x-xxx-xxx-xxx-xx'],
};
const RNB = {
  kick: ['x-------x-------', 'x------x--x-----', 'x-x-------x-----', 'x------x-x------', 'x--x---x--x-----', 'x-x----x-x--x---', 'x--x-x-x--x--x--', 'xx-x---x-xx--x-x'],
  snare: ['----X-------X---', '----X--g----X---', '--g-X--g----X---', '-g--X--g-g--X--g', '----X-g--g--X-g-', '-g-gX--g-g-gX---', 'gg-gX-gg-g-gX-gg', '-g-gX-gg-ggXX-gg'],
  hat: ['x-x-x-x-x-x-x-x-', 'x-o-x-o-x-o-x-o-', 'xoxoxoxoxoxoxoxo', 'x-oxx-oxx-oxx-ox', 'xooxxooxxooxxoOx', 'x-O-x-o-x-O-x-o-', 'xoxoxoxOxoxoxoxO', 'xxoxxxoxxxoxxxOx'],
  perc: ROCK.perc,
};
const ELEC = {
  kick: ['x---x---x---x---', 'x---x---x---x---', 'x---x---x---x-x-', 'x---x---x--xx---', 'x--xx---x---x---', 'x---x--xx---x-x-', 'x--xx-x-x---x--x', 'x-xxx--xx-x-x--x'],
  snare: ['----x-------x---', '----x-------x---', '----x-------x--o', '----x-------x-o-', '----x--o----x---', '----x--o-o--x-o-', '-o--x--o----x-oo', '-o-ox-o--o-ox-oo'],
  hat: ['--x---x---x---x-', '--x---x---x---x-', 'x-O-x-O-x-O-x-O-', 'xxOxxxOxxxOxxxOx', '--O---O---O---O-', 'x-x-x-x-x-x-x-x-', 'xoxoxoxoxoxoxoxo', 'xoOoxoOoxoOoxoOo'],
  perc: ['------x-------x-', '--x---x---x---x-', 'x--x--x--x--x-x-', '----x--x-x--x---', 'x-x-x-x-x-x-x-x-', '--xx--x---xx--x-', 'x-xox-xox-xox-xo', 'xoxxxoxxxoxxxoxx'],
};
const HIPHOP = {
  kick: ['x-------x-------', 'x------x--x-----', 'x-x-------x-----', 'x------x-x---x--', 'x--x---x--x-----', 'x-x----x-x--x---', 'xx-----x-x--x--x', 'x-xx---x-xx--x-x'],
  snare: ['----x-------x---', '----x-------x---', '----x-------x--o', '----x--o----x---', '----x-------x-o-', '-o--x--o----x---', '----x--o-o--x-oo', '-o-ox--o-o--x-oo'],
  hat: ['x-x-x-x-x-x-x-x-', 'x-x-x-x-x-x-x-x-', 'xxxxxxxxxxxxxxxx', 'x-xox-xox-xox-xo', 'xoxoxoxoxoxoxoxo', 'x-x-x-xxx-x-x-xx', 'xxxoxxxoxxxoxxxO', 'xoxxxoxxxoxxxoxx'],
  perc: ELEC.perc,
};
/** Percussionists: kick slot is the low conga, snare the slap, hat the shaker, perc the bell or tambourine. */
const HANDS = {
  kick: ['x-------x-------', 'x------x--------', 'x------xx-------', 'x-----x-x-----x-', 'x--x---xx--x----', 'x-x---x-x-x---x-', 'x--x-x-xx--x-x--', 'xx-x-x-xxx-x-x-x'],
  snare: ['----x-------x---', '----x-------x---', '---ox------ox---', '--x-x---o-x-x---', '--xox-o---xox-o-', 'o-xox-o-o-xox-o-', 'oxx-xoxooxx-xox-', 'oxxoxoxooxxoxoxx'],
  hat: ['x-x-x-x-x-x-x-x-', 'xoxoxoxoxoxoxoxo', 'xoooxoooxoooxooo', 'xooxxooxxooxxoox', 'xoxxxoxxxoxxxoxx', 'xxxxxxxxxxxxxxxx', 'XoxoXoxoXoxoXoxo', 'XooxXooxXooxXoox'],
  perc: ['x---x---x---x---', 'x-x-x-x-x-x-x-x-', 'x--x--x---x-x---', 'x-xx-x-xx-x-x-x-', '--x---x---x---x-', 'x--x--x---x--x--', 'x-x-xx-xx-x-xx-x', 'xxoxxoxxxxoxxoxx'],
};

type Bank = typeof ROCK;
const acoustic = (bank: Bank, o: Partial<DrummerStyle> = {}): DrummerStyle => ({ kit: 'acoustic', ...bank, swing: 0, ghost: 0.5, humanize: 10, fill: 'toms', hatPiece: 'hat', percPiece: 'tambourine', ...o });
const machine = (bank: Bank, o: Partial<DrummerStyle> = {}): DrummerStyle => ({ kit: 'machine', ...bank, swing: 0, ghost: 0.2, humanize: 0, fill: 'machine', hatPiece: 'hat', percPiece: 'clap', ...o });
const hands = (o: Partial<DrummerStyle> = {}): DrummerStyle => ({
  kit: 'percussion', ...HANDS, swing: 0, ghost: 0.4, humanize: 8, fill: 'hands', hatPiece: 'hat', percPiece: 'cowbell',
  notes: { kick: 64, snare: 62, hat: 70, open: 69, perc: 56, perc2: 54 }, ...o,
});

/** Eight presets per genre, by position; each drummer names their own. */
const TEMPLATES: Record<DrummerGenre, Partial<DrummerSettings>[]> = {
  Rock: [
    { complexity: 0.35, loudness: 0.55, kickPattern: 1, cymbalPattern: 1, fill: 0.35 },
    { complexity: 0.6, loudness: 0.78, kickPattern: 3, cymbalPattern: 2, fill: 0.5 },
    { complexity: 0.25, loudness: 0.4, kickPattern: 0, cymbalPattern: 0, fill: 0.2 },
    { complexity: 0.7, loudness: 0.9, kickPattern: 4, cymbalPattern: 5, cymbalPiece: 'ride', fill: 0.7 },
    { complexity: 0.45, loudness: 0.65, tempoFeel: 'half', kickPattern: 2, cymbalPattern: 2, fill: 0.45 },
    { complexity: 0.55, loudness: 0.7, perc: true, percPattern: 1, kickPattern: 2, cymbalPattern: 3, fill: 0.4 },
    { complexity: 0.85, loudness: 0.88, kickPattern: 6, cymbalPattern: 4, fill: 0.8 },
    { complexity: 0.5, loudness: 0.6, swing: 0.35, swingGrid: '8', kickPattern: 2, cymbalPattern: 2, fill: 0.4 },
  ],
  Alternative: [
    { complexity: 0.4, loudness: 0.6, kickPattern: 1, cymbalPattern: 1, fill: 0.3 },
    { complexity: 0.55, loudness: 0.8, kickPattern: 2, cymbalPattern: 2, fill: 0.5 },
    { complexity: 0.3, loudness: 0.45, kickPattern: 0, cymbalPattern: 0, fill: 0.15 },
    { complexity: 0.65, loudness: 0.85, kickPattern: 6, cymbalPattern: 5, fill: 0.6 },
    { complexity: 0.5, loudness: 0.7, tempoFeel: 'half', kickPattern: 3, cymbalPattern: 3, fill: 0.4 },
    { complexity: 0.6, loudness: 0.72, kickPattern: 5, cymbalPattern: 4, perc: true, percPattern: 2, fill: 0.45 },
    { complexity: 0.8, loudness: 0.9, kickPattern: 7, cymbalPattern: 6, fill: 0.75 },
    { complexity: 0.45, loudness: 0.55, tempoFeel: 'double', kickPattern: 1, cymbalPattern: 1, fill: 0.35 },
  ],
  Songwriter: [
    { complexity: 0.3, loudness: 0.35, kickPattern: 1, cymbalPattern: 1, fill: 0.2 },
    { complexity: 0.45, loudness: 0.5, kickPattern: 2, cymbalPattern: 2, fill: 0.3, perc: true, percPattern: 1, percPiece: 'shaker' },
    { complexity: 0.2, loudness: 0.22, kickPattern: 0, cymbalPattern: 0, fill: 0.1 },
    { complexity: 0.55, loudness: 0.6, kickPattern: 3, cymbalPattern: 4, fill: 0.4 },
    { complexity: 0.4, loudness: 0.45, tempoFeel: 'half', kickPattern: 2, cymbalPattern: 2, fill: 0.25 },
    { complexity: 0.5, loudness: 0.4, swing: 0.4, swingGrid: '8', kickPattern: 2, cymbalPattern: 3, fill: 0.3 },
    { complexity: 0.7, loudness: 0.7, kickPattern: 5, cymbalPattern: 5, fill: 0.55, perc: true, percPattern: 3 },
    { complexity: 0.35, loudness: 0.3, kickPattern: 1, cymbalPattern: 1, cymbals: false, perc: true, percPattern: 0, percPiece: 'shaker', fill: 0.15 },
  ],
  'R&B': [
    { complexity: 0.4, loudness: 0.55, kickPattern: 1, cymbalPattern: 1, swing: 0.25, fill: 0.3 },
    { complexity: 0.6, loudness: 0.65, kickPattern: 3, cymbalPattern: 3, swing: 0.3, fill: 0.45 },
    { complexity: 0.3, loudness: 0.4, kickPattern: 0, cymbalPattern: 0, swing: 0.2, fill: 0.2 },
    { complexity: 0.75, loudness: 0.8, kickPattern: 5, cymbalPattern: 5, swing: 0.2, fill: 0.65 },
    { complexity: 0.5, loudness: 0.6, tempoFeel: 'half', kickPattern: 2, cymbalPattern: 2, swing: 0.35, fill: 0.35 },
    { complexity: 0.55, loudness: 0.6, perc: true, percPiece: 'clap', percPattern: 0, kickPattern: 2, cymbalPattern: 4, fill: 0.3 },
    { complexity: 0.85, loudness: 0.75, kickPattern: 6, cymbalPattern: 6, swing: 0.3, fill: 0.7, ghost: 0.9 },
    { complexity: 0.45, loudness: 0.5, kickPattern: 4, cymbalPattern: 2, swing: 0.55, swingGrid: '16', fill: 0.3 },
  ],
  Electronic: [
    { complexity: 0.4, loudness: 0.7, kickPattern: 1, cymbalPattern: 1, fill: 0.2 },
    { complexity: 0.55, loudness: 0.8, kickPattern: 2, cymbalPattern: 2, perc: true, percPattern: 1, fill: 0.3 },
    { complexity: 0.25, loudness: 0.6, kickPattern: 0, cymbalPattern: 0, fill: 0.05 },
    { complexity: 0.7, loudness: 0.85, kickPattern: 4, cymbalPattern: 3, perc: true, percPattern: 4, fill: 0.5 },
    { complexity: 0.45, loudness: 0.7, tempoFeel: 'half', kickPattern: 3, cymbalPattern: 5, fill: 0.3 },
    { complexity: 0.6, loudness: 0.75, kickPattern: 5, cymbalPattern: 6, swing: 0.2, fill: 0.35 },
    { complexity: 0.85, loudness: 0.9, kickPattern: 6, cymbalPattern: 7, perc: true, percPattern: 6, fill: 0.6 },
    { complexity: 0.5, loudness: 0.65, kickPattern: 2, cymbalPattern: 4, hatOpen: 0.7, fill: 0.25 },
  ],
  'Hip Hop': [
    { complexity: 0.4, loudness: 0.65, kickPattern: 1, cymbalPattern: 1, swing: 0.3, fill: 0.2 },
    { complexity: 0.6, loudness: 0.75, kickPattern: 3, cymbalPattern: 3, swing: 0.25, fill: 0.3 },
    { complexity: 0.25, loudness: 0.55, kickPattern: 0, cymbalPattern: 0, swing: 0.2, fill: 0.05 },
    { complexity: 0.8, loudness: 0.85, kickPattern: 6, cymbalPattern: 6, fill: 0.45 },
    { complexity: 0.5, loudness: 0.7, tempoFeel: 'half', kickPattern: 4, cymbalPattern: 2, fill: 0.25 },
    { complexity: 0.55, loudness: 0.7, perc: true, percPattern: 1, kickPattern: 2, cymbalPattern: 4, swing: 0.35, fill: 0.3 },
    { complexity: 0.9, loudness: 0.9, kickPattern: 7, cymbalPattern: 7, fill: 0.55 },
    { complexity: 0.45, loudness: 0.6, kickPattern: 5, cymbalPattern: 2, swing: 0.5, swingGrid: '16', fill: 0.2 },
  ],
  Percussion: [
    { complexity: 0.4, loudness: 0.55, kickPattern: 1, cymbalPattern: 1, perc: true, percPattern: 0, fill: 0.25 },
    { complexity: 0.6, loudness: 0.7, kickPattern: 3, cymbalPattern: 3, perc: true, percPattern: 2, fill: 0.4 },
    { complexity: 0.25, loudness: 0.4, kickPattern: 0, cymbalPattern: 0, perc: false, fill: 0.1 },
    { complexity: 0.75, loudness: 0.8, kickPattern: 5, cymbalPattern: 5, perc: true, percPattern: 5, fill: 0.6 },
    { complexity: 0.45, loudness: 0.55, tempoFeel: 'half', kickPattern: 2, cymbalPattern: 2, perc: true, percPattern: 1, fill: 0.3 },
    { complexity: 0.5, loudness: 0.6, swing: 0.35, swingGrid: '16', kickPattern: 2, cymbalPattern: 4, perc: true, percPattern: 3, fill: 0.35 },
    { complexity: 0.9, loudness: 0.85, kickPattern: 7, cymbalPattern: 7, perc: true, percPattern: 7, fill: 0.7 },
    { complexity: 0.35, loudness: 0.45, kickPattern: 1, cymbalPattern: 2, cymbals: true, perc: true, percPattern: 4, fill: 0.2 },
  ],
};

function drummer(name: string, genre: DrummerGenre, kitPatchId: string, description: string, style: DrummerStyle, presetNames: readonly string[]): DrummerDef {
  const id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const templates = TEMPLATES[genre];
  const presets: DrummerPreset[] = presetNames.map((p, i) => ({ name: p, settings: { ...templates[i]!, preset: p, drummer: id } }));
  return { id, name, genre, description, kitPatchId, style, presets };
}

export const DRUMMERS: DrummerDef[] = [
  // Rock
  drummer('Rowan', 'Rock', 'drum-kit/power-rock-kit', 'Arena rock with big, steady backbeats.', acoustic(ROCK, { ghost: 0.3, humanize: 8 }),
    ['Stadium Verse', 'Raise the Roof', 'Easy Cruise', 'Last Chorus', 'Heavy Halftime', 'Tambourine Lift', 'Encore', 'Bluesy Shuffle']),
  drummer('Dmitri', 'Rock', 'drum-kit/stadium-kit', 'Classic hard rock, fat kick and crashing choruses.', acoustic(ROCK, { ghost: 0.35, hatPiece: 'hat', humanize: 10 }),
    ['Hard Drive', 'Riff Machine', 'Low Rumble', 'Ride Out', 'Big Swagger', 'Cowbell Fever', 'Double Trouble', 'Boogie']),
  drummer('Wes', 'Rock', 'drum-kit/vintage-sixties-kit', 'Sixties beat group, light and bouncy.', acoustic(ROCK, { ghost: 0.5, humanize: 14, swing: 0.1 }),
    ['Mersey Beat', 'Twist Party', 'Soft Sway', 'Surf Stomp', 'Slow Dance', 'Go-Go Tambourine', 'Freakbeat', 'Ballroom Shuffle']),
  drummer('Marta', 'Rock', 'drum-kit/punk-kit', 'Fast, raw punk with eighth-note drive.', acoustic(ALT, { ghost: 0.15, humanize: 6, fill: 'snare' }),
    ['Three Chords', 'Mosh Pit', 'Basement Show', 'Riot', 'Pogo Halftime', 'Handclap Anthem', 'Blitz', 'Skate Swing']),
  drummer('Thorsten', 'Rock', 'drum-kit/metal-kit', 'Heavy metal with double kick and ride bell.', acoustic(ROCK, { ghost: 0.1, humanize: 4, hatPiece: 'ride', kick: ['x-x-x-x-x-x-x-x-', 'xxxxxxxxxxxxxxxx', 'x-xxx-xxx-xxx-xx', 'xx-xxx-xxx-xxx-x', 'xxxxxxxxxxxxxxxx', 'x-x-xxxxx-x-xxxx', 'xxxxxxxxxxxxxxxx', 'xxxxxxxxxxxxxxxx'] }),
    ['Gallop', 'Thrash Attack', 'Doom Crawl', 'Blast Beat', 'Breakdown', 'Iron Bell', 'Double Kick Storm', 'Groove Metal']),
  drummer('Cass', 'Rock', 'drum-kit/garage-kit', 'Garage rock, loose, trashy and loud.', acoustic(ROCK, { ghost: 0.45, humanize: 16 }),
    ['Fuzz Box', 'Basement Burn', 'Rehearsal Room', 'Feedback', 'Sludge', 'Shaker Garage', 'Wild Ending', 'Rattle Shuffle']),
  // Alternative
  drummer('Ines', 'Alternative', 'drum-kit/indie-kit', 'Indie rock with driving eighths and floor tom.', acoustic(ALT, { ghost: 0.4, humanize: 10 }),
    ['Dance Floor Indie', 'Festival', 'Bedsit', 'Big Finish', 'Slow Burner', 'Tambourine Disco', 'Wall of Sound', 'Double-Time Rush']),
  drummer('Felix', 'Alternative', 'drum-kit/dry-pop-kit', 'Post-punk, tight and motorik.', acoustic(ALT, { ghost: 0.2, humanize: 5, hatPiece: 'hat' }),
    ['Motorik', 'Cold Wave', 'Minimal Pulse', 'Angular', 'Halftime Gloom', 'Clap Track', 'Nervous Energy', 'Sprint']),
  drummer('Hollis', 'Alternative', 'drum-kit/big-room-kit', 'Shoegaze and dream pop, washes of cymbal.', acoustic(ALT, { ghost: 0.3, humanize: 12, hatPiece: 'ride' }),
    ['Reverb Haze', 'Glide', 'Half Asleep', 'Crescendo', 'Floating', 'Shimmer Tambourine', 'Tidal', 'Rush of Blood']),
  drummer('Pia', 'Alternative', 'drum-kit/studio-standard-kit', 'Bright indie pop with handclaps.', acoustic(ALT, { ghost: 0.35, humanize: 8, percPiece: 'clap' }),
    ['Sunny Side', 'Hooky Chorus', 'Quiet Intro', 'Confetti', 'Halftime Bridge', 'Claps Everywhere', 'Fireworks', 'Skippy']),
  drummer('Abe', 'Alternative', 'drum-kit/lo-fi-kit', 'Bedroom lo-fi, dusty and laid back.', acoustic(ALT, { ghost: 0.5, humanize: 18, swing: 0.15 }),
    ['Tape Deck', 'Garage Sale', 'Whisper', 'Fuzzy Peak', 'Sleepy Halftime', 'Shaker Loop', 'Cassette Chaos', 'Hurry Up']),
  // Songwriter
  drummer('Grace', 'Songwriter', 'drum-kit/brushes-kit', 'Brushes and side stick for intimate songs.', acoustic(SONG, { ghost: 0.6, humanize: 12, sidestick: true, fill: 'snare', percPiece: 'shaker' }),
    ['Coffee House', 'Sweep Along', 'Candlelight', 'Last Call', 'Lullaby', 'Waltz Brush', 'Story Peak', 'Shaker Only']),
  drummer('Otis', 'Songwriter', 'drum-kit/ballad-kit', 'Big ballads that build to a soaring chorus.', acoustic(SONG, { ghost: 0.4, humanize: 9, sidestick: true }),
    ['Heartfelt', 'Power Ballad', 'First Verse', 'Big Bridge', 'Slow Halftime', 'Gentle Swing', 'Final Chorus', 'Soft Shaker']),
  drummer('Dale', 'Songwriter', 'drum-kit/country-kit', 'Country train beats and two-step.', acoustic(SONG, { ghost: 0.5, humanize: 10, percPiece: 'shaker', fill: 'snare' }),
    ['Two-Step', 'Train Beat', 'Porch Swing', 'Honky Tonk', 'Prairie Halftime', 'Dance Hall', 'Rodeo', 'Campfire']),
  drummer('Mae', 'Songwriter', 'drum-kit/studio-standard-kit', 'Folk pop with shakers and stomps.', acoustic(SONG, { ghost: 0.45, humanize: 10, percPiece: 'shaker' }),
    ['Barn Dance', 'Sing Along', 'Hush', 'Stomp and Clap', 'Wide Open', 'Back Porch Swing', 'Hoedown', 'Shaker Folk']),
  drummer('Sol', 'Songwriter', 'drum-kit/jazz-club-kit', 'Jazz-tinged pop on ride and brushes.', acoustic(SONG, { ghost: 0.7, humanize: 14, hatPiece: 'ride', swing: 0.2, sidestick: true }),
    ['Late Set', 'Bossa Light', 'After Hours', 'Big Band Lift', 'Ballad Ride', 'Swing Club', 'Bebop Push', 'Brushed Shaker']),
  // R&B
  drummer('Desmond', 'R&B', 'drum-kit/soul-kit', 'Neo-soul, behind the beat with lots of ghost notes.', acoustic(RNB, { ghost: 0.9, humanize: 14, swing: 0.15 }),
    ['Lazy Sunday', 'Velvet', 'Whisper Groove', 'Slow Jam Peak', 'Halftime Soul', 'Clap Back', 'Ghost Story', 'Drunk Swing']),
  drummer('Lyle', 'R&B', 'drum-kit/tight-funk-kit', 'Tight funk with syncopated kick and busy hats.', acoustic(RNB, { ghost: 0.8, humanize: 6 }),
    ['Pocket', 'Strut', 'Simple Funk', 'Breakbeat', 'Halftime Funk', 'Tambourine Funk', 'Ghost Party', 'Shuffle Funk']),
  drummer('Corinne', 'R&B', 'drum-kit/gospel-kit', 'Gospel chops and big Sunday fills.', acoustic(RNB, { ghost: 0.85, humanize: 8, fill: 'toms' }),
    ['Praise Break', 'Shout', 'Testimony', 'Chops', 'Church Halftime', 'Handclap Choir', 'Fire', 'Old School Shuffle']),
  drummer('Vic', 'R&B', 'drum-kit/live-hip-hop-kit', 'Live R&B with a hip-hop pocket.', acoustic(RNB, { ghost: 0.6, humanize: 9, swing: 0.2 }),
    ['Late Night Drive', 'Smooth', 'Cool Down', 'Bounce', 'Halftime Ride', 'Snap Track', 'Busy Pocket', 'Swung Sixteenths']),
  drummer('Winston', 'R&B', 'drum-kit/reggae-kit', 'Reggae one-drop and rockers on the rim.', acoustic(RNB, { ghost: 0.4, humanize: 10, swing: 0.25, sidestick: true, kick: ['--------x-------', '--------x-------', 'x-------x-------', '--------x-----x-', 'x---x---x---x---', 'x---x---x---x---', 'x--x--x-x--x--x-', 'x-x-x-x-x-x-x-x-'], snare: ['--------X-------', '--------X-------', '----X-------X---', '--------X-----g-', '----X-------X---', '----X--g----X---', '--g-X---g---X-g-', '-g-gX-g--g-gX-gg'] }),
    ['One Drop', 'Rockers', 'Roots', 'Steppers', 'Dub Halftime', 'Nyabinghi Claps', 'Ska Rush', 'Lovers Rock']),
  // Electronic
  drummer('Nova', 'Electronic', 'electronic-drum-kit/punchy-house-kit', 'House and disco, four on the floor.', machine(ELEC, { percPiece: 'clap' }),
    ['Warehouse House', 'Peak Time', 'Intro Kick', 'Disco Lights', 'Halftime Groove', 'Shuffle House', 'Big Room', 'Open Hats']),
  drummer('Kai', 'Electronic', 'electronic-drum-kit/techno-warehouse-kit', 'Techno, relentless and hypnotic.', machine(ELEC, { percPiece: 'cowbell' }),
    ['Hypnotic', 'Acid Floor', 'Minimal', 'Rave', 'Broken Halftime', 'Swing Techno', 'Industrial', 'Hats Open']),
  drummer('Lux', 'Electronic', 'electronic-drum-kit/synth-pop-kit', 'Eighties synth-pop with gated snares.', machine(ELEC, { kick: ROCK.kick, snare: ELEC.snare, percPiece: 'tambourine' }),
    ['New Wave', 'Neon', 'Cold Start', 'Arena Synth', 'Slow Synth', 'Swingin Synth', 'Big Gated', 'Open Neon']),
  drummer('Zed', 'Electronic', 'electronic-drum-kit/drum-and-bass-kit', 'Drum and bass breaks at full speed.', machine(ELEC, { kick: ['x---------x-----', 'x---------x-----', 'x-x-------x-----', 'x---------x--x--', 'x-x-------x-x---', 'x--x------x--x--', 'x-x----x--x--x--', 'x-x--x-x--x-xx--'], snare: ROCK.snare, percPiece: 'shaker', ghost: 0.5 }),
    ['Liquid', 'Roller', 'Sparse Break', 'Amen-ish', 'Halftime Bass', 'Swing Jungle', 'Neuro', 'Atmospheric']),
  drummer('Ember', 'Electronic', 'electronic-drum-kit/future-bass-kit', 'Future bass with half-time claps and rolls.', machine(ELEC, { kick: HIPHOP.kick, rolls: true, percPiece: 'clap' }),
    ['Bloom', 'Drop', 'Build', 'Supersaw Party', 'Halftime Chop', 'Bouncy', 'Glitter Rolls', 'Airy']),
  // Hip Hop
  drummer('Tariq', 'Hip Hop', 'electronic-drum-kit/boom-bap-machine', 'Boom bap with swung sixteenths.', machine(HIPHOP, { swing: 0.15, percPiece: 'shaker', fill: 'snare' }),
    ['Golden Era', 'Head Nod', 'Sparse Bap', 'Cypher', 'Halftime Bap', 'Shaker Bap', 'Busy Bap', 'Drunk Drums']),
  drummer('Jada', 'Hip Hop', 'electronic-drum-kit/trap-kit', 'Trap with hi-hat rolls and long kicks.', machine(HIPHOP, { rolls: true, percPiece: 'clap', snare: ['--------x-------', '--------x-------', '--------x------o', '--------x-----o-', '------o-x-------', '--------x--o--o-', '-----o--x-----oo', '--o--o--x--o-oo-'] }),
    ['Trap Bounce', 'Flex', 'Dark Trap', 'Rolls for Days', 'Slow Trap', 'Clap Trap', 'Rage', 'Drill Swing']),
  drummer('Milo', 'Hip Hop', 'electronic-drum-kit/lo-fi-beat-kit', 'Lo-fi beats, lazy and dusty.', machine(HIPHOP, { swing: 0.25, percPiece: 'shaker', fill: 'snare' }),
    ['Study Session', 'Rainy Window', 'Vinyl Crackle', 'Late Bus', 'Nap Time', 'Shaker Dust', 'Busy Cafe', 'Sloppy Swing']),
  // Percussion
  drummer('Marisol', 'Percussion', 'percussion/latin-percussion', 'Latin percussion: congas, shaker and bell.', hands({ percPiece: 'cowbell', notes: { kick: 64, snare: 62, hat: 70, open: 69, perc: 56, perc2: 75 } }),
    ['Tumbao', 'Salsa Bell', 'Soft Congas', 'Carnaval', 'Bolero', 'Cha-Cha Shaker', 'Rumba Fire', 'Bossa Hands']),
  drummer('Kofi', 'Percussion', 'percussion/hand-percussion-machine', 'West African-inspired hand drums and tambourine.', hands({ percPiece: 'tambourine', notes: { kick: 64, snare: 63, hat: 70, open: 69, perc: 54, perc2: 56 } }),
    ['Market Day', 'Village Dance', 'Heartbeat', 'Celebration', 'Slow Procession', 'Highlife Swing', 'Festival Drums', 'Gentle Hands']),
];

export const DRUMMER_BY_ID = new Map(DRUMMERS.map((d) => [d.id, d]));
export const DEFAULT_DRUMMER_ID = 'rowan';

export function findDrummer(id: string | undefined): DrummerDef {
  return DRUMMER_BY_ID.get(id ?? '') ?? DRUMMER_BY_ID.get(DEFAULT_DRUMMER_ID)!;
}
