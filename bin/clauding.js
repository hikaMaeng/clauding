#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { selectModel, validateConfig } from '../lib/models.js';
import { discoverConnection } from '../lib/discover.js';
import { assertEndpointCompatible, normalizeEndpoint } from '../lib/endpoint.js';
import { startGateway } from '../lib/gateway.js';
import { makeEnvironment } from '../lib/environment.js';
import { superviseChild } from '../lib/lifecycle.js';

const configDir = join(homedir(), '.clauding');
const configPath = join(configDir, 'config.json');
const mcpPath = join(configDir, 'mcp.json');
const isWindows = process.platform === 'win32';

/** Read JSON written by either npm-era or PowerShell-era setups. */
function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch (error) {
    throw new Error(`Cannot read ${file}: ${error.message}`);
  }
}

/** Write a new connection file without replacing one created meanwhile. */
function createConfig(connection) {
  validateConfig(connection, configPath);
  mkdirSync(configDir, { recursive: true });
  writeFileSync(configPath, JSON.stringify(connection, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  console.error(`Saved ${connection.model} @ ${connection.baseUrl}\nConfig: ${configPath}`);
  if (connection.contextTokens == null) {
    console.error('The server did not report its context window, so Claude Code may assume 1,000,000 tokens.\nSet contextTokens in the config to the window your server uses.');
  }
}

/** Create a user config once, leaving an existing config intact. */
async function initConfig(args) {
  if (args.length > 2) throw new Error('Usage: clauding --init [server-address [model-id]]');
  if (existsSync(configPath)) {
    console.log(`Already exists: ${configPath}\nUse clauding --add to save another model.`);
    return;
  }
  const connection = await discoverConnection(args);
  createConfig(connection);
  console.log(`Ready. Run clauding in a project folder, or clauding /vscode for the VS Code chat.
For Codex with the same model: codexing --init ${connection.baseUrl}/v1 ${connection.model}`);
}

/** Append a connection, keeping every saved entry. */
async function addConfig(args) {
  if (args.length > 2) throw new Error('Usage: clauding --add [server-address [model-id]]');
  if (!existsSync(configPath)) return initConfig(args);
  const config = readJson(configPath);
  const models = Object.hasOwn(config, 'models') ? config.models : [config];
  if (!Array.isArray(models)) throw new Error(`Set models to a non-empty array in ${configPath}`);
  const connection = await discoverConnection(args);
  validateConfig(connection, configPath);
  if (models.some(item => item.model === connection.model && normalizeEndpoint(item.baseUrl) === connection.baseUrl)) {
    console.log(`Already saved: ${connection.model} @ ${connection.baseUrl}`);
    return;
  }
  const staged = `${configPath}.tmp`;
  writeFileSync(staged, JSON.stringify({ models: [...models, connection] }, null, 2) + '\n', { mode: 0o600 });
  renameSync(staged, configPath);
  console.log(`Added model ${models.length + 1}: ${connection.model} @ ${connection.baseUrl}`);
}

/** On the first interactive run, find a model server instead of asking for a file. */
async function requireConfig() {
  if (existsSync(configPath)) return;
  if (!process.stdin.isTTY || !process.stderr.isTTY) {
    throw new Error(`Configuration not found: ${configPath}. Run clauding --init first.`);
  }
  createConfig(await discoverConnection());
}

/** Resolve the official native or npm entry point without a command shell. */
function findClaude() {
  if (!isWindows) return { command: 'claude', prefix: [] };

  const pathDirs = (process.env.PATH ?? '').split(delimiter)
    .map((entry) => entry.replace(/^"|"$/g, ''))
    .filter(Boolean);
  for (const dir of pathDirs) {
    const executable = join(dir, 'claude.exe');
    if (statSync(executable, { throwIfNoEntry: false })?.isFile()) {
      return { command: executable, prefix: [] };
    }
  }
  for (const dir of pathDirs) {
    if (!existsSync(join(dir, 'claude.cmd'))) continue;
    const packageDir = join(dir, 'node_modules', '@anthropic-ai', 'claude-code');
    const manifest = join(packageDir, 'package.json');
    if (!existsSync(manifest)) continue;
    const bin = readJson(manifest).bin;
    const entry = typeof bin === 'string' ? bin : bin?.claude;
    if (typeof entry !== 'string') continue;
    const file = join(packageDir, entry);
    if (!statSync(file, { throwIfNoEntry: false })?.isFile()) continue;
    if (/\.exe$/i.test(file)) return { command: file, prefix: [] };
    if (/\.[cm]?js$/i.test(file)) return { command: process.execPath, prefix: [file] };
  }
  throw new Error('Claude Code was not found on PATH. Install it first: https://code.claude.com/docs/en/setup');
}

/** Start the CLI with the selected working directory and inherited terminal. */
async function main(args) {
  if (args[0] === '--help' || args[0] === '-h') {
    console.log(`Usage: clauding [--select-model <index|model-id>] [folder] [--] [Claude Code options]
       clauding --init [server-address [model-id]]   find a server and save it
       clauding --add [server-address [model-id]]    save another model
       clauding /vscode [--select-model <index|model-id> | --off]

Config: ${configPath}
Optional MCP config: ${mcpPath}
Claude Code help: clauding -- --help`);
    return;
  }
  if (args[0] === '--init') {
    await initConfig(args.slice(1));
    return;
  }
  if (args[0] === '--add') {
    await addConfig(args.slice(1));
    return;
  }
  if (args[0] === '/vscode') {
    if (args[1] !== '--off') await requireConfig();
    const { setupVSCode } = await import('../lib/vscode-setup.js');
    await setupVSCode(args.slice(1));
    return;
  }
  let selector;
  if (args[0] === '--select-model') {
    selector = args[1];
    if (!selector || selector.startsWith('-')) {
      throw new Error('Usage: clauding --select-model <index|model-id> [folder] [Claude Code options]');
    }
    args = args.slice(2);
  }
  const hasFolder = args.length > 0 && !args[0].startsWith('-');
  const cwd = hasFolder ? resolve(args[0]) : process.cwd();
  if (!statSync(cwd, { throwIfNoEntry: false })?.isDirectory()) {
    throw new Error(`Folder not found: ${cwd}`);
  }
  await requireConfig();
  const config = await selectModel(readJson(configPath), configPath, selector);
  const remaining = args.slice(hasFolder ? 1 : 0);
  const passthrough = remaining[0] === '--' ? remaining.slice(1) : remaining;
  // A session started inside another Clauding session inherits that session's relay.
  if (process.env.CLAUDING_RELAY_URL && process.env.ANTHROPIC_BASE_URL === process.env.CLAUDING_RELAY_URL) {
    delete process.env.ANTHROPIC_BASE_URL;
  }
  assertEndpointCompatible({ baseUrl: config.baseUrl, cwd, args: passthrough });
  const mcp = existsSync(mcpPath) ? ['--mcp-config', mcpPath] : [];
  const { command, prefix } = findClaude();
  const relay = await startGateway(config, { strict: false });
  try {
    const child = spawn(command, [...prefix, ...mcp, '--model', config.model.trim(), ...passthrough], {
      cwd,
      env: { ...makeEnvironment({ ...config, baseUrl: relay.baseUrl }), CLAUDING_RELAY_URL: relay.baseUrl },
      stdio: 'inherit',
    });
    process.exitCode = await superviseChild(child);
  } catch (error) {
    throw new Error(error.code === 'ENOENT' ? 'Claude Code was not found on PATH.' : error.message);
  } finally {
    relay.close();
  }
}

function fail(message) {
  console.error(`clauding: ${message}`);
  process.exitCode = 1;
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  fail(error.message);
}
