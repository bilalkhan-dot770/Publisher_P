import { CURRENT_PARSER_VERSION, LinkedSheet } from '../types/affiliate';
import { inferMetaFromTitle } from '../services/sheetsApi';

export const STORAGE_SHEETS_KEY = 'affiliatepulse_sheets_v1';
export const STORAGE_SHEETS_MANIFEST_KEY = 'affiliatepulse_sheets_manifest_v1';

const IDB_NAME = 'affiliatepulse_db';
const IDB_VERSION = 1;
const IDB_STORE = 'sheets';

// Lightweight metadata record saved in localStorage so the list of linked
// Google Sheets can never be dropped by the ~5 MB localStorage quota limit.
interface SheetManifestEntry {
  id: string;
  sourceType: LinkedSheet['sourceType'];
  spreadsheetId?: string;
  url?: string;
  name: string;
  network: string;
  region: string;
  currency: string;
  addedAt: string;
  lastSyncedAt?: string;
  parserVersion?: number;
}

const MAX_LEGACY_LOCALSTORAGE_CHARS = 2_000_000;

export function sanitizeSheet(s: LinkedSheet): LinkedSheet {
  let updated = s;
  if (s.region === 'Global' || s.region === 'Auto-detect') {
    const inf = inferMetaFromTitle(s.name);
    if (inf.region || inf.network || inf.currency) {
      updated = {
        ...updated,
        network:
          s.network === 'Custom' || s.network === 'Auto-detect'
            ? inf.network || s.network
            : s.network,
        region: inf.region || s.region,
        currency: inf.currency || s.currency,
      };
    }
  }

  const cleanPubs = (updated.publisherRows || []).filter(
    (r) => !/^\d+\.\d+$/.test(String(r.publisherName || '').trim())
  );
  const cleanSummary = (updated.summaryRows || []).filter(
    (r) =>
      r.totalRevenue > 0 ||
      r.totalCommission > 0 ||
      r.totalClicks > 0 ||
      r.transactions > 0 ||
      r.publishersWithSales > 0
  );

  const isAwinDeSheet =
    updated.network === 'AWIN' &&
    (updated.region === 'DE' ||
      ((updated.region === 'Global' || updated.region === 'Auto-detect') &&
        (updated.name.includes('11684') ||
          cleanPubs.filter(
            (r) =>
              /\bgmbh\b|\-\s*de\b|atolls\s*de|alleaktionscode/i.test(
                r.publisherName
              ) ||
              r.country === 'DE' ||
              r.country === 'Germany'
          ).length >= 2)));
  if (isAwinDeSheet) {
    updated = {
      ...updated,
      region: 'DE',
      currency: '€',
    };
  }

  const isOutdated = (updated.parserVersion || 1) < CURRENT_PARSER_VERSION;
  const resolvedSyncStatus =
    updated.syncStatus === 'syncing'
      ? updated.lastSyncedAt
        ? 'synced'
        : 'idle'
      : updated.syncStatus;

  const hasNoRows =
    updated.sourceType === 'google_sheet' &&
    cleanPubs.length === 0 &&
    cleanSummary.length === 0;

  return {
    ...updated,
    syncStatus: resolvedSyncStatus,
    summaryRows: cleanSummary,
    publisherRows: cleanPubs,
    needsResync:
      updated.needsResync ||
      hasNoRows ||
      (updated.sourceType === 'google_sheet' && isOutdated),
  };
}

function getSheetIdentityKey(s: Pick<LinkedSheet, 'id' | 'sourceType' | 'spreadsheetId'>): string {
  if (s.sourceType === 'google_sheet' && s.spreadsheetId) {
    return `gs:${s.spreadsheetId.trim()}`;
  }
  return `id:${s.id}`;
}

function toManifestEntry(s: LinkedSheet): SheetManifestEntry {
  return {
    id: s.id,
    sourceType: s.sourceType,
    spreadsheetId: s.spreadsheetId,
    url: s.url,
    name: s.name,
    network: s.network,
    region: s.region,
    currency: s.currency,
    addedAt: s.addedAt,
    lastSyncedAt: s.lastSyncedAt,
    parserVersion: s.parserVersion,
  };
}

