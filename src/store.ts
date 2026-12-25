// ゲスト利用時のローカル保存（IndexedDB）。
// 外部ライブラリを使わず、素のIndexedDB APIでキー・バリューとして保持する。

import { AppBackupData, sanitizeEntry, sanitizeFolder } from './codec';
import {
  CharLimits,
  DEFAULT_CHAR_LIMITS,
  PlotEntry,
  PlotFolder,
  TemplateCollections,
  TemplateKind,
  TextTemplate,
  defaultTemplateCollections,
  normalizeCharLimits,
} from './types';

export interface GuestData {
  entries: PlotEntry[];
  folders: PlotFolder[];
  defaultCharLimits: CharLimits;
  perEntryCharLimits: Record<string, CharLimits>;
}

export const EMPTY_GUEST_DATA: GuestData = {
  entries: [],
  folders: [],
  defaultCharLimits: DEFAULT_CHAR_LIMITS,
  perEntryCharLimits: {},
};

const DB_NAME = 'plot-note-web';
const STORE_NAME = 'kv';
const GUEST_KEY = 'guest-data-v1';
const TEMPLATES_KEY = 'templates-v1';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE_NAME)) {
        req.result.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet(key: string): Promise<unknown> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    tx.oncomplete = () => db.close();
  });
}

async function idbSet(key: string, value: unknown): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(value, key);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => reject(tx.error);
  });
}

async function idbDelete(key: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(key);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadGuestData(): Promise<GuestData> {
  try {
    const raw = await idbGet(GUEST_KEY);
    if (!raw || typeof raw !== 'object') return EMPTY_GUEST_DATA;
    const o = raw as Record<string, unknown>;
    const defaultCharLimits = normalizeCharLimits(
      o.defaultCharLimits as Partial<CharLimits> | undefined,
    );
    const perEntryCharLimits: Record<string, CharLimits> = {};
    if (o.perEntryCharLimits && typeof o.perEntryCharLimits === 'object') {
      for (const [id, v] of Object.entries(
        o.perEntryCharLimits as Record<string, unknown>,
      )) {
        perEntryCharLimits[id] = normalizeCharLimits(
          v as Partial<CharLimits>,
          defaultCharLimits,
        );
      }
    }
    return {
      entries: (Array.isArray(o.entries) ? o.entries : [])
        .map((e) => sanitizeEntry(e))
        .filter((e): e is PlotEntry => e !== null),
      folders: (Array.isArray(o.folders) ? o.folders : [])
        .map((f) => sanitizeFolder(f))
        .filter((f): f is PlotFolder => f !== null),
      defaultCharLimits,
      perEntryCharLimits,
    };
  } catch {
    return EMPTY_GUEST_DATA;
  }
}

export async function saveGuestData(data: GuestData): Promise<void> {
  await idbSet(GUEST_KEY, data);
}

export async function clearGuestData(): Promise<void> {
  await idbDelete(GUEST_KEY);
}

export function guestDataToBackup(data: GuestData): AppBackupData {
  return {
    defaultCharLimits: data.defaultCharLimits,
    perEntryCharLimits: data.perEntryCharLimits,
    folders: data.folders,
    entries: data.entries,
  };
}

// --- テンプレート保存 ---
// Firestoreの settings/preferences は許可キーが限られ、Android版との同期対象でも
// あるため、テンプレートは既存同期を壊さないよう端末内IndexedDBの別キーに保存する
// （ログイン時も同期されず、この端末内のみ）。

function sanitizeTemplate(raw: unknown, fallbackId: string): TextTemplate | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  return {
    id: typeof o.id === 'string' && o.id ? o.id.slice(0, 128) : fallbackId,
    title: typeof o.title === 'string' ? o.title.slice(0, 500) : '',
    content: typeof o.content === 'string' ? o.content.slice(0, 100_000) : '',
  };
}

function sanitizeTemplateList(raw: unknown, kind: TemplateKind): TextTemplate[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const list: TextTemplate[] = [];
  raw.forEach((item, idx) => {
    const t = sanitizeTemplate(item, `${kind.toLowerCase()}-template-${idx}`);
    if (!t || seen.has(t.id)) return;
    seen.add(t.id);
    list.push(t);
  });
  return list;
}

/**
 * テンプレートを読み込む。保存記録が無い初回のみ初期テンプレートを登録して
 * 保存するため、初期テンプレートを削除しても再起動で復活しない。
 */
export async function loadTemplates(): Promise<TemplateCollections> {
  try {
    const raw = await idbGet(TEMPLATES_KEY);
    if (!raw || typeof raw !== 'object') {
      const seeded = defaultTemplateCollections();
      await idbSet(TEMPLATES_KEY, seeded);
      return seeded;
    }
    const o = raw as Record<string, unknown>;
    return {
      PLOT: sanitizeTemplateList(o.PLOT, 'PLOT'),
      PROFILE: sanitizeTemplateList(o.PROFILE, 'PROFILE'),
    };
  } catch {
    return defaultTemplateCollections();
  }
}

export async function saveTemplates(data: TemplateCollections): Promise<void> {
  await idbSet(TEMPLATES_KEY, data);
}
