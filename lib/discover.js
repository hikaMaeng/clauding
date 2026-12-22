import { createInterface } from 'node:readline/promises';

/** Default ports of common local model servers; probed only on this computer. */
export const localServers = [
  ['LM Studio', 'http://127.0.0.1:1234'],
  ['Ollama', 'http://127.0.0.1:11434'],
  ['vLLM', 'http://127.0.0.1:8000'],
  ['llama.cpp', 'http://127.0.0.1:8080'],
  ['Apibond', 'http://127.0.0.1:18180'],
];
const notChat = /embed|rerank|whisper|(?:^|[-_/])(?:tts|asr|stt)(?:[-_/.]|$)/i;

/** Accept a pasted URL with or without a scheme, trailing slash or /v1. */
export function apiBase(value) {
  const text = value.trim();
  const url = URL.parse(/^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : `http://${text}`);
  if (!url || !['http:', 'https:'].includes(url.protocol)) throw new Error(`Not an HTTP or HTTPS server address: ${text}`);
  url.pathname = url.pathname.replace(/\/+$/, '').replace(/\/v1$/, '') || '/';
  return url.search || url.hash ? url.toString() : url.toString().replace(/\/$/, '');
}

async function getJson(url, authToken, timeout) {
  const headers = authToken ? { authorization: `Bearer ${authToken}` } : {};
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(timeout) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

const positive = value => (Number.isSafeInteger(value) && value > 0 ? value : undefined);

/** List chat-capable models, with the context window when the server reports it. */
export async function listModels(baseUrl, { authToken, timeout = 4000 } = {}) {
  const base = apiBase(baseUrl);
  const { data } = await getJson(`${base}/v1/models`, authToken, timeout);
  if (!Array.isArray(data)) throw new Error('No model list');
  // LM Studio reports the loaded window only through its native API.
  let details = [];
  if (data.some(item => item.owned_by === 'organization_owner')) {
    details = await getJson(`${base}/api/v0/models`, authToken, timeout).then(x => x.data ?? [], () => []);
  }
  return data.filter(item => {
    if (typeof item?.id !== 'string' || !item.id.trim() || notChat.test(item.id)) return false;
    const apis = item.apibond?.apis;
    return !Array.isArray(apis) || apis.includes('anthropic');
  }).map(item => {
    const detail = details.find(x => x.id === item.id);
    const contextTokens = positive(detail?.loaded_context_length) ?? positive(item.max_model_len) ?? positive(item.meta?.n_ctx);
    return { baseUrl: base, model: item.id, ...(contextTokens ? { contextTokens } : {}) };
  });
}

/** Find running servers on this computer. */
export async function findLocalServers(servers = localServers) {
  const found = await Promise.all(servers.map(async ([name, baseUrl]) => {
    try {
      return { name, baseUrl, models: await listModels(baseUrl, { timeout: 2000 }) };
    } catch {
      return null;
    }
  }));
  return found.filter(server => server?.models.length);
}

/** Choose from discovered entries; one candidate needs no question. */
export async function chooseModel(entries, input = process.stdin, output = process.stderr) {
  if (entries.length === 1) return entries[0];
  const label = (entry, index) => `  ${index + 1}. ${entry.model.replace(/[\u0000-\u001f\u007f]/g, ' ')} @ ${entry.baseUrl}\n`;
  if (!input.isTTY || !output.isTTY) {
    throw new Error(`Several models are available. Run again with an address and a model ID:\n${entries.map(label).join('')}`);
  }
  output.write(`Models found\n${entries.map(label).join('')}`);
  return ask('Select model [1]: ', input, output, answer => {
    const text = answer.trim() || '1';
    const chosen = /^\d+$/.test(text) ? entries[Number(text) - 1] : entries.find(entry => entry.model === text);
    if (!chosen) output.write(`Enter a number from 1 to ${entries.length}.\n`);
    return chosen;
  });
}

/** Repeat a terminal question until accept returns a value. */
export async function ask(question, input, output, accept) {
  const reader = createInterface({ input, output });
  const controller = new AbortController();
  reader.once('close', () => controller.abort());
  reader.once('SIGINT', () => controller.abort());
  try {
    for (;;) {
      const value = await accept(await reader.question(question, { signal: controller.signal }));
      if (value) return value;
    }
  } catch (error) {
    if (error.name === 'AbortError') throw new Error('Setup cancelled.');
    throw error;
  } finally {
    reader.close();
  }
}

/**
 * Turn "nothing", an address, or an address and a model ID into one connection.
 * An explicit pair is saved without contacting the server.
 */
export async function discoverConnection([address, model] = [], { input = process.stdin, output = process.stderr, servers } = {}) {
  if (address) {
    const baseUrl = apiBase(address);
    let models;
    try {
      models = await listModels(baseUrl);
    } catch (error) {
      if (model) return { baseUrl, model };
      throw new Error(`Cannot read the model list from ${new URL(baseUrl).host} (${error.cause?.code || error.message}). ` +
        'Check the server, or give the model ID after the address. If it needs a token, add authToken to the saved config.');
    }
    if (model) return models.find(entry => entry.model === model) ?? { baseUrl, model };
    if (!models.length) throw new Error(`No chat models are available at ${new URL(baseUrl).host}. Load one, or give the model ID after the address.`);
    return chooseModel(models, input, output);
  }
  const found = await findLocalServers(servers);
  if (found.length) {
    output.write(`Found ${found.map(server => `${server.name} (${server.baseUrl})`).join(', ')}\n`);
    return chooseModel(found.flatMap(server => server.models), input, output);
  }
  const hint = 'No running model server was found on this computer.';
  if (!input.isTTY || !output.isTTY) throw new Error(`${hint} Start one, or give its address.`);
  output.write(`${hint}\n`);
  const models = await ask('Model server address (for example 192.168.0.10:1234): ', input, output, async answer => {
    if (!answer.trim()) return null;
    try {
      const models = await listModels(answer);
      if (models.length) return models;
      output.write('That server lists no chat models.\n');
    } catch (error) {
      output.write(`Cannot connect: ${error.cause?.code || error.message}\n`);
    }
    return null;
  });
  return chooseModel(models, input, output);
}

const offlineDefault = { model: 'qwen38-27b', contextTokens: 150000 };

/** Offline installers ask the LAN server for its models, but also work before it is reachable. */
export async function offlineConnection(baseUrl, model, { input = process.stdin, output = process.stderr } = {}) {
  let models = [];
  try { models = await listModels(baseUrl); } catch { /* Installation does not require a running server. */ }
  const known = entry => (entry.model === offlineDefault.model ? { ...entry, contextTokens: entry.contextTokens ?? offlineDefault.contextTokens } : entry);
  if (model) return known(models.find(entry => entry.model === model) ?? { baseUrl, model });
  const preferred = models.find(entry => entry.model === offlineDefault.model);
  if (preferred) return known(preferred);
  if (models.length) return chooseModel(models, input, output);
  output.write(`The server did not list a model; saving the default ${offlineDefault.model}.\n`);
  return { baseUrl, ...offlineDefault };
}
