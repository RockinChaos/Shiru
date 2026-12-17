// feature support list, overridden per environment, global

export const SUPPORTS = {
  offscreenRender: true,
  update: true,
  angle: true,
  doh: true,
  discord: true,
  keybinds: true,
  isAndroid: false,
  maxSeeding: 10,
  externalPlayer: true,
  hideTrailerControls: !!globalThis.window?.electron,
  permamentNAT: true
}
