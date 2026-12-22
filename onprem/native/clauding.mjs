import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmdirSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve, delimiter } from 'node:path';
import { endpoint, startGateway } from './lib/gateway.js';
import { apiBase, offlineConnection } from './lib/discover.js';
import { selectModel } from './lib/models.js';
import { makeEnvironment } from './lib/environment.js';
import { assertEndpointCompatible } from './lib/endpoint.js';
import { superviseChild } from './lib/lifecycle.js';

const runtime = join(import.meta.dirname, 'runtime');
const exe = join(runtime, process.platform === 'win32' ? 'claude.exe' : 'claude');
const home = resolve(process.env.CLAUDING_NATIVE_HOME || join(homedir(), '.clauding-native'));
const settings = join(home, 'config.json');
const mcpFile = join(home, 'mcp.json');
const profile = join(home, 'claude');
const args = process.argv.slice(2);

async function main() {
  if (['-h', '--help'].includes(args[0])) {
    console.log('clauding [--select-model <index|model-id>] [project] [--] [Claude Code options]\nclauding [--select-model <index|model-id>] --check\nConfig: ' + settings + '\nOptional MCP config: ' + mcpFile);
    return;
  }
  if (args[0] === '--install') {
    const baseUrl = endpoint(apiBase(args[1] || 'http://127.0.0.1:18180')).href.replace(/\/$/, '');
    mkdirSync(profile, { recursive:true, mode:0o700 });
    if (!existsSync(settings)) {
      const config = await offlineConnection(baseUrl, args[2]);
      writeFileSync(settings, JSON.stringify(config,null,2)+'\n', {flag:'wx',mode:0o600});
    }
    else console.log('Keeping existing configuration.');
    const preferences = join(profile, '.claude.json');
    if (!existsSync(preferences)) writeFileSync(preferences, JSON.stringify({
      hasCompletedOnboarding:true, theme:'dark'
    }), {flag:'wx',mode:0o600});
    console.log('Config: ' + settings);
  }
  if (!existsSync(settings)) throw new Error('Run install.cmd or sh install.sh with your LAN API URL first.');
  const selector = args[0] === '--select-model' ? args.splice(0,2)[1] : args[0] === '--install' ? '1' : undefined;
  const config = await selectModel(JSON.parse(readFileSync(settings,'utf8').replace(/^\uFEFF/,'')), settings, selector);
  config.model = config.model.trim();
  const target = endpoint(config.baseUrl);
  const env = {...process.env};
  for (const key of Object.keys(env)) {
    if (/^(?:ANTHROPIC_|CLAUDE_|CLAUDING_|(?:http|https|all|no)_proxy$|NODE_USE_ENV_PROXY$)/i.test(key)) delete env[key];
  }
  Object.assign(env, {
    CLAUDE_CONFIG_DIR:profile, DISABLE_AUTOUPDATER:'1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC:'1',
    CLAUDE_CODE_DISABLE_TERMINAL_TITLE:'1'
  });
  const pathKey = Object.keys(env).find(k => k.toUpperCase() === 'PATH') || 'PATH';
  env[pathKey] = runtime + delimiter + (env[pathKey] || '');
  if (args[0] === '--install') {
    console.log('Node ' + process.version + ' / ' + execFileSync(exe,['--version'],{env,encoding:'utf8'}).trim());
    console.log('Installed offline. API: ' + target.href + ' / ' + config.model);
    return;
  }
  const check = args[0] === '--check';
  const cwd = check ? mkdtempSync(join(tmpdir(),'clauding-check-'))
    : args.length && !args[0].startsWith('-') ? resolve(args.shift()) : process.cwd();
  if (!statSync(cwd).isDirectory()) throw new Error('Invalid project directory');
  if (args[0] === '--') args.shift();
  const options = check ? ['-p','Reply only OK.', '--no-session-persistence','--tools','',
    '--max-turns','1','--output-format','json'] : args;
  const flags = ['--setting-sources','user','--strict-mcp-config',
    ...(!check && existsSync(mcpFile) ? ['--mcp-config',mcpFile] : []),'--model',config.model,...options];
  assertEndpointCompatible({baseUrl:config.baseUrl, cwd, args:flags, env});
  const api = await startGateway(config);
  try {
    const child = spawn(exe, flags, {cwd, env:makeEnvironment({...config,...api},env), timeout:check ? 180000 : 0,
      stdio:check ? ['ignore','pipe','inherit'] : 'inherit'});
    const output = [];
    const drained = check ? new Promise(resolve => {
      child.stdout.on('data', chunk => output.push(chunk)).once('end',resolve);
    }) : null;
    process.exitCode = await superviseChild(child);
    if (check) {
      await drained;
      const data = JSON.parse(Buffer.concat(output).toString() || '{}');
      if (process.exitCode || data.is_error || !data.result || !data.modelUsage?.[config.model]) {
        throw new Error('API check failed: ' + (data.result || target.href));
      }
      console.log('PASS: ' + target.href + ' / ' + config.model + ' / ' + data.result);
    }
  } finally {
    api.close();
    if (check) {
      try { rmdirSync(cwd); } catch { /* Leave any unexpected files untouched. */ }
    }
  }
}

main().catch(err => {console.error('clauding: ' + err.message); process.exitCode = 1;});
