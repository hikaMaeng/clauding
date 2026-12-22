import { prepare, executable, tools, profile, root, windows } from './profile.mjs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { chmodSync } from 'node:fs';
const [action,url,model] = process.argv.slice(2);
if(action==='prepare'){
  if(!windows) for (const file of ['clauding-vscode','codexing-vscode','start.sh']) chmodSync(join(root,file),0o755);
  await prepare(url,model);
} else if(action==='check'){
  for (const name of Object.keys(tools)) {
    const command=executable(name);
    const output=execFileSync(command,['--version'],{encoding:'utf8',timeout:30000,
      env:{...process.env,CODEX_HOME:join(profile,'codex'),CLAUDE_CONFIG_DIR:join(profile,'claude')}});
    console.log(name,output.trim());
  }
} else throw new Error('Expected prepare or check');
