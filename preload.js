// Passes controller state read by SDL in the main process to the game page.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('vqNativePad', {
  onState: (cb) => ipcRenderer.on('sdlpad', (_e, state) => cb(state)),
});
