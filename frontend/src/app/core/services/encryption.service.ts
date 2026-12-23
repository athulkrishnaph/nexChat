import { Injectable, signal } from '@angular/core';
import type {
  DefaultSignalProtocolClient,
  PreKeyRotationResult,
  ProtocolAddress as ProtocolAddressType
} from '@open-e2ee/signal-protocol-sdk';
import type {
  Ciphertext,
  CompositeIdentityV1,
  PreKeyBundle,
  PublicKey,
  Signature
} from '@open-e2ee/signal-protocol-sdk/keys';
import type { IndexedDbSignalProtocolStore } from '@open-e2ee/signal-protocol-sdk/local/store/web';
import type {
  DeviceInfo as SdkDeviceInfo,
  PreKeyInventory as SdkPreKeyInventory,
  PreKeyPublicationPlan,
  PreKeyUpload,
  SignalProtocolRelayServer,
  Unsubscribe
} from '@open-e2ee/signal-protocol-sdk/remote/signal-relay/types';
import type { EncryptionError, EncryptionErrorCode } from '@open-e2ee/signal-protocol-sdk/types';
import type { Base64 } from '@open-e2ee/signal-protocol-sdk/types/utils';

type LoadedSignalSdk = {
  sdk: typeof import('@open-e2ee/signal-protocol-sdk');
  webStore: typeof import('@open-e2ee/signal-protocol-sdk/local/store/web');
  sdkTypes: typeof import('@open-e2ee/signal-protocol-sdk/types');
  utils: typeof import('@open-e2ee/signal-protocol-sdk/types/utils');
};
import { firstValueFrom } from 'rxjs';
import { Conversation, Message } from '../../features/chat/models/chat.model';
import {
  DecryptedMessagePayload,
  EncryptedAttachmentPointer,
  EncryptedEnvelopePayload,
  IdentityMismatchAlert,
  IdentityNamespace,
  RegisteredDevice,
  SafetyNumberInfo,
  WireMessageType
} from '../models/e2ee.model';
import { AuthStateService } from './auth-state.service';
import { E2eeCacheService } from './e2ee-cache.service';
import { KeyManagementService } from './key-management.service';

const MAX_RETRIES_FOR_PREKEY_INIT = 2;

export interface EncryptedBackupPackage {
  version: 1;
  userId: string;
  deviceId: number;
  salt: string;
  iv: string;
  ciphertext: string;
  createdAt: string;
}

/**
 * Provides genuine Signal Protocol (PQXDH + Double/Triple Ratchet) E2EE
 * for outgoing/incoming messages and AES-GCM encrypted file attachments.
 */
@Injectable({
  providedIn: 'root'
})
export class EncryptionService {
  private client: DefaultSignalProtocolClient | null = null;
  private store: IndexedDbSignalProtocolStore | null = null;
  private loadedSdk: LoadedSignalSdk | null = null;
  private activeUserId: string | null = null;
  private activeDeviceId: number | null = null;
  private initPromise: Promise<void> | null = null;
  private decryptedAttachmentUrlCache = new Map<string, string>();
  private readonly fingerprintSignal = signal<string>('');

  readonly localFingerprint = this.fingerprintSignal.asReadonly();

  constructor(
    private readonly authState: AuthStateService,
    private readonly keyManagement: KeyManagementService,
    private readonly cache: E2eeCacheService
  ) {}

  get currentDeviceId(): number | null {
    return this.activeDeviceId;
  }

  async ensureInitialized(): Promise<void> {
    const userId = this.authState.currentUserId();
    if (!userId) {
      return;
    }

    if (this.client && this.activeUserId === userId) {
      return;
    }

    if (this.initPromise) {
      return this.initPromise;
    }

    this.initPromise = this.initializeForUser(userId).finally(() => {
      this.initPromise = null;
    });

    return this.initPromise;
  }

  private async getSdk(): Promise<LoadedSignalSdk> {
    if (!this.loadedSdk) {
      const [sdk, webStore, sdkTypes, utils] = await Promise.all([
        import('@open-e2ee/signal-protocol-sdk'),
        import('@open-e2ee/signal-protocol-sdk/local/store/web'),
        import('@open-e2ee/signal-protocol-sdk/types'),
        import('@open-e2ee/signal-protocol-sdk/types/utils')
      ]);
      this.loadedSdk = { sdk, webStore, sdkTypes, utils };
    }
    return this.loadedSdk;
  }

