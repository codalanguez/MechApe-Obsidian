import test from 'node:test';
import assert from 'node:assert/strict';
import { loadSettings, persistedSettings, restoreCredentials, storeCredential, vaultAccessKey } from '../src/config';

test('the active vault permission key follows scope and write settings', () => {
  const settings = loadSettings(null);
  const original = vaultAccessKey(settings);
  settings.connections.openrouter.apiKey = 'synthetic-session-key';
  assert.equal(vaultAccessKey(settings), original);
  assert.notEqual(vaultAccessKey({...settings, provider:'openrouter'}), original);
  const redirected = structuredClone(settings);
  redirected.connections.ollama.baseUrl = 'https://model.example';
  assert.notEqual(vaultAccessKey(redirected), original);
  for (const change of [{toolsEnabled:false}, {project:'Novel'}, {excludedFolders:'Archive'}]) {
    assert.notEqual(vaultAccessKey({...settings, ...change}), original);
  }
  const active = settings.skills.find(skill => skill.id === settings.skillId)!;
  active.canWrite = !active.canWrite;
  assert.notEqual(vaultAccessKey(settings), original);
});

test('session keys never survive settings save and reload, without erasing the active connection', () => {
  const settings = loadSettings(null);
  settings.connections.openrouter.apiKey = 'synthetic-session-key';
  settings.project = 'Book';
  const disk = persistedSettings(settings);
  assert.equal(disk.connections.openrouter.apiKey, '');
  assert.equal(settings.connections.openrouter.apiKey, 'synthetic-session-key');
  assert.equal(loadSettings(disk).connections.openrouter.apiKey, '');
  assert.equal(loadSettings(disk).project, 'Book');
});

test('legacy saved keys migrate without loss; opt-out removes all persisted provider keys', () => {
  const legacy = loadSettings(null);
  for (const connection of Object.values(legacy.connections)) connection.apiKey = 'synthetic-legacy-key';
  const raw: any = structuredClone(legacy); delete raw.rememberApiKeys;
  const settings = loadSettings(raw);
  assert.equal(settings.rememberApiKeys, true);
  const secrets = new Map<string, string>();
  const store = { getSecret: (id: string) => secrets.get(id) ?? null, setSecret: (id: string, value: string) => { secrets.set(id, value); } };
  assert.equal(restoreCredentials(store, settings), true);
  const disk = persistedSettings(settings);
  assert.equal(JSON.stringify(disk).includes('synthetic-legacy-key'), false);
  const restored = loadSettings(disk);
  restored.connections.compatible.baseUrl = 'https://other.test';
  restoreCredentials(store, restored);
  assert.equal(restored.connections.anthropic.apiKey, 'synthetic-legacy-key');
  assert.equal(restored.connections.compatible.apiKey, '');
  settings.rememberApiKeys = false;
  storeCredential(store, settings, 'anthropic');
  assert.equal(secrets.get('mechape-anthropic-credential'), '');
  const reloaded = loadSettings(persistedSettings(settings));
  assert.equal(reloaded.rememberApiKeys, false);
  for (const connection of Object.values(reloaded.connections)) assert.equal(connection.apiKey, '');
});

test('untrusted settings cannot inject an unknown provider or mistyped connection values', () => {
  const settings = loadSettings({ provider: '__proto__', connections: { ollama: { apiKey: 123, model: 'test' } }, toolsEnabled: 'yes', project: 123 });
  assert.equal(settings.provider, 'ollama');
  assert.equal(settings.connections.ollama.apiKey, '');
  assert.equal(settings.connections.ollama.model, 'test');
  assert.equal(settings.project, '');
  assert.equal(settings.toolsEnabled, true);
});
