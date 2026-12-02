import { contextBridge, ipcRenderer, webUtils } from 'electron';
import { IPC_EVENTS, IPC_PREFIX } from '@gbr/shared/ipc-channels';
import type { GbrApi } from '@gbr/shared';

const invoke =
  (channel: string) =>
  (...args: unknown[]): Promise<never> =>
    ipcRenderer.invoke(IPC_PREFIX + channel, ...args) as Promise<never>;

const subscribe =
  (event: string) =>
  (listener: (payload: never) => void): (() => void) => {
    const handler = (_e: unknown, payload: unknown) => listener(payload as never);
    ipcRenderer.on(event, handler);
    return () => ipcRenderer.removeListener(event, handler);
  };

const api: GbrApi = {
  app: {
    getInfo: invoke('app.getInfo'),
    openExternal: invoke('app.openExternal'),
    checkUpdates: invoke('app.checkUpdates'),
    quit: invoke('app.quit'),
    log: invoke('app.log'),
  },
  project: {
    chooseSavePath: invoke('project.chooseSavePath'),
    chooseOpenPath: invoke('project.chooseOpenPath'),
    write: invoke('project.write'),
    read: invoke('project.read'),
    writeBackup: invoke('project.writeBackup'),
    listBackups: invoke('project.listBackups'),
    writeRecovery: invoke('project.writeRecovery'),
    readRecovery: invoke('project.readRecovery'),
    clearRecovery: invoke('project.clearRecovery'),
    reveal: invoke('project.reveal'),
    exists: invoke('project.exists'),
    takeOpenRequest: invoke('project.takeOpenRequest'),
    onOpenRequest: subscribe(IPC_EVENTS.openRequest),
  },
  exports: {
    chooseSavePath: invoke('exports.chooseSavePath'),
    chooseFolder: invoke('exports.chooseFolder'),
    write: invoke('exports.write'),
    printPdf: invoke('exports.printPdf'),
    print: invoke('exports.print'),
  },
  media: {
    createUntitledRoot: invoke('media.createUntitledRoot'),
    read: invoke('media.read'),
    write: invoke('media.write'),
    list: invoke('media.list'),
    copy: invoke('media.copy'),
    freeSpace: invoke('media.freeSpace'),
    recordStart: invoke('media.recordStart'),
    recordAppend: invoke('media.recordAppend'),
    recordFinish: invoke('media.recordFinish'),
    chooseImport: invoke('media.chooseImport'),
    readExternal: invoke('media.readExternal'),
    pathForFile: (file: File) => {
      try {
        return webUtils.getPathForFile(file);
      } catch {
        return '';
      }
    },
  },
  presets: {
    list: invoke('presets.list'),
    save: invoke('presets.save'),
    delete: invoke('presets.delete'),
  },
  patches: {
    listUser: invoke('patches.listUser'),
    saveUser: invoke('patches.saveUser'),
    deleteUser: invoke('patches.deleteUser'),
    revealUserFolder: invoke('patches.revealUserFolder'),
  },
  loops: {
    listUser: invoke('loops.listUser'),
    saveUser: invoke('loops.saveUser'),
    deleteUser: invoke('loops.deleteUser'),
  },
  settings: {
    get: invoke('settings.get'),
    set: invoke('settings.set'),
    onChange: subscribe(IPC_EVENTS.settingsChanged),
  },
  window: {
    minimize: invoke('window.minimize'),
    toggleMaximize: invoke('window.toggleMaximize'),
    close: invoke('window.close'),
    setFullScreen: invoke('window.setFullScreen'),
    setTitle: invoke('window.setTitle'),
    getState: invoke('window.getState'),
    onState: subscribe(IPC_EVENTS.windowState),
    setDocumentEdited: invoke('window.setDocumentEdited'),
    forceClose: invoke('window.forceClose'),
    setProgress: invoke('window.setProgress'),
    onCloseRequested: subscribe(IPC_EVENTS.closeRequested) as unknown as (listener: () => void) => () => void,
  },
};

contextBridge.exposeInMainWorld('gbr', api);