  private async initializeForUser(userId: string): Promise<void> {
    this.keyManagement.setStatus('initializing');
    this.keyManagement.setError(null);

    try {
      const { sdk, webStore } = await this.getSdk();
      let deviceId = await this.cache.getStoredDeviceId(userId);
      if (!deviceId) {
        deviceId = await firstValueFrom(this.keyManagement.allocateDeviceId());
        await this.cache.setStoredDeviceId(userId, deviceId);
      }

      const ownDevices = await firstValueFrom(this.keyManagement.getOwnDevices());
      const existingRecord = ownDevices.find((d) => d.deviceId === deviceId);
      if (existingRecord?.status === 'revoked') {
        this.keyManagement.setDeviceId(deviceId);
        this.keyManagement.setStatus('revoked');
        this.keyManagement.setError('This device has been revoked from your account.');
        return;
      }

      const store = new webStore.IndexedDbSignalProtocolStore();
      const scopedName = `nexchat_signal_${userId}_d${deviceId}`;
      Object.assign(store, { dbName: scopedName, storeIdentity: scopedName });
      await store.initialize();
      await this.cache.initializeCache(userId, deviceId);

      const relay = this.createRelayAdapter(userId, deviceId);

      const client = await sdk.DefaultSignalProtocolClient.create(userId, {
        deviceId,
        storage: store,
        relay,
        hooks: {
          onIdentityChanged: (event) => {
            const alert: IdentityMismatchAlert = {
              userId: event.userId,
              deviceId: 1,
              message:
                'Security alert: This contact’s encryption identity key changed. Verify their safety number before trusting the new key.',
              detectedAt: Date.now()
            };
            this.keyManagement.setIdentityMismatch(alert);
          }
        }
      });

      this.store = store;
      this.client = client;
      this.activeUserId = userId;
      this.activeDeviceId = deviceId;
      this.keyManagement.setDeviceId(deviceId);
      this.keyManagement.setStatus('ready');

      const identityKey = await store.getIdentityKey('aci');
      if (identityKey) {
        const commitment = sdk.safety.generateCompositeSafetyNumber(
          {
            version: 1,
            x25519PublicKey: identityKey.dhKey.publicKey,
            ed25519PublicKey: identityKey.signingKey.publicKey
          },
          {
            version: 1,
            x25519PublicKey: identityKey.dhKey.publicKey,
            ed25519PublicKey: identityKey.signingKey.publicKey
          },
          userId,
          userId,
          'aci'
        );
        this.fingerprintSignal.set(commitment.numeric.slice(0, 29));
      }

      // Trigger background prekey check/rotation (no-op if keys are fresh)
      void this.refreshAndReplenishIfNeeded();
    } catch (err) {
      this.keyManagement.setStatus('error');
      this.keyManagement.setError(
        err instanceof Error ? err.message : 'Failed to initialize E2EE keys.'
      );
      throw err;
    }
  }

  async refreshAndReplenishIfNeeded(): Promise<PreKeyRotationResult | null> {
    if (!this.client || !this.activeDeviceId) {
      return null;
    }
    try {
      const result = await this.client.rotatePreKeys();
      await firstValueFrom(this.keyManagement.getOwnDevices());
      return result;
    } catch {
      return null;
    }
  }

  async rotatePreKeysNow(): Promise<PreKeyRotationResult | null> {
    await this.ensureInitialized();
    if (!this.client || !this.store || !this.activeUserId || !this.activeDeviceId) {
      return null;
    }
    const result = await this.client.rotatePreKeys();
    // Always ensure fresh inventory snapshot is loaded into signal state
    await firstValueFrom(this.keyManagement.getPreKeyInventory(this.activeDeviceId, 'aci'));
    return result;
  }

  async encryptForConversation(
    conversation: Conversation,
    payload: DecryptedMessagePayload,
    providedClientMessageId?: string
  ): Promise<{
    clientMessageId: string;
    senderDeviceId: number;
    envelopes: EncryptedEnvelopePayload[];
  }> {
    await this.ensureInitialized();

    if (!this.client || !this.store || !this.activeUserId || !this.activeDeviceId) {
      throw new Error('Encryption client is not initialized.');
    }

    if (this.keyManagement.keyStatus() === 'revoked') {
      throw new Error('This device was revoked and cannot send encrypted messages.');
    }

    const clientMessageId = providedClientMessageId || this.generateUuid();
    const myUserId = this.activeUserId;
    const myDeviceId = this.activeDeviceId;
    const serializedPlaintext = JSON.stringify(payload);
    const localIdentity = await this.store.getIdentityKey('aci');
    const senderRegistrationId = localIdentity?.registrationId ?? 1;

    // Persist plaintext locally in AES-GCM encrypted cache BEFORE emitting
    await this.cache.savePlaintext(clientMessageId, payload);

    const participantIds = conversation.participants.map((p) => p.id);
    const envelopes: EncryptedEnvelopePayload[] = [];

    for (const participantId of participantIds) {
      const devices = await firstValueFrom(this.keyManagement.getUserDevices(participantId));
      const activeTargets = devices.filter(
        (d) =>
          d.status === 'active' &&
          !(d.userId === myUserId && d.deviceId === myDeviceId)
      );

      for (const targetDevice of activeTargets) {
        const envelope = await this.encryptForDevice(
          participantId,
          targetDevice.deviceId,
          serializedPlaintext,
          senderRegistrationId,
          Boolean(payload.attachments?.length),
          participantId === myUserId
        );
        envelopes.push(envelope);
      }
    }

    // If conversation only had our own current device online/registered (rare edge case
    // where recipient never registered keys yet), do not fail silently — tell sender!
    if (envelopes.length === 0) {
      throw new Error(
        'The recipient has not initialized any encryption devices yet. Ask them to sign in to exchange keys.'
      );
    }

    return {
      clientMessageId,
      senderDeviceId: myDeviceId,
      envelopes
    };
  }