function manifestEntryToShellSheet(entry: SheetManifestEntry): LinkedSheet {
  return sanitizeSheet({
    id: entry.id,
    sourceType: entry.sourceType,
    spreadsheetId: entry.spreadsheetId,
    url: entry.url,
    name: entry.name || 'Untitled Sheet',
    network: entry.network || 'Auto-detect',
    region: entry.region || 'Auto-detect',
    currency: entry.currency || 'Auto',
    addedAt: entry.addedAt || new Date().toISOString(),
    lastSyncedAt: entry.lastSyncedAt,
    syncStatus: 'idle',
    parserVersion: entry.parserVersion,
    needsResync: entry.sourceType === 'google_sheet',
    summaryRows: [],
    publisherRows: [],
    tabs: [],
  });
}

function readLegacyLocalStorageSheets(): LinkedSheet[] {
  try {
    const raw = localStorage.getItem(STORAGE_SHEETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((s: LinkedSheet) => s && s.id && s.id !== 'attached-awin-11684')
      .map((s: LinkedSheet) => sanitizeSheet(s));
  } catch {
    return [];
  }
}

function readManifestEntries(): SheetManifestEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_SHEETS_MANIFEST_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (e: SheetManifestEntry) => e && e.id && e.id !== 'attached-awin-11684'
    );
  } catch {
    return [];
  }
}

function writeManifestEntries(sheets: LinkedSheet[]): void {
  try {
    const manifest = sheets
      .filter((s) => s.id !== 'attached-awin-11684')
      .map(toManifestEntry);
    localStorage.setItem(STORAGE_SHEETS_MANIFEST_KEY, JSON.stringify(manifest));
  } catch {
    // Manifest is tiny (~1-10 KB); ignore if storage is completely unavailable
  }
}

function openSheetsDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readIdbSheets(): Promise<LinkedSheet[]> {
  const db = await openSheetsDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.getAll();
      req.onsuccess = () => {
        const rows = Array.isArray(req.result) ? req.result : [];
        db.close();
        resolve(
          rows
            .filter((s: LinkedSheet) => s && s.id && s.id !== 'attached-awin-11684')
            .map((s: LinkedSheet) => sanitizeSheet(s))
        );
      };
      req.onerror = () => {
        db.close();
        resolve([]);
      };
    } catch {
      db.close();
      resolve([]);
    }
  });
}

