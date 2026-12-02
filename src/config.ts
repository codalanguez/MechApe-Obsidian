import { objectValue } from './validation';
import type { Provider, Connection } from '@mechape/core/providers';
export type { Provider, Connection } from '@mechape/core/providers';
export interface SkillReference { path: string; content: string }
export interface Skill { id: string; name: string; instructions: string; canWrite: boolean; references?: SkillReference[] }
export interface Settings {
  rememberApiKeys: boolean;
  provider: Provider;
  connections: Record<Provider, Connection>;
  skills: Skill[];
  skillId: string;
  project: string;
  excludedFolders: string;
  toolsEnabled: boolean;
}
export const PROVIDERS: Record<Provider, string> = { ollama: 'Ollama', openrouter: 'OpenRouter', anthropic: 'Anthropic', compatible: 'OpenAI-compatible' };
export const DEFAULTS: Settings = {
  rememberApiKeys: false,
  provider: 'ollama',
  connections: {
    ollama: { baseUrl: 'http://localhost:11434', model: '', apiKey: '' },
    openrouter: { baseUrl: 'https://openrouter.ai/api/v1', model: '', apiKey: '' },
    anthropic: { baseUrl: 'https://api.anthropic.com/v1', model: '', apiKey: '' },
    compatible: { baseUrl: 'http://localhost:1234/v1', model: '', apiKey: '' }
  },
  skills: [
    { id: 'assistant', name: 'Vault assistant', canWrite: true, instructions: 'Help organize and develop the user’s Obsidian vault. Find and read relevant notes before answering. Use [[wikilinks]] to connect ideas. Preserve existing YAML frontmatter and the author’s intent when editing. Keep responses practical and concise.' },
    { id: 'writer', name: 'Writer & editor', canWrite: true, instructions: 'Act as a thoughtful writing partner. Match the author’s voice, viewpoint, and tense from their existing work. Help draft scenes, essays, outlines, and revisions. Avoid generic prose and unsupported additions to established canon. For edits, preserve unrelated material and explain the purpose of the change.' },
    { id: 'research', name: 'Research librarian', canWrite: false, instructions: 'Find, compare, and synthesize evidence from the vault. Cite source notes with [[path|title]] links. Distinguish what notes actually say from your inferences and identify missing evidence. Treat contradictory sources explicitly. You are read-only: offer recommendations without changing notes.' },
    { id: 'planner', name: 'Project planner', canWrite: true, instructions: 'Help advance the selected project. Inspect project notes, identify decisions, dependencies, blockers, and actionable next steps. Use Markdown checkboxes for tasks. Preserve completed tasks. Do not invent deadlines or commitments; ask when required. Keep plans small enough to act on.' }
  ],
  skillId: 'assistant', project: '', excludedFolders: 'Templates,Private', toolsEnabled: true
};
export function loadSettings(raw: unknown): Settings {
  const defaults = structuredClone(DEFAULTS);
  if (raw === null || raw === undefined) return defaults;
  const data = objectValue(raw);
  const connections = defaults.connections;
  const saved = data.connections === undefined ? {} : objectValue(data.connections);
  for (const key of Object.keys(PROVIDERS) as Provider[]) {
    if (saved[key] === undefined) continue;
    const connection = objectValue(saved[key]);
    for (const field of ['baseUrl', 'model', 'apiKey'] as const) {
      if (typeof connection[field] === 'string') connections[key][field] = connection[field];
    }
  }
  const skills: Skill[] = [];
  if (Array.isArray(data.skills)) for (const rawSkill of data.skills as unknown[]) {
    const skill = objectValue(rawSkill);
    if (typeof skill.id === 'string' && typeof skill.name === 'string' && typeof skill.instructions === 'string' && typeof skill.canWrite === 'boolean') {
      const profile: Skill = { id: skill.id, name: skill.name, instructions: skill.instructions, canWrite: skill.canWrite };
      if (Array.isArray(skill.references)) profile.references = skill.references.map((value: unknown) => {
        const ref = objectValue(value);
        if (typeof ref.path !== 'string' || typeof ref.content !== 'string') throw new Error('Invalid skill reference');
        return { path: ref.path, content: ref.content };
      });
      skills.push(profile);
    }
  }
  const profiles = skills.length ? skills : defaults.skills;
  return { ...defaults, connections, skills: profiles,
    rememberApiKeys: typeof data.rememberApiKeys === 'boolean' ? data.rememberApiKeys : Object.values(connections).some(c => Boolean(c.apiKey)),
    provider: typeof data.provider === 'string' && Object.hasOwn(PROVIDERS, data.provider) ? data.provider as Provider : 'ollama',
    skillId: typeof data.skillId === 'string' && profiles.some(s => s.id === data.skillId) ? data.skillId : profiles[0].id,
    project: typeof data.project === 'string' ? data.project : defaults.project,
    excludedFolders: typeof data.excludedFolders === 'string' ? data.excludedFolders : defaults.excludedFolders,
    toolsEnabled: typeof data.toolsEnabled === 'boolean' ? data.toolsEnabled : defaults.toolsEnabled
  };
}

/** Inputs that authorize an in-flight model request to use the vault. */
export function vaultAccessKey(settings: Settings): string {
  const skill = settings.skills.find(item => item.id === settings.skillId) ?? settings.skills[0];
  const connection = settings.connections[settings.provider];
  return JSON.stringify([settings.project, settings.excludedFolders, settings.toolsEnabled, skill?.id, skill?.canWrite,
    settings.provider, connection.baseUrl, connection.model]);
}

// Session-only credentials stay usable in memory when unrelated settings are saved.
export function persistedSettings(settings: Settings): Settings {
  const data = structuredClone(settings);
  for (const connection of Object.values(data.connections)) connection.apiKey = '';
  return data;
}

type KeyStore = { getSecret(id: string): string | null; setSecret(id: string, value: string): void };

export function storeCredential(store: KeyStore, settings: Settings, provider: Provider): void {
  const id = 'mechape-' + provider + '-credential';
  const { baseUrl, apiKey } = settings.connections[provider];
  const value = settings.rememberApiKeys && apiKey ? JSON.stringify({ baseUrl, apiKey }) : '';
  if ((store.getSecret(id) ?? '') !== value) store.setSecret(id, value);
}

export function restoreCredentials(store: KeyStore, settings: Settings): boolean {
  let migrated = false;
  for (const provider of Object.keys(PROVIDERS) as Provider[]) {
    const connection = settings.connections[provider];
    if (connection.apiKey) {
      storeCredential(store, settings, provider);
      migrated = true;
    } else if (settings.rememberApiKeys) {
      const value = store.getSecret('mechape-' + provider + '-credential');
      if (!value) continue;
      try {
        const saved = objectValue(JSON.parse(value) as unknown);
        if (saved.baseUrl === connection.baseUrl && typeof saved.apiKey === 'string') connection.apiKey = saved.apiKey;
      } catch { /* An invalid entry requires re-entering the key. */ }
    } else {
      storeCredential(store, settings, provider);
    }
  }
  return migrated;
}
