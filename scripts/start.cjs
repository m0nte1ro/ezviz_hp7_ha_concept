'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {spawnSync, spawn} = require('node:child_process');
const root = path.resolve(__dirname,'..');
function run(args, command = process.execPath) {
  const result = spawnSync(command,args,{cwd:root,stdio:'inherit'});
  if (result.error || result.status !== 0) { console.error('Startup failed:',result.error?.message || result.status); process.exit(result.status || 1); }
}
const expected = require('../package.json').dependencies['ezuikit-js'];
let installed;
try { installed = JSON.parse(fs.readFileSync(path.join(root,'node_modules/ezuikit-js/package.json'),'utf8')).version; } catch {}
if (installed !== expected) {
  console.log(`Installing real EZUIKit SDK ${expected}…`);
  // npm sets npm_execpath on both Windows and Linux when launched via npm start.
  if (!process.env.npm_execpath) { console.error('Run npm start from the project directory.'); process.exit(1); }
  run([process.env.npm_execpath,'install','--no-audit','--no-fund']);
}
run([path.join(root,'scripts/prepare-sdk.cjs')]);
const server = spawn(process.execPath,[path.join(root,'scripts/server.cjs')],{cwd:root,stdio:'inherit'});
server.on('error', () => process.exit(1));
server.on('exit',code => process.exit(code ?? 0));
for (const signal of ['SIGINT','SIGTERM']) process.on(signal,()=>server.kill(signal));
