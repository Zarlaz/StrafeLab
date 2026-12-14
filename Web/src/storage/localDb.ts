import type {
  DuelEvent,
  FlickEvent,
  MatchBookmark,
  MatchChatMessage,
  MatchRecord,
  MatchTimelineEvent,
  MatchVoiceSegment,
  ParsedPlayerInfo,
  ReplayBlindEvent,
  ReplayRoundData,
  ReplayUtilityEvent,
  SavedStrat,
  ShotEvent
} from '../api/client';

export interface PlayerRoundHabitRecord {
  round: number;
  steamId: string;
  unusedUtilityValue: number;
  enemiesBlinded: number;
  enemyBlindSec: number;
  teamFlashes: number;
  selfFlashes: number;
  tradeKills: number;
  untradedDeaths: number;
  avgTtdMs: number;
  tapCount: number;
  burstCount: number;
  sprayCount: number;
}

export interface StoredShot extends ShotEvent {
  steamId: string;
  lossStreak: number;
  didHit: boolean;
  wasHeadshot: boolean;
}

export interface StoredFlick extends FlickEvent {
  steamId: string;
  lossStreak: number;
}

export interface StoredDuel extends DuelEvent {
  playerSteamId: string;
  enemySteamId: string;
  lossStreak: number;
}

export interface StoredMatchBundle {
  id: number;
  match: MatchRecord;
  players: ParsedPlayerInfo[];
  shots: StoredShot[];
  flicks: StoredFlick[];
  duels: StoredDuel[];
  replayRounds: ReplayRoundData[];
  timelineEvents: MatchTimelineEvent[];
  replayUtilities: ReplayUtilityEvent[];
  replayBlinds: ReplayBlindEvent[];
  chatMessages: MatchChatMessage[];
  voiceSegments: MatchVoiceSegment[];
  roundHabits: PlayerRoundHabitRecord[];
  roundWinners: Record<string, number>;
}

