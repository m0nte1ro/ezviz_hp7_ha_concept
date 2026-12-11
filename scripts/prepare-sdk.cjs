const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const source = path.join(root, 'node_modules', 'ezuikit-js');
const target = path.join(root, 'public', 'vendor');
for (const name of ['ezuikit.js', 'ezuikit_static']) {
  if (!fs.existsSync(path.join(source, name))) throw new Error(`Missing SDK asset: ${name}. Run npm install first.`);
}
fs.mkdirSync(target, { recursive: true });
fs.copyFileSync(path.join(source, 'ezuikit.js'), path.join(target, 'ezuikit.js'));
fs.cpSync(path.join(source, 'ezuikit_static'), path.join(target, 'ezuikit_static'), { recursive: true });
console.log('SDK assets ready. Serve public/ only.');
