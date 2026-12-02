/** New Project templates (spec 4.1): the patches each template's tracks load, top to bottom. */
export const TEMPLATE_PATCHES: Partial<Record<'keyboard' | 'amp' | 'voice' | 'hiphop' | 'electronic' | 'songwriter', string[]>> = {
  keyboard: [
    'piano/concert-grand',
    'electric-piano/classic-electric-piano',
    'organ/classic-rock-organ',
    'harpsichord-and-keyboard-oddities/classic-clav',
    'orchestral/flute',
    'orchestral/string-ensemble',
    'synthesizer/pad/warm-analog-pad',
    'synthesizer/lead/classic-saw-lead',
    'synthesizer/bass/classic-mono-bass',
    'synthesizer/plucked/analog-pluck',
    'mallet/vibraphone',
    'orchestral/harp',
    'electronic-drum-kit/eighties-drum-computer',
  ],
};
