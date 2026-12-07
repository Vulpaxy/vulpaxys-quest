// Builds the in-browser demo (World 1 only) into web/index.html, for itch.io and similar sites.
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const flag = 'const DEMO=false;';
if (src.split(flag).length !== 2) throw new Error('DEMO flag not found exactly once in index.html');
fs.mkdirSync(path.join(root, 'web'), { recursive: true });
fs.writeFileSync(path.join(root, 'web', 'index.html'), src.replace(flag, 'const DEMO=true;'));
console.log('Wrote web/index.html (demo: World 1 only)');
