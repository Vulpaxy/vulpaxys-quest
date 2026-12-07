// Run after `npx cap add android`: landscape, fullscreen, safe app name, version code.
const fs = require('fs');
const path = require('path');
const A = path.join(__dirname, '..', 'android', 'app');
const versionCode = parseInt(process.env.VERSION_CODE || '1', 10);
const versionName = require('../package.json').version;

const manifest = path.join(A, 'src', 'main', 'AndroidManifest.xml');
let m = fs.readFileSync(manifest, 'utf8');
if (!m.includes('screenOrientation')) {
  m = m.replace('<activity', '<activity android:screenOrientation="sensorLandscape"');
}
m = m.replace(/android:theme="@style\/AppTheme.NoActionBarLaunch"/, 'android:theme="@style/AppTheme.NoActionBarLaunch"');
fs.writeFileSync(manifest, m);

const strings = path.join(A, 'src', 'main', 'res', 'values', 'strings.xml');
let s = fs.readFileSync(strings, 'utf8');
s = s.replace(/Vulpaxy(\\)?'s Quest/g, "Vulpaxy\\'s Quest");
fs.writeFileSync(strings, s);

const styles = path.join(A, 'src', 'main', 'res', 'values', 'styles.xml');
if (fs.existsSync(styles)) {
  let st = fs.readFileSync(styles, 'utf8');
  st = st.replace(/(<style name="AppTheme.NoActionBar"[^>]*>)/, '$1\n        <item name="android:windowFullscreen">true</item>');
  fs.writeFileSync(styles, st);
}

const gradle = path.join(A, 'build.gradle');
let g = fs.readFileSync(gradle, 'utf8');
g = g.replace(/versionCode \d+/, 'versionCode ' + versionCode).replace(/versionName "[^"]*"/, 'versionName "' + versionName + '"');
fs.writeFileSync(gradle, g);
const www = path.join(__dirname, '..', 'www', 'index.html');
if (fs.existsSync(www)) fs.writeFileSync(www, fs.readFileSync(www, 'utf8').replace("const APP_VERSION='dev';", "const APP_VERSION='" + versionName + "';"));
console.log('Android project prepared, versionCode', versionCode);