  async decryptMessageRecord(raw: Message): Promise<Message> {
    if (raw.deletedForEveryone || raw.messageType === 'deleted') {
      return {
        ...raw,
        content: 'This message was deleted',
        attachments: [],
        decryptionError: false
      };
    }

    // If this message already carries plaintext from immediate UI creation
    if (raw.decryptedPayload && raw.content !== undefined && !raw.decryptionError) {
      return raw;
    }

    await this.ensureInitialized();

    const cacheKeys = [raw.id, raw.clientMessageId].filter((k): k is string => Boolean(k));
    for (const key of cacheKeys) {
      const cached = await this.cache.getPlaintext(key);
      if (cached) {
        return this.applyDecryptedPayload(raw, cached);
      }
    }

    const myUserId = this.activeUserId;
    const myDeviceId = this.activeDeviceId;

    if (!this.client || !myUserId || !myDeviceId) {
      return this.markUndecryptable(raw, 'Encryption session is locked.');
    }

    const senderId = this.resolveSenderId(raw);
    const senderDeviceId = raw.senderDeviceId ?? 1;

    // Sender's own current device recovers its sent messages from local cache.
    // If cache was wiped and this envelope wasn't addressed to us, we cannot break forward secrecy.
    const isAddressedToThisDevice =
      raw.recipientId === myUserId && raw.recipientDeviceId === myDeviceId;

    if (!isAddressedToThisDevice) {
      return this.markUndecryptable(
        raw,
        'Encrypted on another device (local key history cleared or unavailable).'
      );
    }

    if (!raw.ciphertext) {
      return this.markUndecryptable(raw, 'Missing encrypted message payload.');
    }

    try {
      const { sdk } = await this.getSdk();
      const senderAddress = sdk.ProtocolAddress.create(senderId, senderDeviceId);
      const plaintextJson = await this.client.decryptMessage(
        senderAddress,
        raw.ciphertext as Ciphertext
      );

      let parsed: DecryptedMessagePayload;
      try {
        const candidate = JSON.parse(plaintextJson) as Partial<DecryptedMessagePayload>;
        parsed = {
          text: typeof candidate.text === 'string' ? candidate.text : plaintextJson,
          attachments: Array.isArray(candidate.attachments) ? candidate.attachments : undefined,
          replyTo: typeof candidate.replyTo === 'string' ? candidate.replyTo : undefined,
          timestamp: typeof candidate.timestamp === 'number' ? candidate.timestamp : Date.now()
        };
      } catch {
        parsed = {
          text: plaintextJson,
          timestamp: Date.now()
        };
      }

      if (raw.clientMessageId) {
        await this.cache.savePlaintext(raw.clientMessageId, parsed);
      }
      if (raw.id) {
        await this.cache.savePlaintext(raw.id, parsed);
      }

      return this.applyDecryptedPayload(raw, parsed);
    } catch (err) {
      if (this.isIdentityUntrustedError(err)) {
        this.keyManagement.setIdentityMismatch({
          userId: senderId,
          deviceId: senderDeviceId,
          message: `Security warning: ${senderId}'s encryption identity key changed. Verify safety numbers before accepting.`,
          detectedAt: Date.now()
        });
        return this.markUndecryptable(
          raw,
          'Sender identity key changed. Verify safety number to trust new key.'
        );
      }

      return this.markUndecryptable(raw, 'Unable to decrypt message on this device.');
    }
  }

  async decryptMessageBatch(messages: Message[]): Promise<Message[]> {
    const ordered = [...messages].sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
    const decrypted: Message[] = [];
    for (const msg of ordered) {
      decrypted.push(await this.decryptMessageRecord(msg));
    }
    return decrypted;
  }