const DB_NAME = 'cs2analyzer_stateless_v1';
const DB_VERSION = 1;

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('matches')) {
        const s = db.createObjectStore('matches', { keyPath: 'id' });
        s.createIndex('fileHash', 'match.fileHash', { unique: false });
      }
      if (!db.objectStoreNames.contains('voiceBlobs')) {
        db.createObjectStore('voiceBlobs', { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains('strats')) {
        const s = db.createObjectStore('strats', { keyPath: 'id', autoIncrement: true });
        s.createIndex('mapName', 'mapName', { unique: false });
      }
      if (!db.objectStoreNames.contains('bookmarks')) {
        const s = db.createObjectStore('bookmarks', { keyPath: 'id', autoIncrement: true });
        s.createIndex('matchId', 'matchId', { unique: false });
      }
      if (!db.objectStoreNames.contains('settings')) {
        db.createObjectStore('settings', { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function txReq<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export const localDb = {
  async getAllMatches(): Promise<StoredMatchBundle[]> {
    const db = await openDb();
    const tx = db.transaction('matches', 'readonly');
    const all = await txReq<StoredMatchBundle[]>(tx.objectStore('matches').getAll());
    return all.sort((a, b) => new Date(b.match.playedAt).getTime() - new Date(a.match.playedAt).getTime());
  },

  async getMatch(id: number): Promise<StoredMatchBundle | undefined> {
    const db = await openDb();
    const tx = db.transaction('matches', 'readonly');
    return txReq<StoredMatchBundle | undefined>(tx.objectStore('matches').get(id));
  },

  async saveMatchBundle(
    bundle: Omit<StoredMatchBundle, 'id'>,
    voiceBlobs?: Map<number, Blob>
  ): Promise<number> {
    const db = await openDb();
    const tx = db.transaction(['matches', 'voiceBlobs'], 'readwrite');
    const mStore = tx.objectStore('matches');

    // Fast key-only lookup (avoids reading megabytes of existing replay bundles from IndexedDB!)
    let existingId: number | undefined;
    if (bundle.match.fileHash) {
      const foundKey = await txReq<IDBValidKey | undefined>(mStore.index('fileHash').getKey(bundle.match.fileHash));
      if (typeof foundKey === 'number') existingId = foundKey;
    }
    let id = existingId ?? 1;
    if (existingId === undefined) {
      const allKeys = await txReq<IDBValidKey[]>(mStore.getAllKeys());
      let maxId = 0;
      for (const k of allKeys) if (typeof k === 'number' && k > maxId) maxId = k;
      id = maxId + 1;
    }

    // Stamp IDs in-place without allocating duplicate arrays
    bundle.match.id = id;
    for (let i = 0; i < bundle.shots.length; i++) { bundle.shots[i].id = i + 1; bundle.shots[i].matchId = id; }
    for (let i = 0; i < bundle.flicks.length; i++) { bundle.flicks[i].id = i + 1; bundle.flicks[i].matchId = id; }
    for (let i = 0; i < bundle.duels.length; i++) { bundle.duels[i].id = i + 1; bundle.duels[i].matchId = id; }
    for (let i = 0; i < bundle.replayRounds.length; i++) { bundle.replayRounds[i].matchId = id; }
    for (let i = 0; i < bundle.timelineEvents.length; i++) { bundle.timelineEvents[i].id = i + 1; }
    for (let i = 0; i < bundle.replayUtilities.length; i++) { bundle.replayUtilities[i].id = i + 1; }
    for (let i = 0; i < bundle.replayBlinds.length; i++) { bundle.replayBlinds[i].id = i + 1; }
    for (let i = 0; i < bundle.chatMessages.length; i++) { bundle.chatMessages[i].id = i + 1; }
    for (let i = 0; i < bundle.voiceSegments.length; i++) {
      bundle.voiceSegments[i].id = id * 100000 + i + 1;
      bundle.voiceSegments[i].matchId = id;
    }

    const normalized: StoredMatchBundle = { ...(bundle as StoredMatchBundle), id };
    mStore.put(normalized);

    if (voiceBlobs && voiceBlobs.size > 0) {
      const vStore = tx.objectStore('voiceBlobs');
      voiceBlobs.forEach((blob, idx) => {
        const segId = id * 100000 + idx + 1;
        vStore.put({ key: String(segId), matchId: id, blob });
      });
    }

    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return id;
  },

  async updateMatchNote(id: number, note: string): Promise<void> {
    const bundle = await this.getMatch(id);
    if (!bundle) return;
    const baseLabel = bundle.match.dropdownLabel.split(' — ')[0];
    bundle.match.customNote = note;
    bundle.match.dropdownLabel = note.trim() ? `${baseLabel} — ${note.trim()}` : baseLabel;
    const db = await openDb();
    const tx = db.transaction('matches', 'readwrite');
    tx.objectStore('matches').put(bundle);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  },

  async deleteMatch(id: number): Promise<void> {
    const bundle = await this.getMatch(id);
    const db = await openDb();
    const tx = db.transaction(['matches', 'bookmarks', 'voiceBlobs'], 'readwrite');
    tx.objectStore('matches').delete(id);
    const bms = await txReq<MatchBookmark[]>(tx.objectStore('bookmarks').index('matchId').getAll(id));
    for (const bm of bms) tx.objectStore('bookmarks').delete(bm.id);
    if (bundle) {
      const vStore = tx.objectStore('voiceBlobs');
      for (const seg of bundle.voiceSegments) {
        vStore.delete(String(seg.id));
      }
    }
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  },

  async clearAll(): Promise<void> {
    const db = await openDb();
    const tx = db.transaction(['matches', 'voiceBlobs', 'bookmarks'], 'readwrite');
    tx.objectStore('matches').clear();
    tx.objectStore('voiceBlobs').clear();
    tx.objectStore('bookmarks').clear();
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  },

  async getVoiceBlob(segmentId: number): Promise<Blob | null> {
    const db = await openDb();
    const tx = db.transaction('voiceBlobs', 'readonly');
    const rec = await txReq<{ key: string; blob: Blob } | undefined>(
      tx.objectStore('voiceBlobs').get(String(segmentId))
    );
    return rec?.blob ?? null;
  },

  async getSetting(key: string): Promise<string> {
    const db = await openDb();
    const tx = db.transaction('settings', 'readonly');
    const rec = await txReq<{ key: string; value: string } | undefined>(tx.objectStore('settings').get(key));
    return rec?.value ?? '';
  },

  async setSetting(key: string, value: string): Promise<void> {
    const db = await openDb();
    const tx = db.transaction('settings', 'readwrite');
    tx.objectStore('settings').put({ key, value });
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  },

  async getStrats(mapName: string): Promise<SavedStrat[]> {
    const db = await openDb();
    const tx = db.transaction('strats', 'readonly');
    return txReq<SavedStrat[]>(tx.objectStore('strats').index('mapName').getAll(mapName));
  },

  async saveStrat(mapName: string, name: string, side: string, strokesJson: string): Promise<number> {
    const db = await openDb();
    const tx = db.transaction('strats', 'readwrite');
    const id = await txReq<IDBValidKey>(
      tx.objectStore('strats').add({
        mapName,
        name,
        side,
        strokesJson,
        createdAt: new Date().toISOString()
      })
    );
    return Number(id);
  },

  async deleteStrat(id: number): Promise<void> {
    const db = await openDb();
    const tx = db.transaction('strats', 'readwrite');
    tx.objectStore('strats').delete(id);
  },

  async getBookmarks(matchId: number): Promise<MatchBookmark[]> {
    const db = await openDb();
    const tx = db.transaction('bookmarks', 'readonly');
    return txReq<MatchBookmark[]>(tx.objectStore('bookmarks').index('matchId').getAll(matchId));
  },

  async addBookmark(matchId: number, round: number, tick: number, note: string): Promise<number> {
    const db = await openDb();
    const tx = db.transaction('bookmarks', 'readwrite');
    const id = await txReq<IDBValidKey>(
      tx.objectStore('bookmarks').add({
        matchId,
        round,
        tick,
        note,
        createdAt: new Date().toISOString()
      })
    );
    return Number(id);
  },

  async deleteBookmark(id: number): Promise<void> {
    const db = await openDb();
    const tx = db.transaction('bookmarks', 'readwrite');
    tx.objectStore('bookmarks').delete(id);
  },

  async exportBackupJson(): Promise<string> {
    const matches = await this.getAllMatches();
    const db = await openDb();
    const tx = db.transaction(['strats', 'bookmarks', 'settings'], 'readonly');
    const strats = await txReq<SavedStrat[]>(tx.objectStore('strats').getAll());
    const bookmarks = await txReq<MatchBookmark[]>(tx.objectStore('bookmarks').getAll());
    const settings = await txReq<{ key: string; value: string }[]>(tx.objectStore('settings').getAll());
    return JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), matches, strats, bookmarks, settings });
  },

  async importBackupJson(rawJson: string): Promise<{ matches: number; strats: number; bookmarks: number }> {
    const parsed = JSON.parse(rawJson);
    const db = await openDb();
    const tx = db.transaction(['matches', 'strats', 'bookmarks', 'settings'], 'readwrite');
    const mList: StoredMatchBundle[] = Array.isArray(parsed.matches) ? parsed.matches : [];
    const sList: SavedStrat[] = Array.isArray(parsed.strats) ? parsed.strats : [];
    const bList: MatchBookmark[] = Array.isArray(parsed.bookmarks) ? parsed.bookmarks : [];
    const setList: { key: string; value: string }[] = Array.isArray(parsed.settings) ? parsed.settings : [];

    for (const m of mList) tx.objectStore('matches').put(m);
    for (const s of sList) tx.objectStore('strats').put(s);
    for (const b of bList) tx.objectStore('bookmarks').put(b);
    for (const st of setList) tx.objectStore('settings').put(st);

    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return { matches: mList.length, strats: sList.length, bookmarks: bList.length };
  }
};
