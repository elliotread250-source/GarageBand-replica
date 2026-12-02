/**
 * New Project templates (spec 4.1): the patches each template's tracks load, top to bottom. `drummer:<id>` adds a
 * drummer track with that drummer playing from bar 1.
 */
export const TEMPLATE_PATCHES: Partial<Record<'keyboard' | 'amp' | 'voice' | 'hiphop' | 'electronic' | 'songwriter', string[]>> = {
  keyboard: [
    'piano/concert-grand',
    'electric-piano/classic-electric-piano',
    'organ/classic-rock-organ',
    'clav/classic-clav',
    'orchestral/flute',
    'orchestral/string-ensemble',
    'synthesizer/pad/warm-analog-pad',
    'synthesizer/lead/classic-saw-lead',
    'synthesizer/bass/classic-mono-bass',
    'synthesizer/plucked/analog-pluck',
    'mallet/vibraphone',
    'orchestral/harp',
    'electronic-drum-kit/classic-analog-kit',
  ],
  // Amp Collection: guitar and bass tracks, each with a different amp, monitoring ready.
  amp: [
    'audio/electric-guitar-and-bass/clean-guitar/clean-combo',
    'audio/electric-guitar-and-bass/clean-guitar/jazz-club-clean',
    'audio/electric-guitar-and-bass/clean-guitar/surf-reverb-clean',
    'audio/electric-guitar-and-bass/crunch-guitar/blues-breakup',
    'audio/electric-guitar-and-bass/crunch-guitar/british-crunch',
    'audio/electric-guitar-and-bass/crunch-guitar/indie-jangle-crunch',
    'audio/electric-guitar-and-bass/distorted-guitar/arena-lead',
    'audio/electric-guitar-and-bass/distorted-guitar/modern-metal-rhythm',
    'audio/electric-guitar-and-bass/distorted-guitar/fuzz-monster',
    'audio/electric-guitar-and-bass/distorted-guitar/shoegaze-wash',
    'audio/acoustic-guitar/natural-acoustic',
    'audio/electric-guitar-and-bass/clean-bass/round-vintage-bass',
    'audio/electric-guitar-and-bass/clean-bass/modern-hi-fi-bass',
    'audio/electric-guitar-and-bass/crunch-bass/rock-grit-bass',
  ],
  // Voice: microphone tracks, each with a different vocal chain.
  voice: [
    'audio/voice/natural-vocal',
    'audio/voice/bright-vocal',
    'audio/voice/classic-vocal',
    'audio/voice/compressed-vocal',
    'audio/voice/dance-vocal',
    'audio/voice/tube-vocal',
    'audio/voice/backing-vocals',
    'audio/voice/narration-vocal',
  ],
  hiphop: [
    'drummer:tariq',
    'synthesizer/bass/808-sub',
    'electric-piano/mellow-late-night',
    'piano/lo-fi-tape-piano',
    'synthesizer/pad/dark-pad',
    'synthesizer/lead/west-coast-lead',
    'synthesizer/bell/music-box-synth',
    'orchestral/pizzicato-strings',
    'audio/voice/compressed-vocal',
  ],
  electronic: [
    'drummer:nova',
    'synthesizer/bass/deep-house-pluck-bass',
    'synthesizer/classics/house-keys',
    'synthesizer/pad/warm-analog-pad',
    'synthesizer/lead/trance-lead',
    'arpeggiator/classic-up-arp',
    'synthesizer/plucked/future-pluck',
    'synthesizer/fx/riser',
    'audio/voice/dance-vocal',
  ],
  songwriter: [
    'drummer:grace',
    'audio/acoustic-guitar/natural-acoustic',
    'piano/studio-grand',
    'bass/fingerstyle-electric-bass',
    'orchestral/string-ensemble',
    'organ/ballad-organ',
    'audio/voice/natural-vocal',
  ],
};

/** Starting tempo of each template (the Details section can change it). */
export const TEMPLATE_TEMPO: Partial<Record<'keyboard' | 'amp' | 'voice' | 'hiphop' | 'electronic' | 'songwriter', number>> = {
  hiphop: 90,
  electronic: 124,
  songwriter: 96,
};
