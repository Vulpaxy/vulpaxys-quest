// Checks GitHub for a newer release and asks before installing it.
// Installer (Windows) and AppImage (Linux): electron-updater downloads, installs and restarts.
// Portable exe: downloads the new portable exe and swaps it in after the game closes.
// Linux tar.gz: opens the release page.
const { app, dialog, net, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const REPO = 'Vulpaxy/vulpaxys-quest';
const newer = (a, b) => { const p = s => String(s).replace(/^v/, '').split('.').map(n => parseInt(n, 10) || 0); const x = p(a), y = p(b); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };

async function latestRelease() {
  const r = await net.fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' } });
  if (!r.ok) throw new Error('GitHub ' + r.status);
  return r.json();
}

async function ask(win, version, detail) {
  const { response } = await dialog.showMessageBox(win, {
    type: 'info', buttons: ['Update now', 'Later'], defaultId: 0, cancelId: 1,
    title: "Update available", message: `Vulpaxy's Quest ${version} is available (you have ${app.getVersion()}).`, detail,
  });
  return response === 0;
}

async function portableUpdate(win, rel) {
  const exe = process.env.PORTABLE_EXECUTABLE_FILE;
  const asset = (rel.assets || []).find(a => /Portable.*\.exe$/i.test(a.name));
  if (!asset) return;
  if (!(await ask(win, rel.tag_name, 'The new version will be downloaded, then the game restarts.'))) return;
  win.setProgressBar(2);
  const r = await net.fetch(asset.browser_download_url);
  if (!r.ok) throw new Error('Download failed ' + r.status);
  const tmp = exe + '.new';
  fs.writeFileSync(tmp, Buffer.from(await r.arrayBuffer()));
  win.setProgressBar(-1);
  // Swap the files once this copy has closed, then start the new one.
  const bat = path.join(app.getPath('temp'), 'vq-update.cmd');
  fs.writeFileSync(bat, `@echo off\r\n:retry\r\nmove /y "${tmp}" "${exe}" >nul 2>&1 || (timeout /t 1 /nobreak >nul & goto retry)\r\nstart "" "${exe}"\r\ndel "%~f0"\r\n`);
  spawn('cmd.exe', ['/c', bat], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  app.quit();
}

function installerUpdate(win) {
  const { autoUpdater } = require('electron-updater');
  autoUpdater.autoDownload = false;
  autoUpdater.on('update-available', async info => {
    if (!(await ask(win, 'v' + info.version, 'It will download in the background; you can keep playing.'))) return;
    autoUpdater.downloadUpdate();
  });
  autoUpdater.on('download-progress', p => { if (!win.isDestroyed()) win.setProgressBar(p.percent / 100); });
  autoUpdater.on('update-downloaded', async info => {
    if (!win.isDestroyed()) win.setProgressBar(-1);
    const { response } = await dialog.showMessageBox(win, { type: 'info', buttons: ['Restart now', 'When I quit'], defaultId: 0, cancelId: 1, title: 'Update ready', message: `Version ${info.version} is ready to install.` });
    if (response === 0) autoUpdater.quitAndInstall(); else autoUpdater.autoInstallOnAppQuit = true;
  });
  autoUpdater.on('error', e => console.warn('Update check failed:', e && e.message));
  autoUpdater.checkForUpdates().catch(e => console.warn('Update check failed:', e.message));
}

async function checkForUpdates(win) {
  if (!app.isPackaged) return;
  try {
    if (process.platform === 'win32' && process.env.PORTABLE_EXECUTABLE_FILE) {
      const rel = await latestRelease();
      if (newer(rel.tag_name, app.getVersion())) await portableUpdate(win, rel);
    } else if (process.platform === 'win32' || process.env.APPIMAGE) {
      installerUpdate(win);
    } else {
      const rel = await latestRelease();
      if (newer(rel.tag_name, app.getVersion()) && await ask(win, rel.tag_name, 'This opens the download page.')) shell.openExternal(rel.html_url);
    }
  } catch (e) { console.warn('Update check failed:', e.message); }
}

module.exports = { checkForUpdates };
