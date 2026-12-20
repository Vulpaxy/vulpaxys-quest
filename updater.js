// Checks GitHub for a newer release and asks before installing it.
// Installer (Windows) and AppImage (Linux): electron-updater downloads, installs and restarts.
// Portable exe: downloads the new portable exe and swaps it in after the game closes.
// Anything else, or if an automatic update fails: offers to open the download page.
// No internet: retries with growing gaps; while the game stays open it checks again every few hours.
const { app, dialog, net, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const REPO = 'Vulpaxy/vulpaxys-quest';
const newer = (a, b) => { const p = s => String(s).replace(/^v/, '').split('.').map(n => parseInt(n, 10) || 0); const x = p(a), y = p(b); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
let prompted = false; // ask at most once per run
let pageOffered = false;

async function latestRelease() {
  const r = await net.fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' } });
  if (!r.ok) throw new Error('GitHub ' + r.status);
  return r.json();
}

async function ask(win, version, detail) {
  prompted = true;
  const { response } = await dialog.showMessageBox(win, {
    type: 'info', buttons: ['Update now', 'Later'], defaultId: 0, cancelId: 1,
    title: 'Update available', message: `Vulpaxy's Quest ${version} is available (you have ${app.getVersion()}).`, detail,
  });
  return response === 0;
}

// Last resort: send the player to the release page.
async function offerPage(win, rel, failed) {
  if (pageOffered || win.isDestroyed()) return;
  pageOffered = true;
  rel = rel || await latestRelease();
  if (!newer(rel.tag_name, app.getVersion())) return;
  if (failed) {
    await dialog.showMessageBox(win, { type: 'warning', buttons: ['OK'], title: 'Update', message: 'The update could not be installed automatically.', detail: 'The download page will open so you can get the new version.' });
    shell.openExternal(rel.html_url);
  } else if (prompted) {
    return; // already asked this run and the player said Later
  } else if (await ask(win, rel.tag_name, 'This opens the download page.')) shell.openExternal(rel.html_url);
}

let swapFailed = false;
// A .new file left next to the portable exe means the last swap failed: clean it up and use the download page instead.
function checkLeftover() {
  const exe = process.env.PORTABLE_EXECUTABLE_FILE;
  if (!exe) return;
  try { if (fs.existsSync(exe + '.new')) { fs.unlinkSync(exe + '.new'); swapFailed = true; } } catch (e) { swapFailed = true; }
}

async function portableUpdate(win, rel) {
  const exe = process.env.PORTABLE_EXECUTABLE_FILE;
  if (swapFailed) return offerPage(win, rel, true);
  const asset = (rel.assets || []).find(a => /Portable.*\.exe$/i.test(a.name));
  if (!asset) return offerPage(win, rel);
  if (!(await ask(win, rel.tag_name, 'The new version will be downloaded, then the game restarts.'))) return;
  try {
    win.setProgressBar(2);
    const r = await net.fetch(asset.browser_download_url);
    if (!r.ok) throw new Error('Download failed ' + r.status);
    const data = Buffer.from(await r.arrayBuffer());
    win.setProgressBar(-1);
    const tmp = exe + '.new';
    try { fs.writeFileSync(tmp, data); } catch (e) {
      // The game's folder is read-only (e.g. Program Files): save the new exe to Downloads instead.
      const dl = path.join(app.getPath('downloads'), asset.name);
      fs.writeFileSync(dl, data);
      await dialog.showMessageBox(win, { type: 'info', buttons: ['OK'], title: 'Update downloaded', message: 'The new version was saved to your Downloads folder.', detail: 'Close this game and run the new file instead.' });
      shell.showItemInFolder(dl);
      return;
    }
    // Swap the files once this copy has fully closed, then start the game. The script runs in a visible
    // console window that says what it is doing, so players can see the update happen.
    // The script holds no paths: they come in environment variables, which cmd reads correctly whatever
    // characters the folder names have (accents, %, &). Windows' own tools are called by full path,
    // since tools like Git's find.exe can sit earlier on the PATH. `ping` is the delay because
    // `timeout` returns at once without a console. First wait for the portable launcher (our parent
    // process, which holds the exe open) to exit, then retry the move. If the swap still fails, the
    // .new file stays behind and the next run sends the player to the download page.
    const bat = path.join(app.getPath('temp'), 'vq-update.cmd');
    const W = '%SystemRoot%\\System32\\';
    const L = [
      '@echo off', "title Vulpaxy's Quest updater",
      'echo Updating Vulpaxy\'s Quest. This window closes by itself.', 'echo Waiting for the game to close...', 'set n=0',
      ':wait', `${W}tasklist.exe /fi "PID eq %VQ_PID%" /nh 2>nul | ${W}find.exe " %VQ_PID% " >nul || goto swap`,
      'set /a n+=1', 'if %n% geq 300 goto swap', `${W}ping.exe -n 2 127.0.0.1 >nul`, 'goto wait',
      ':swap', 'echo Installing the new version...', 'set m=0',
      ':retry', 'move /y "%VQ_NEW%" "%VQ_EXE%" >nul 2>&1 && (echo swapped>"%VQ_LOG%") && goto run',
      'set /a m+=1', 'if %m% geq 60 (echo failed>"%VQ_LOG%") & goto run', `${W}ping.exe -n 2 127.0.0.1 >nul`, 'goto retry',
      ':run', 'echo Starting the game...', 'start "" "%VQ_EXE%"', 'del "%~f0"'];
    fs.writeFileSync(bat, L.join('\r\n') + '\r\n');
    const env = { ...process.env, VQ_PID: String(process.ppid), VQ_NEW: tmp, VQ_EXE: exe, VQ_LOG: path.join(app.getPath('temp'), 'vq-update.log') };
    spawn(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'cmd.exe'), ['/d', '/c', bat], { detached: true, stdio: 'ignore', windowsHide: false, env }).unref();
    app.quit();
  } catch (e) {
    if (!win.isDestroyed()) win.setProgressBar(-1);
    console.warn('Portable update failed:', e.message);
    await offerPage(win, rel, true);
  }
}

let au = null, accepted = false;
function updater(win) {
  if (au) return au;
  au = require('electron-updater').autoUpdater;
  au.autoDownload = false;
  au.on('update-available', async info => {
    if (prompted) return;
    if (!(await ask(win, 'v' + info.version, 'It will download in the background; you can keep playing.'))) return;
    accepted = true;
    au.downloadUpdate().catch(() => {});
  });
  au.on('download-progress', p => { if (!win.isDestroyed()) win.setProgressBar(p.percent / 100); });
  au.on('update-downloaded', async info => {
    if (!win.isDestroyed()) win.setProgressBar(-1);
    const { response } = await dialog.showMessageBox(win, { type: 'info', buttons: ['Restart now', 'When I quit'], defaultId: 0, cancelId: 1, title: 'Update ready', message: `Version ${info.version} is ready to install.` });
    if (response === 0) au.quitAndInstall(); else au.autoInstallOnAppQuit = true;
  });
  au.on('error', e => {
    console.warn('Auto-update failed:', e && e.message);
    if (!win.isDestroyed()) win.setProgressBar(-1);
    if (accepted) offerPage(win, null, true).catch(() => {}); // the download or install failed after "Update now"
  });
  return au;
}

// One check. Resolves true once GitHub was reached; throws (and is retried) when offline.
async function attempt(win) {
  const rel = await latestRelease();
  if (!newer(rel.tag_name, app.getVersion())) return true;
  if (process.platform === 'win32' && process.env.PORTABLE_EXECUTABLE_FILE) { await portableUpdate(win, rel); return true; }
  if (process.platform === 'win32' || process.env.APPIMAGE) {
    try {
      const r = await updater(win).checkForUpdates();
      // GitHub has a newer tag but the updater didn't see one (e.g. missing update files): use the page.
      if (!r || !r.updateInfo || !newer(r.updateInfo.version, app.getVersion())) await offerPage(win, rel);
    } catch (e) { console.warn('Auto-update check failed:', e.message); await offerPage(win, rel); }
    return true;
  }
  await offerPage(win, rel); // tar.gz, extracted or repackaged builds
  return true;
}

function checkForUpdates(win) {
  if (!app.isPackaged) return;
  checkLeftover();
  let fails = 0;
  const run = async () => {
    if (prompted || pageOffered || win.isDestroyed()) return;
    let ok = false;
    try { ok = await attempt(win); } catch (e) { console.warn('Update check failed:', e.message); }
    if (ok) fails = 0; else fails++;
    setTimeout(run, ok ? 3 * 3600e3 : Math.min(30e3 * 2 ** fails, 30 * 60e3));
  };
  run();
}

module.exports = { checkForUpdates };
