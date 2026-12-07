const { app, BrowserWindow, Menu } = require('electron');
const path = require('path');

// Controllers are read with SDL (like Dolphin does), which supports pads the
// browser engine can't see, such as the Switch Pro Controller over Bluetooth.
// Use positional button names: 'a' is always the bottom face button.
process.env.SDL_GAMECONTROLLER_USE_BUTTON_LABELS = '0';
let sdl = null;
try { sdl = require('@kmamal/sdl'); } catch (e) { console.warn('SDL not available:', e.message); }

// Standard gamepad order used by the game (W3C "standard" mapping).
const BTN_ORDER = ['a', 'b', 'x', 'y', 'leftShoulder', 'rightShoulder', null, null, 'back', 'start',
  'leftStick', 'rightStick', 'dpadUp', 'dpadDown', 'dpadLeft', 'dpadRight', 'guide'];
const pads = new Map();

function openPad(device) {
  if (pads.has(device.id)) return;
  try {
    const c = sdl.controller.openDevice(device);
    pads.set(device.id, c);
    c.on('close', () => pads.delete(device.id));
  } catch (e) { console.warn('Could not open controller', device.name, e.message); }
}

function startPads(win) {
  if (!sdl) return;
  try {
    sdl.controller.devices.forEach(openPad);
    sdl.controller.on('deviceAdd', (e) => openPad(e.device));
    sdl.controller.on('deviceRemove', (e) => { const c = pads.get(e.device.id); if (c && !c.closed) c.close(); pads.delete(e.device.id); });
  } catch (e) { console.warn('SDL controller init failed:', e.message); return; }
  let last = '';
  const timer = setInterval(() => {
    if (win.isDestroyed()) { clearInterval(timer); return; }
    const state = [];
    for (const [id, c] of pads) {
      if (c.closed) continue;
      const b = c.buttons, a = c.axes;
      const buttons = BTN_ORDER.map((k, i) => i === 6 ? a.leftTrigger > 0.5 : i === 7 ? a.rightTrigger > 0.5 : !!b[k]);
      state.push({ id, name: c.device.name || 'Controller', buttons, axes: [a.leftStickX, a.leftStickY, a.rightStickX, a.rightStickY] });
    }
    const json = JSON.stringify(state);
    if (json !== last) { last = json; win.webContents.send('sdlpad', state); }
  }, 8);
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1024,
    height: 960,
    minWidth: 512,
    minHeight: 480,
    title: "Vulpaxy's Quest",
    backgroundColor: '#140a22',
    icon: path.join(__dirname, 'build', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, preload: path.join(__dirname, 'preload.js') },
  });
  win.loadFile(path.join(__dirname, 'index.html'));
  win.webContents.on('did-finish-load', () => startPads(win));
  win.webContents.once('did-finish-load', () => setTimeout(() => require('./updater').checkForUpdates(win), 4000));
  // F11 toggles full screen, Ctrl/Cmd+Q quits (handled by default menu roles on macOS)
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') {
      win.setFullScreen(!win.isFullScreen());
      event.preventDefault();
    }
  });
}

if (process.platform !== 'darwin') Menu.setApplicationMenu(null);

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
