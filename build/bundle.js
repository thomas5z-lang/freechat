// Packt den Hauptprozess samt aller Bibliotheken in eine einzige Datei (app/main.js).
// So braucht die fertige .exe keinen node_modules-Ordner mehr.
const esbuild = require('esbuild');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const out = path.join(root, 'app');
require('./anleitung'); // docs/ANLEITUNG.md → src/renderer/anleitung.html
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
esbuild.buildSync({
  entryPoints: [path.join(root, 'src/main.js')],
  bundle: true, platform: 'node', target: 'node20', format: 'cjs',
  external: ['electron'], outfile: path.join(out, 'main.js'), logLevel: 'warning'
});
fs.copyFileSync(path.join(root, 'src/preload.js'), path.join(out, 'preload.js'));
fs.cpSync(path.join(root, 'src/renderer'), path.join(out, 'renderer'), { recursive: true });
console.log('Bundle fertig:', (fs.statSync(path.join(out, 'main.js')).size / 1e6).toFixed(1), 'MB');
