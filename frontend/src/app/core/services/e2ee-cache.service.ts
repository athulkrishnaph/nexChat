import { Injectable } from '@angular/core';
import { IDBPDatabase, openDB } from 'idb';
import { DecryptedMessagePayload } from '../models/e2ee.model';

const DEVICE_REGISTRY_DB = 'nexchat_device_registry';
const DEVICE_REGISTRY_STORE = 'devices';
const CACHE_META_STORE = 'meta';
const CACHE_MESSAGES_STORE = 'messages';
const CACHE_KEY_ID = 'aes_gcm_cache_key';

interface EncryptedCacheEntry {
  key: string;
  iv: Uint8Array;
  ciphertext: ArrayBuffer;
  updatedAt: number;
}

/**
 * Provides AES-256-GCM encrypted IndexedDB persistence for:
 * - User's local Signal device ID registration (never stored in localStorage)
 * - Decrypted message cache so history persists across page refreshes
 *   without ever sending plaintext to the server.
 */
@Injectable({
  providedIn: 'root'
})
export class E2eeCacheService {
  private registryDbPromise: Promise<IDBPDatabase> | null = null;
  private cacheDb: IDBPDatabase | null = null;
  private cacheKey: CryptoKey | null = null;
  private activeScope: string | null = null;

  async getStoredDeviceId(userId: string): Promise<number | null> {
    const db = await this.getRegistryDb();
    const record = await db.get(DEVICE_REGISTRY_STORE, userId);
    if (typeof record === 'number' && Number.isInteger(record) && record >= 1) {
      return record;
    }
    return null;
  }

  async setStoredDeviceId(userId: string, deviceId: number): Promise<void> {
    const db = await this.getRegistryDb();
    await db.put(DEVICE_REGISTRY_STORE, deviceId, userId);
  }

  async clearStoredDeviceId(userId: string): Promise<void> {
    const db = await this.getRegistryDb();
    await db.delete(DEVICE_REGISTRY_STORE, userId);
  }

  async initializeCache(userId: string, deviceId: number): Promise<void> {
    const scope = `${userId}_d${deviceId}`;
    if (this.activeScope === scope && this.cacheDb && this.cacheKey) {
      return;
    }

    this.closeCache();

    const dbName = `nexchat_e2ee_cache_${scope}`;
    const db = await openDB(dbName, 1, {
      upgrade(upgradeDb) {
        if (!upgradeDb.objectStoreNames.contains(CACHE_META_STORE)) {
          upgradeDb.createObjectStore(CACHE_META_STORE);
        }
        if (!upgradeDb.objectStoreNames.contains(CACHE_MESSAGES_STORE)) {
          upgradeDb.createObjectStore(CACHE_MESSAGES_STORE, { keyPath: 'key' });
        }
      }
    });

    let key = (await db.get(CACHE_META_STORE, CACHE_KEY_ID)) as CryptoKey | undefined;
    if (!key) {
      key = await window.crypto.subtle.generateKey(
        { name: 'AES-GCM', length: 256 },
        false, // non-extractable key inside Web Crypto / IndexedDB
        ['encrypt', 'decrypt']
      );
      await db.put(CACHE_META_STORE, key, CACHE_KEY_ID);
    }

    this.cacheDb = db;
    this.cacheKey = key;
    this.activeScope = scope;
  }

  async savePlaintext(cacheKey: string, payload: DecryptedMessagePayload): Promise<void> {
    if (!this.cacheDb || !this.cacheKey || !cacheKey) {
      return;
    }

    const iv = window.crypto.getRandomValues(new Uint8Array(12));
    const encoded = new TextEncoder().encode(JSON.stringify(payload));
    const ciphertext = await window.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      this.cacheKey,
      encoded
    );

    const entry: EncryptedCacheEntry = {
      key: cacheKey,
      iv,
      ciphertext,
      updatedAt: Date.now()
    };

    await this.cacheDb.put(CACHE_MESSAGES_STORE, entry);
  }

  async getPlaintext(cacheKey: string): Promise<DecryptedMessagePayload | null> {
    if (!this.cacheDb || !this.cacheKey || !cacheKey) {
      return null;
    }

    const entry = (await this.cacheDb.get(CACHE_MESSAGES_STORE, cacheKey)) as
      | EncryptedCacheEntry
      | undefined;

    if (!entry) {
      return null;
    }

    try {
      const ivBuffer = new Uint8Array(entry.iv);
      const decrypted = await window.crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: ivBuffer },
        this.cacheKey,
        entry.ciphertext
      );
      const json = new TextDecoder().decode(decrypted);
      return JSON.parse(json) as DecryptedMessagePayload;
    } catch {
      return null;
    }
  }

  async removePlaintext(cacheKey: string): Promise<void> {
    if (!this.cacheDb || !cacheKey) {
      return;
    }
    await this.cacheDb.delete(CACHE_MESSAGES_STORE, cacheKey);
  }

  async exportAllPlaintexts(): Promise<Record<string, DecryptedMessagePayload>> {
    if (!this.cacheDb || !this.cacheKey) {
      return {};
    }

    const entries = (await this.cacheDb.getAll(CACHE_MESSAGES_STORE)) as EncryptedCacheEntry[];
    const output: Record<string, DecryptedMessagePayload> = {};
    for (const entry of entries) {
      const plain = await this.getPlaintext(entry.key);
      if (plain) {
        output[entry.key] = plain;
      }
    }
    return output;
  }

  async importAllPlaintexts(records: Record<string, DecryptedMessagePayload>): Promise<void> {
    for (const [key, value] of Object.entries(records)) {
      await this.savePlaintext(key, value);
    }
  }

  async clearCache(): Promise<void> {
    if (this.cacheDb) {
      await this.cacheDb.clear(CACHE_MESSAGES_STORE);
    }
  }

  closeCache(): void {
    if (this.cacheDb) {
      this.cacheDb.close();
      this.cacheDb = null;
    }
    this.cacheKey = null;
    this.activeScope = null;
  }

  private getRegistryDb(): Promise<IDBPDatabase> {
    if (!this.registryDbPromise) {
      this.registryDbPromise = openDB(DEVICE_REGISTRY_DB, 1, {
        upgrade(db) {
          if (!db.objectStoreNames.contains(DEVICE_REGISTRY_STORE)) {
            db.createObjectStore(DEVICE_REGISTRY_STORE);
          }
        }
      });
    }
    return this.registryDbPromise;
  }
}