  async cacheOutgoingMessage(message: Message, payload: DecryptedMessagePayload): Promise<Message> {
    if (message.clientMessageId) {
      await this.cache.savePlaintext(message.clientMessageId, payload);
    }
    if (message.id) {
      await this.cache.savePlaintext(message.id, payload);
    }
    return this.applyDecryptedPayload(message, payload);
  }

  async invalidateMessageCache(clientMessageId?: string, messageId?: string): Promise<void> {
    if (clientMessageId) {
      await this.cache.removePlaintext(clientMessageId);
    }
    if (messageId) {
      await this.cache.removePlaintext(messageId);
    }
  }

  async encryptAttachment(file: File): Promise<{
    encryptedBlob: Blob;
    fileKey: string;
    iv: string;
    type: 'image' | 'video' | 'document';
  }> {
    const keyBytes = window.crypto.getRandomValues(new Uint8Array(32));
    const ivBytes = window.crypto.getRandomValues(new Uint8Array(12));

    const cryptoKey = await window.crypto.subtle.importKey(
      'raw',
      keyBytes,
      { name: 'AES-GCM' },
      false,
      ['encrypt']
    );

    const fileBuffer = await file.arrayBuffer();
    const encryptedBuffer = await window.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: ivBytes },
      cryptoKey,
      fileBuffer
    );

    const type: 'image' | 'video' | 'document' = file.type.startsWith('image/')
      ? 'image'
      : file.type.startsWith('video/')
        ? 'video'
        : 'document';

    const { sdk } = await this.getSdk();
    return {
      encryptedBlob: new Blob([encryptedBuffer], { type: 'application/octet-stream' }),
      fileKey: sdk.encoding.bytesToBase64(keyBytes),
      iv: sdk.encoding.bytesToBase64(ivBytes),
      type
    };
  }

  async decryptAttachmentUrl(pointer: EncryptedAttachmentPointer): Promise<string> {
    const cacheKey = `${pointer.url}:${pointer.iv}`;
    const existing = this.decryptedAttachmentUrlCache.get(cacheKey);
    if (existing) {
      return existing;
    }

    const { sdk, utils } = await this.getSdk();
    const response = await fetch(pointer.url);
    if (!response.ok) {
      throw new Error('Failed to fetch encrypted attachment.');
    }

    const encryptedBuffer = await response.arrayBuffer();
    const keyBytes = new Uint8Array(sdk.encoding.base64ToBytes(utils.asBase64(pointer.fileKey)));
    const ivBytes = new Uint8Array(sdk.encoding.base64ToBytes(utils.asBase64(pointer.iv)));

    const cryptoKey = await window.crypto.subtle.importKey(
      'raw',
      keyBytes,
      { name: 'AES-GCM' },
      false,
      ['decrypt']
    );

    const decryptedBuffer = await window.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: ivBytes },
      cryptoKey,
      encryptedBuffer
    );

    const blob = new Blob([decryptedBuffer], {
      type: pointer.mimeType || 'application/octet-stream'
    });
    const objectUrl = URL.createObjectURL(blob);
    this.decryptedAttachmentUrlCache.set(cacheKey, objectUrl);
    return objectUrl;
  }

  async getSafetyNumber(peerUserId: string): Promise<SafetyNumberInfo> {
    await this.ensureInitialized();
    if (!this.client || !this.store) {
      throw new Error('Encryption client not initialized.');
    }

    const { sdk } = await this.getSdk();

    // Ensure peer's primary identity is pinned if a conversation hasn't run yet
    const trustAddress = sdk.ProtocolAddress.create(peerUserId, 1);
    const existingTrust = await this.store.getContactIdentity(trustAddress, 'aci');
    if (!existingTrust) {
      const devices = await firstValueFrom(this.keyManagement.getUserDevices(peerUserId));
      const primary = devices[0];
      if (!primary) {
        throw new Error('This user has not registered an encryption device yet.');
      }
      const bundle = await firstValueFrom(
        this.keyManagement.fetchPreKeyBundle(peerUserId, primary.deviceId, 'aci')
      );
      await this.client.establishSession(
        sdk.ProtocolAddress.create(peerUserId, primary.deviceId),
        this.toSdkBundle(bundle),
        'aci'
      );
    }

    const result = await this.client.verify(peerUserId, 'aci');
    return {
      userId: peerUserId,
      numeric: result.numeric,
      fingerprintHex: sdk.encoding.bytesToHex(result.fingerprint),
      trustState: result.trustState ?? 'UNVERIFIED_TOFU',
      confirmation: result.confirmation
    };
  }

  async confirmSafetyNumber(info: SafetyNumberInfo): Promise<void> {
    await this.ensureInitialized();
    if (!this.client) {
      throw new Error('Encryption client not initialized.');
    }
    await this.client.confirmSafetyNumber(info.confirmation);
  }

  async acceptIdentityRotation(userId: string): Promise<void> {
    await this.ensureInitialized();
    if (!this.client || !this.store) {
      throw new Error('Encryption client not initialized.');
    }

    const devices = await firstValueFrom(this.keyManagement.getUserDevices(userId));
    const latest = devices[0];
    if (!latest) {
      throw new Error('No active device found for this user.');
    }

    await this.client.acceptIdentityRotation(
      userId,
      this.toSdkIdentity(latest.identityKey),
      'aci'
    );
    this.keyManagement.setIdentityMismatch(null);
  }

  async exportEncryptedBackup(passphrase: string): Promise<string> {
    await this.ensureInitialized();
    if (!this.store || !this.activeUserId || !this.activeDeviceId) {
      throw new Error('Encryption store is not initialized.');
    }

    const identity = await this.store.getIdentityKey('aci');
    if (!identity) {
      throw new Error('Identity key missing.');
    }
    const cachedMessages = await this.cache.exportAllPlaintexts();

    const payloadJson = JSON.stringify({
      identity,
      registrationId: identity.registrationId,
      cachedMessages
    });

    const { sdk } = await this.getSdk();
    const salt = window.crypto.getRandomValues(new Uint8Array(16));
    const iv = window.crypto.getRandomValues(new Uint8Array(12));
    const wrappingKey = await this.derivePassphraseKey(passphrase, salt, ['encrypt']);
    const encrypted = await window.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      wrappingKey,
      new TextEncoder().encode(payloadJson)
    );

    const backup: EncryptedBackupPackage = {
      version: 1,
      userId: this.activeUserId,
      deviceId: this.activeDeviceId,
      salt: sdk.encoding.bytesToBase64(salt),
      iv: sdk.encoding.bytesToBase64(iv),
      ciphertext: sdk.encoding.bytesToBase64(new Uint8Array(encrypted)),
      createdAt: new Date().toISOString()
    };

    return JSON.stringify(backup, null, 2);
  }

  async importEncryptedBackup(passphrase: string, backupJson: string): Promise<number> {
    await this.ensureInitialized();
    if (!this.store || !this.activeUserId || !this.activeDeviceId) {
      throw new Error('Encryption store is not initialized.');
    }

    const parsed = JSON.parse(backupJson) as EncryptedBackupPackage;
    if (parsed.version !== 1 || !parsed.salt || !parsed.iv || !parsed.ciphertext) {
      throw new Error('Invalid encrypted backup format.');
    }

    const { sdk, utils } = await this.getSdk();
    const salt = new Uint8Array(sdk.encoding.base64ToBytes(utils.asBase64(parsed.salt)));
    const iv = new Uint8Array(sdk.encoding.base64ToBytes(utils.asBase64(parsed.iv)));
    const ciphertext = new Uint8Array(sdk.encoding.base64ToBytes(utils.asBase64(parsed.ciphertext)));

    const wrappingKey = await this.derivePassphraseKey(passphrase, salt, ['decrypt']);
    let decryptedBytes: ArrayBuffer;
    try {
      decryptedBytes = await window.crypto.subtle.decrypt(
        { name: 'AES-GCM', iv },
        wrappingKey,
        ciphertext
      );
    } catch {
      throw new Error('Incorrect backup passphrase or corrupted backup file.');
    }

    const recovered = JSON.parse(new TextDecoder().decode(decryptedBytes)) as {
      identity?: unknown;
      cachedMessages?: Record<string, DecryptedMessagePayload>;
    };

    if (recovered.cachedMessages) {
      await this.cache.importAllPlaintexts(recovered.cachedMessages);
    }

    return Object.keys(recovered.cachedMessages ?? {}).length;
  }

  async handleCurrentDeviceRevoked(): Promise<void> {
    this.keyManagement.setStatus('revoked');
    this.keyManagement.setError(
      'This device was revoked. Clear device state or re-authenticate to register a new device.'
    );
    if (this.activeUserId) {
      await this.cache.clearStoredDeviceId(this.activeUserId);
    }
    await this.store?.clearAllKeys();
    await this.cache.clearCache();
    this.resetSessionMemory();
  }

  resetSessionMemory(): void {
    this.revokeAttachmentUrls();
    this.cache.closeCache();
    this.store?.close();
    this.client = null;
    this.store = null;
    this.activeUserId = null;
    this.activeDeviceId = null;
    this.fingerprintSignal.set('');
    this.keyManagement.resetState();
  }

  private async encryptForDevice(
    recipientId: string,
    recipientDeviceId: number,
    plaintext: string,
    senderRegistrationId: number,
    hasAttachments: boolean,
    isSelfSync: boolean
  ): Promise<EncryptedEnvelopePayload> {
    const client = this.client!;
    const { sdk } = await this.getSdk();
    const remoteAddress = sdk.ProtocolAddress.create(recipientId, recipientDeviceId);

    for (let attempt = 0; attempt <= MAX_RETRIES_FOR_PREKEY_INIT; attempt += 1) {
      const hasSession = await client.hasSession(remoteAddress);
      if (!hasSession) {
        const bundleRes = await firstValueFrom(
          this.keyManagement.fetchPreKeyBundle(recipientId, recipientDeviceId, 'aci')
        );
        await client.establishSession(remoteAddress, this.toSdkBundle(bundleRes), 'aci');
      }

      try {
        const recordBefore = await this.store!.getSessionRecord(remoteAddress);
        const isPreKeyMsg = recordBefore?.currentSession?.unacknowledgedPreKeyMessage === true;
        const counter = recordBefore?.currentSession?.Ns ?? 0;

        const ciphertext = await client.encryptMessage(remoteAddress, plaintext);
        const wireType: Exclude<WireMessageType, 'deleted'> = isSelfSync
          ? 'e2ee_self'
          : isPreKeyMsg
            ? 'prekey'
            : 'ratchet';

        return {
          recipientId,
          recipientDeviceId,
          ciphertext,
          messageType: wireType,
          protocolHeader: {
            protocol: 'signal-pqxdh-triple-ratchet',
            version: 1,
            messageType: isSelfSync ? 'self' : isPreKeyMsg ? 'prekey' : 'ratchet',
            counter,
            senderRegistrationId,
            hasAttachments
          }
        };
      } catch (err) {
        if (attempt === 0 && this.shouldRetrySession(err)) {
          await client.deleteSession(remoteAddress);
          continue;
        }
        throw err;
      }
    }

    throw new Error(`Unable to establish encryption session with device ${recipientDeviceId}.`);
  }

  private shouldRetrySession(err: unknown): boolean {
    const code = (err as { code?: string })?.code;
    return code === 'SESSION_NOT_FOUND' || code === 'SESSION_CORRUPTED';
  }

  private isIdentityUntrustedError(err: unknown): boolean {
    const code = (err as { code?: string })?.code;
    return code === 'UNTRUSTED_IDENTITY' || code === 'IDENTITY_MISMATCH';
  }

  private applyDecryptedPayload(raw: Message, payload: DecryptedMessagePayload): Message {
    return {
      ...raw,
      content: payload.text,
      attachments: payload.attachments,
      decryptedPayload: payload,
      decryptionError: false,
      decryptionErrorReason: undefined
    };
  }

  private markUndecryptable(raw: Message, reason: string): Message {
    return {
      ...raw,
      content: '',
      attachments: [],
      decryptionError: true,
      decryptionErrorReason: reason
    };
  }

  private resolveSenderId(message: Message): string {
    if (message.senderId) {
      return message.senderId;
    }
    return typeof message.sender === 'string' ? message.sender : message.sender.id;
  }

  private async derivePassphraseKey(
    passphrase: string,
    salt: Uint8Array,
    usages: KeyUsage[]
  ): Promise<CryptoKey> {
    const baseKey = await window.crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(passphrase),
      'PBKDF2',
      false,
      ['deriveKey']
    );

    return window.crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: new Uint8Array(salt),
        iterations: 310000,
        hash: 'SHA-256'
      },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      usages
    );
  }

  private revokeAttachmentUrls(): void {
    for (const url of this.decryptedAttachmentUrlCache.values()) {
      URL.revokeObjectURL(url);
    }
    this.decryptedAttachmentUrlCache.clear();
  }

  private toSdkIdentity(identity: {
    version: number;
    x25519PublicKey: string;
    ed25519PublicKey: string;
  }): CompositeIdentityV1 {
    return {
      version: 1,
      x25519PublicKey: identity.x25519PublicKey as PublicKey,
      ed25519PublicKey: identity.ed25519PublicKey as PublicKey
    };
  }

  private toSdkBundle(bundle: {
    registrationId: number;
    deviceId: number;
    identity: { version: number; x25519PublicKey: string; ed25519PublicKey: string };
    ecSignedPreKey: { keyId: number; publicKey: string; signature: string };
    ecOneTimePreKey: { keyId: number; publicKey: string } | null;
    kemLastResortPreKey: { keyId: number; publicKey: string; signature: string } | null;
    kemOneTimePreKey: { keyId: number; publicKey: string; signature: string } | null;
  }): PreKeyBundle {
    return {
      registrationId: bundle.registrationId,
      deviceId: bundle.deviceId,
      identity: this.toSdkIdentity(bundle.identity),
      ecSignedPreKey: {
        keyId: bundle.ecSignedPreKey.keyId,
        publicKey: bundle.ecSignedPreKey.publicKey as PublicKey,
        signature: bundle.ecSignedPreKey.signature as Signature
      },
      ecOneTimePreKey: bundle.ecOneTimePreKey
        ? {
            keyId: bundle.ecOneTimePreKey.keyId,
            publicKey: bundle.ecOneTimePreKey.publicKey as PublicKey
          }
        : null,
      kemLastResortPreKey: bundle.kemLastResortPreKey
        ? {
            keyId: bundle.kemLastResortPreKey.keyId,
            publicKey: bundle.kemLastResortPreKey.publicKey as PublicKey,
            signature: bundle.kemLastResortPreKey.signature as Signature
          }
        : null,
      kemOneTimePreKey: bundle.kemOneTimePreKey
        ? {
            keyId: bundle.kemOneTimePreKey.keyId,
            publicKey: bundle.kemOneTimePreKey.publicKey as PublicKey,
            signature: bundle.kemOneTimePreKey.signature as Signature
          }
        : null
    };
  }

  private generateUuid(): string {
    if (typeof window.crypto?.randomUUID === 'function') {
      return window.crypto.randomUUID();
    }
    const bytes = window.crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }

  /**
   * Adapts `@open-e2ee/signal-protocol-sdk`'s relay interface directly onto nexChat's
   * `/api/keys` Express endpoints while keeping envelope delivery in Socket.IO.
   */
  private createRelayAdapter(ownerUserId: string, ownerDeviceId: number): SignalProtocolRelayServer {
    let pendingIdentity: {
      identity: CompositeIdentityV1;
      registrationId: number;
    } | null = null;

    const getInventory = async (
      userId: string,
      deviceId: number,
      identityType: IdentityNamespace = 'aci'
    ): Promise<SdkPreKeyInventory> => {
      if (userId !== ownerUserId || deviceId !== ownerDeviceId) {
        return {
          ecSignedPreKey: null,
          kemLastResortPreKey: null,
          ecOneTimePreKeyCount: 0,
          kemOneTimePreKeyCount: 0
        };
      }
      try {
        return await firstValueFrom(this.keyManagement.getPreKeyInventory(deviceId, identityType));
      } catch {
        return {
          ecSignedPreKey: null,
          kemLastResortPreKey: null,
          ecOneTimePreKeyCount: 0,
          kemOneTimePreKeyCount: 0
        };
      }
    };

    const uploadPreKeys = async (
      userId: string,
      deviceId: number,
      uploadedKeys: PreKeyUpload[],
      identityType: IdentityNamespace = 'aci'
    ): Promise<void> => {
      const signed = uploadedKeys.find((k) => k.type === 'ecSignedPreKey');
      const kemLast = uploadedKeys.find((k) => k.type === 'kemLastResortPreKey');
      const oneTimes = uploadedKeys.filter(
        (k): k is PreKeyUpload & { type: 'ecPreKey' | 'kemOneTimePreKey' } =>
          k.type === 'ecPreKey' || k.type === 'kemOneTimePreKey'
      );

      if (signed) {
        const localIdentity =
          pendingIdentity ?? (await this.getStoredIdentityForPublish(identityType));
        await firstValueFrom(
          this.keyManagement.publishKeys({
            deviceId,
            deviceName: this.detectBrowserDeviceName(),
            deviceType: 'web',
            registrationId: localIdentity.registrationId,
            identityKey: localIdentity.identity,
            identityType,
            ecSignedPreKey: {
              keyId: signed.keyId,
              publicKey: signed.publicKey,
              signature: signed.signature ?? ''
            },
            kemLastResortPreKey: kemLast
              ? {
                  keyId: kemLast.keyId,
                  publicKey: kemLast.publicKey,
                  signature: kemLast.signature ?? ''
                }
              : undefined,
            oneTimePreKeys: oneTimes
          })
        );
        return;
      }

      if (oneTimes.length > 0) {
        await firstValueFrom(
          this.keyManagement.uploadOneTimePreKeys(deviceId, oneTimes, identityType)
        );
      }
    };

    return {
      relayConnectionState: { state: 'connected', since: Date.now() },
      subscribeRelayConnectionState: (): Unsubscribe => () => {},
      subscribe: (): Unsubscribe => () => {},
      send: async () => ({ messageId: this.generateUuid(), serverTimestamp: Date.now() }),
      markDelivered: async () => {},
      getDevices: async (userId: string): Promise<SdkDeviceInfo[]> => {
        const devices = await firstValueFrom(this.keyManagement.getUserDevices(userId));
        return devices.map((d: RegisteredDevice) => ({
          deviceId: d.deviceId,
          deviceType: d.deviceType,
          registered: true,
          linked: d.deviceId > 1,
          enabled: d.status === 'active',
          createdAt: new Date(d.createdAt).getTime(),
          lastSeenAt: d.lastSeenAt ? new Date(d.lastSeenAt).getTime() : null
        }));
      },
      getActiveDevices: async (userId: string) => {
        const devices = await firstValueFrom(this.keyManagement.getUserDevices(userId));
        return devices.map((d) => ({ userId, deviceId: d.deviceId }));
      },
      registerDevice: async (_userId, dev) => dev.deviceId ?? ownerDeviceId,
      removeDevice: async (_userId, devId) => {
        await firstValueFrom(this.keyManagement.revokeDevice(devId));
      },
      provisionIdentityKey: async (request) => {
        pendingIdentity = {
          identity: request.identity,
          registrationId: request.registrationId
        };
      },
      rotateIdentityKey: async (request) => {
        pendingIdentity = {
          identity: request.identity,
          registrationId: request.registrationId
        };
      },
      getIdentityKey: async (userId) => {
        const devices = await firstValueFrom(this.keyManagement.getUserDevices(userId));
        const active = devices.find((d) => d.status === 'active');
        return active ? this.toSdkIdentity(active.identityKey) : null;
      },
      uploadPreKeys,
      fetchPreKeyBundle: async (userId, deviceId, _fetcherUserId, identityType = 'aci') => {
        try {
          const bundle = await firstValueFrom(
            this.keyManagement.fetchPreKeyBundle(userId, deviceId, identityType)
          );
          return this.toSdkBundle(bundle);
        } catch {
          return null;
        }
      },
      getPreKeyCount: async (userId, deviceId, type, identityType = 'aci') => {
        const inv = await getInventory(userId, deviceId, identityType);
        return type === 'ec' ? inv.ecOneTimePreKeyCount : inv.kemOneTimePreKeyCount;
      },
      getPreKeyInventory: getInventory,
      getEcSignedPreKeyMetadata: async (userId, deviceId, identityType = 'aci') => {
        const inv = await getInventory(userId, deviceId, identityType);
        return inv.ecSignedPreKey;
      },
      getKemLastResortPreKeyMetadata: async (userId, deviceId, identityType = 'aci') => {
        const inv = await getInventory(userId, deviceId, identityType);
        return inv.kemLastResortPreKey;
      },
      clearStaleKemPreKeys: async () => ({ cleared: 0 }),
      publishPlannedPreKeys: async (
        userId: string,
        deviceId: number,
        plan: PreKeyPublicationPlan,
        identityType: IdentityNamespace = 'aci'
      ) => {
        const inventory = await getInventory(userId, deviceId, identityType);
        const planned = await plan(inventory);
        if (planned.length > 0) {
          await uploadPreKeys(userId, deviceId, [...planned], identityType);
        }
      },
      createGroupState: async () => {},
      getGroupState: async () => null,
      getGroupJoinInfo: async () => null,
      getGroupChanges: async () => ({ entries: [], hasMore: false }),
      submitGroupChange: async () => ({
        version: 1,
        actions: new Uint8Array(),
        serverSignature: new Uint8Array(),
        changeEpoch: 1,
        timestamp: Date.now()
      }),
      issueAuthCredential: async () => new Uint8Array()
    };
  }

  private async getStoredIdentityForPublish(
    identityType: IdentityNamespace
  ): Promise<{ identity: CompositeIdentityV1; registrationId: number }> {
    const idPair = await this.store?.getIdentityKey(identityType);
    if (!idPair) {
      throw new Error('Local identity keypair missing.');
    }
    return {
      identity: {
        version: 1,
        x25519PublicKey: idPair.dhKey.publicKey,
        ed25519PublicKey: idPair.signingKey.publicKey
      },
      registrationId: idPair.registrationId
    };
  }

  private detectBrowserDeviceName(): string {
    if (typeof navigator === 'undefined') {
      return 'Web Browser';
    }
    const ua = navigator.userAgent;
    if (ua.includes('Edg/')) {
      return 'Microsoft Edge';
    }
    if (ua.includes('Firefox/')) {
      return 'Mozilla Firefox';
    }
    if (ua.includes('Chrome/')) {
      return 'Google Chrome';
    }
    if (ua.includes('Safari/')) {
      return 'Apple Safari';
    }
    return 'Web Browser';
  }
}
