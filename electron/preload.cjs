const { contextBridge, ipcRenderer } = require('electron');

const desktopBridge = {
  isElectron: true,
  platform: process.platform,
  pickFolder: () => ipcRenderer.invoke('kerno:pick-folder'),
  notify: (title, body) => ipcRenderer.invoke('sophia:notify', { title, body }),
  openExternal: (url) => ipcRenderer.invoke('sophia:open-external', url),
  quitForUpdate: () => ipcRenderer.invoke('sophia:quit-for-update'),
};

contextBridge.exposeInMainWorld('sophiaDesktop', desktopBridge);
contextBridge.exposeInMainWorld('kernoDesktop', desktopBridge);