async function writeIdbSheets(sheets: LinkedSheet[]): Promise<boolean> {
  const db = await openSheetsDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.clear();
      for (const sheet of sheets) {
        if (sheet.id === 'attached-awin-11684') continue;
        store.put(sheet);
      }
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
      tx.onabort = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

function sheetRichnessScore(s: LinkedSheet): number {
  const pubCount = s.publisherRows?.length || 0;
  const sumCount = s.summaryRows?.length || 0;
  const dailyCount = s.dailyRows?.length || 0;
  const syncedBonus = s.lastSyncedAt ? 1000 : 0;
  return syncedBonus + pubCount * 10 + sumCount * 20 + dailyCount;
}

function pickBetterSheet(a: LinkedSheet, b: LinkedSheet): LinkedSheet {
  const timeA = a.lastSyncedAt ? Date.parse(a.lastSyncedAt) || 0 : 0;
  const timeB = b.lastSyncedAt ? Date.parse(b.lastSyncedAt) || 0 : 0;
  const scoreA = sheetRichnessScore(a);
  const scoreB = sheetRichnessScore(b);

  if (scoreB > 0 && scoreA === 0) return b;
  if (scoreA > 0 && scoreB === 0) return a;
  if (timeB !== timeA) return timeB > timeA ? b : a;
  return scoreB >= scoreA ? b : a;
}

/**
 * Merges multiple lists of LinkedSheets without losing any linked sheet.
 * Deduplicates Google Sheets by spreadsheetId and keeps the richest/newest copy.
 */
export function mergeSheetsPreservingAll(
  ...groups: LinkedSheet[][]
): LinkedSheet[] {
  const byKey = new Map<string, LinkedSheet>();
  for (const group of groups) {
    for (const raw of group) {
      if (!raw || !raw.id || raw.id === 'attached-awin-11684') continue;
      const sheet = sanitizeSheet(raw);
      const key = getSheetIdentityKey(sheet);
      const existing = byKey.get(key);
      if (!existing) {
        byKey.set(key, sheet);
      } else {
        byKey.set(key, pickBetterSheet(existing, sheet));
      }
    }
  }
  return Array.from(byKey.values()).sort((a, b) => {
    const ta = Date.parse(a.addedAt || '') || 0;
    const tb = Date.parse(b.addedAt || '') || 0;
    return ta - tb;
  });
}

/**
 * Synchronous initial load from legacy localStorage + tiny manifest
 * so the UI never flashes empty on first paint.
 */
export function loadInitialSheetsSync(): LinkedSheet[] {
  const legacy = readLegacyLocalStorageSheets();
  const manifestShells = readManifestEntries()
    .filter((e) => e.sourceType === 'google_sheet')
    .map(manifestEntryToShellSheet);
  return mergeSheetsPreservingAll(legacy, manifestShells);
}

/**
 * Full async hydration from IndexedDB merged with legacy localStorage
 * and the lightweight manifest. Never drops any linked sheet.
 */
export async function loadAllSheetsFromStorage(): Promise<LinkedSheet[]> {
  const [idbSheets, legacySheets, manifestEntries] = await Promise.all([
    readIdbSheets(),
    Promise.resolve(readLegacyLocalStorageSheets()),
    Promise.resolve(readManifestEntries()),
  ]);

  const manifestShells = manifestEntries
    .filter((e) => e.sourceType === 'google_sheet')
    .map(manifestEntryToShellSheet);

  return mergeSheetsPreservingAll(idbSheets, legacySheets, manifestShells);
}

/**
 * Persists all sheets to IndexedDB (hundreds of MB quota) and ALWAYS saves
 * the tiny URL/metadata manifest in localStorage so links never vanish.
 * Frees up bloated legacy localStorage key once IndexedDB succeeds so
 * outreach/emails/bonuses/settings never hit QuotaExceededError either.
 */
export async function persistSheets(sheets: LinkedSheet[]): Promise<{
  idbOk: boolean;
  manifestOk: boolean;
}> {
  let manifestOk = false;
  try {
    const manifest = sheets
      .filter((s) => s.id !== 'attached-awin-11684')
      .map(toManifestEntry);
    localStorage.setItem(STORAGE_SHEETS_MANIFEST_KEY, JSON.stringify(manifest));
    manifestOk = true;
  } catch {
    manifestOk = false;
  }

  const idbOk = await writeIdbSheets(sheets);

  if (idbOk) {
    // Once IndexedDB holds the complete dataset safely, free legacy localStorage
    // space if it would consume > 2 MB (keeps outreach/emails/settings safe).
    try {
      const serialized = JSON.stringify(sheets);
      if (serialized.length <= MAX_LEGACY_LOCALSTORAGE_CHARS) {
        localStorage.setItem(STORAGE_SHEETS_KEY, serialized);
      } else {
        localStorage.removeItem(STORAGE_SHEETS_KEY);
      }
    } catch {
      try {
        localStorage.removeItem(STORAGE_SHEETS_KEY);
      } catch {
        // ignore
      }
    }
  } else {
    // IndexedDB unavailable — best-effort fallback to localStorage
    try {
      localStorage.setItem(STORAGE_SHEETS_KEY, JSON.stringify(sheets));
    } catch {
      // At least the manifest was attempted above
    }
  }

  return { idbOk, manifestOk };
}

export { writeManifestEntries };
