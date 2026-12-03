/** Channel names only. Kept free of zod so the sandboxed preload stays tiny. */
export const IPC_PREFIX = 'gbr:';
export const IPC_EVENTS = {
  settingsChanged: 'gbr:event:settings.changed',
  windowState: 'gbr:event:window.state',
  closeRequested: 'gbr:event:window.closeRequested',
  openRequest: 'gbr:event:project.openRequest',
} as const;
