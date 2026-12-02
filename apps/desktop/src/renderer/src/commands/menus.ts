/** The complete menu bar (spec 3.9). Items are command ids, separators or submenus. */
export type MenuItem =
  | { kind: 'command'; id: string }
  | { kind: 'separator' }
  | { kind: 'submenu'; label: string; items: MenuItem[]; dynamic?: 'recent' | 'backups' };

export interface MenuDef {
  id: string;
  label: string;
  items: MenuItem[];
}

const c = (id: string): MenuItem => ({ kind: 'command', id });
const sep: MenuItem = { kind: 'separator' };
const sub = (label: string, items: MenuItem[], dynamic?: 'recent' | 'backups'): MenuItem => ({ kind: 'submenu', label, items, dynamic });

export const MENUS: MenuDef[] = [
  {
    id: 'file', label: 'menu.file',
    items: [
      c('file.new'), c('file.compose'), c('file.transcribe'), c('file.open'), sub('menu.openRecent', [sep, c('file.clearRecent')], 'recent'), sep,
      c('file.close'), c('file.save'), c('file.saveAs'), c('file.revert'), sep,
      sub('menu.movie', [c('movie.open'), c('movie.remove'), c('movie.exportAudio')]),
      c('file.importAudio'), c('file.importMidi'), sep,
      c('file.printScore'), sub('menu.backups', [], 'backups'), sep, c('app.quit'),
    ],
  },
  {
    id: 'edit', label: 'menu.edit',
    items: [
      c('edit.undo'), c('edit.redo'), sep, c('edit.cut'), c('edit.copy'), c('edit.paste'), c('edit.pasteReplace'),
      c('edit.delete'), c('edit.deleteAndMove'), sep, c('edit.selectAll'), c('edit.deselectAll'), sep,
      c('edit.split'), c('edit.join'), c('edit.renderArpeggio'), c('edit.convertToMidi'), c('edit.loop'), c('edit.quantize'), c('edit.renameRegions'),
      c('edit.addToLoopLibrary'), sep, c('edit.addArrangementMarker'), c('edit.cutSection'),
      sub('menu.tempo', [c('tempo.addPoint'), c('tempo.deletePoints')]),
      sub('menu.transposition', [c('transposition.addPoint'), c('transposition.deletePoints')]), sep,
      c('app.settings'),
    ],
  },
  {
    id: 'track', label: 'menu.track',
    items: [
      c('track.new'), c('track.newAudio'), c('track.newInstrument'), c('track.newDrummer'), sep,
      c('track.duplicate'), c('track.delete'), c('track.deleteUnused'), c('track.rename'), sep,
      c('track.showMaster'), c('track.showArrangement'), c('track.showMovie'), c('track.showTransposition'),
      c('track.showTempo'), sep, c('track.configureHeader'),
      sub('menu.trackHeader', [c('header.recordEnable'), c('header.monitoring'), c('header.lock'), c('header.groove')]),
      c('track.freeze'),
    ],
  },
  {
    id: 'record', label: 'menu.record',
    items: [
      sub('menu.countIn', [c('countIn.none'), c('countIn.one'), c('countIn.two')]),
      c('record.metronome'), c('record.metronomeSettings'), sep,
      sub('menu.cycleRecording', [c('cycleRec.takes'), c('cycleRec.merge')]),
      c('record.enableSelected'), c('record.captureLast'), c('record.deleteUnusedTakes'), sep, c('record.calibrate'),
    ],
  },
  {
    id: 'mix', label: 'menu.mix',
    items: [
      c('mix.showAutomation'), c('mix.fadeOut'), c('mix.deleteAutomation'), c('mix.moveAutomationWithRegions'), c('mix.recordAutomation'), sep,
      c('mix.resetSolos'), c('mix.unmuteAll'),
    ],
  },
  {
    id: 'share', label: 'menu.share',
    items: [
      c('share.exportSong'), c('share.exportRingtone'), c('share.exportStems'), c('share.exportMidi'),
      c('share.exportArchive'), sep, c('share.share'), sep, c('share.exportMovie'), c('share.exportScorePdf'),
    ],
  },
  {
    id: 'view', label: 'menu.view',
    items: [
      c('view.library'), c('view.smartControls'), c('view.editor'), c('view.loopBrowser'), c('view.mediaBrowser'),
      c('view.notePad'), c('view.quickHelp'), sep, c('view.snap'), c('view.alignmentGuides'),
      sub('menu.gridValue', ['auto', 'bar', '1/2', '1/4', '1/8', '1/16', '1/32', '1/64', '1/4T', '1/8T', '1/16T', 'swingLight', 'swingHeavy'].map((g) => c(`grid.${g}`))),
      c('view.catchPlayhead'), sep, c('view.zoomIn'), c('view.zoomOut'), c('view.zoomFit'),
      sub('menu.trackHeight', [c('height.small'), c('height.medium'), c('height.large')]),
      sub('menu.lcdMode', [c('lcd.beatsProject'), c('lcd.beatsTime'), c('lcd.beats'), c('lcd.time')]), sep,
      c('view.fullScreen'),
    ],
  },
  {
    id: 'window', label: 'menu.window',
    items: [
      c('window.keyboard'), c('window.musicalTyping'), c('window.tuner'), c('window.ampDesigner'),
      c('window.pedalboard'), sep, c('window.soundLibrary'),
    ],
  },
  {
    id: 'help', label: 'menu.help',
    items: [
      c('view.quickHelp'), c('help.userGuide'), c('help.shortcuts'), c('help.tour'), c('help.tutorials'), sep, c('help.checkUpdates'),
      c('help.reportIssue'), sep, c('help.about'),
    ],
  },
];

export function menuCommandIds(items: MenuItem[] = MENUS.flatMap((m) => m.items)): string[] {
  return items.flatMap((item) =>
    item.kind === 'command' ? [item.id] : item.kind === 'submenu' ? menuCommandIds(item.items) : [],
  );
}
