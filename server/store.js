// Przechowywanie danych Jarvisa.
// - Na hostingu: Upstash Redis (REST) – dane przetrwają restart i nowe wdrożenie.
// - Lokalnie: plik data/state.json.
// Cały stan to jeden obiekt JSON trzymany pod jednym kluczem; przy jednym użytkowniku to wystarcza.

import { readFile, writeFile, mkdir, unlink } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const KEY = 'jarvis:state';
const DOC_PREFIX = 'jarvis:kb:';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const FILE = join(ROOT, 'data', 'state.json');

export function emptyState() {
  return {
    version: 1,
    owner: null, // { telegramId, chatId, name }
    tasks: [], // { id, text, status: 'todo'|'done', createdAt, doneAt }
    expenses: [], // { id, amount, desc, category, business, at }
    events: [], // { id, text, at, notified: false }
    reminders: [], // { id, text, at, sent: false }
    notes: [], // { id, text, at }
    memory: [], // pamięć długotrwała: { id, text, at } – fakty o szefie, ludziach, projektach
    chat: [], // ostatnie wiadomości: { role: 'user'|'assistant', text, at }
    kb: [], // indeks bazy wiedzy: { id, title, type, tags, size, preview, createdAt, updatedAt } – treść osobno (getDoc)
    settings: {
      briefingTime: '07:30',
      summaryTime: '21:00',
      briefingEnabled: true,
      summaryEnabled: true,
    },
    seeds: {}, // wiedza wbudowana: plik → { docId, hash }
    github: { repos: {}, lastSync: null, lastError: null }, // repo → { docId, pushedAt, syncedAt }
    meta: { lastBriefing: null, lastSummary: null },
    nextId: 1,
  };
}

class UpstashBackend {
  constructor(url, token) {
    this.url = url.replace(/\/$/, '');
    this.token = token;
    this.name = 'upstash';
  }
  async cmd(args) {
    const res = await fetch(this.url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
    });
    if (!res.ok) throw new Error(`Upstash ${res.status}: ${await res.text()}`);
    const body = await res.json();
    if (body.error) throw new Error(`Upstash: ${body.error}`);
    return body.result;
  }
  async load() {
    const raw = await this.cmd(['GET', KEY]);
    return raw ? JSON.parse(raw) : null;
  }
  async save(state) {
    await this.cmd(['SET', KEY, JSON.stringify(state)]);
  }
  // Dokumenty bazy wiedzy trzymamy pod osobnymi kluczami, żeby główny stan był mały
  async getDoc(id) {
    const raw = await this.cmd(['GET', `${DOC_PREFIX}${id}`]);
    return raw ? JSON.parse(raw) : null;
  }
  async setDoc(id, doc) {
    await this.cmd(['SET', `${DOC_PREFIX}${id}`, JSON.stringify(doc)]);
  }
  async delDoc(id) {
    await this.cmd(['DEL', `${DOC_PREFIX}${id}`]);
  }
}

class FileBackend {
  constructor(file = FILE) {
    this.file = file;
    this.name = 'file';
  }
  async load() {
    try {
      return JSON.parse(await readFile(this.file, 'utf8'));
    } catch (e) {
      if (e.code === 'ENOENT') return null;
      throw e;
    }
  }
  async save(state) {
    await mkdir(dirname(this.file), { recursive: true });
    await writeFile(this.file, JSON.stringify(state, null, 2));
  }
  docFile(id) {
    return join(dirname(this.file), 'kb', `${Number(id)}.json`);
  }
  async getDoc(id) {
    try {
      return JSON.parse(await readFile(this.docFile(id), 'utf8'));
    } catch (e) {
      if (e.code === 'ENOENT') return null;
      throw e;
    }
  }
  async setDoc(id, doc) {
    await mkdir(dirname(this.docFile(id)), { recursive: true });
    await writeFile(this.docFile(id), JSON.stringify(doc));
  }
  async delDoc(id) {
    await unlink(this.docFile(id)).catch(() => {});
  }
}

export class Store {
  constructor(backend) {
    this.backend = backend;
    this.state = emptyState();
    this._timer = null;
    this._saving = Promise.resolve();
  }

  static fromEnv(env = process.env) {
    const { UPSTASH_REDIS_REST_URL: url, UPSTASH_REDIS_REST_TOKEN: token } = env;
    return new Store(url && token ? new UpstashBackend(url, token) : new FileBackend());
  }

  get backendName() {
    return this.backend.name;
  }

  async load() {
    const loaded = await this.backend.load();
    // Uzupełnij brakujące pola, gdy stan pochodzi ze starszej wersji
    const base = emptyState();
    this.state = loaded
      ? { ...base, ...loaded, settings: { ...base.settings, ...loaded.settings }, meta: { ...base.meta, ...loaded.meta } }
      : base;
    return this.state;
  }

  newId() {
    return this.state.nextId++;
  }

  getDoc(id) {
    return this.backend.getDoc(id);
  }
  setDoc(id, doc) {
    return this.backend.setDoc(id, doc);
  }
  delDoc(id) {
    return this.backend.delDoc(id);
  }

  /** Zapis z małym opóźnieniem, żeby seria zmian dała jeden zapis. */
  save() {
    clearTimeout(this._timer);
    this._timer = setTimeout(() => this.flush(), 200);
  }

  flush() {
    clearTimeout(this._timer);
    const snapshot = JSON.parse(JSON.stringify(this.state));
    this._saving = this._saving
      .then(() => this.backend.save(snapshot))
      .catch((e) => console.error('[store] błąd zapisu:', e.message));
    return this._saving;
  }
}

/** Magazyn w pamięci – do testów. */
export class MemoryBackend {
  constructor(initial = null) {
    this.data = initial;
    this.docs = new Map();
    this.name = 'memory';
  }
  async getDoc(id) {
    return this.docs.get(Number(id)) ?? null;
  }
  async setDoc(id, doc) {
    this.docs.set(Number(id), doc);
  }
  async delDoc(id) {
    this.docs.delete(Number(id));
  }
  async load() {
    return this.data;
  }
  async save(state) {
    this.data = state;
  }
}
