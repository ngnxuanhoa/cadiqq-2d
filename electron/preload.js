/* CADIQQ 2D - Cầu nối an toàn giữa giao diện và hệ điều hành */
'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('cadNative', {
  platform: process.platform,
  openFile: (p) => ipcRenderer.invoke('open-file', p || null),
  odaStatus: () => ipcRenderer.invoke('oda-status'),
  odaInstall: () => ipcRenderer.invoke('oda-install'),
  odaLocate: () => ipcRenderer.invoke('oda-locate'),
  odaPage: () => ipcRenderer.invoke('oda-page'),
  assocStatus: () => ipcRenderer.invoke('assoc-status'),
  assocSettings: () => ipcRenderer.invoke('assoc-settings'),
  onOdaProgress: (fn) => ipcRenderer.on('oda-progress', (_e, p) => fn(p)),
  saveFile: (o) => ipcRenderer.invoke('save-file', o),
  setDirty: (d) => ipcRenderer.send('set-dirty', d),
  setLang: (l) => ipcRenderer.send('set-lang', l),
  print: (svg, page) => ipcRenderer.send('print-svg', svg, page || null),
  pathOf: (file) => { try { return webUtils.getPathForFile(file); } catch (e) { return null; } },
  onMenu: (fn) => ipcRenderer.on('menu', (_e, c) => fn(c)),
  onOpenPath: (fn) => ipcRenderer.on('open-path', (_e, r) => fn(r)),
});
