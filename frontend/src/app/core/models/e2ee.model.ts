import type { SafetyNumberConfirmation } from '@open-e2ee/signal-protocol-sdk';

export type DeviceType = 'web' | 'desktop' | 'mobile' | 'tablet';
export type DeviceStatus = 'active' | 'revoked';
export type IdentityNamespace = 'aci' | 'pni';
export type WireMessageType = 'prekey' | 'ratchet' | 'e2ee_self' | 'deleted';

export interface CompositeIdentityPublic {
  version: 1;
  x25519PublicKey: string;
  ed25519PublicKey: string;
}

export interface RegisteredDevice {
  id: string;
  userId: string;
  deviceId: number;
  deviceName: string;
  deviceType: DeviceType;
  registrationId: number;
  identityKey: CompositeIdentityPublic;
  identityCommitment?: string;
  status: DeviceStatus;
  lastSeenAt: string;
  revokedAt?: string;
  createdAt: string;
}

export interface PreKeyMetadata {
  keyId: number;
  publicKey: string;
  createdAt: number;
  expiresAt: number;
}

export interface PreKeyInventory {
  ecSignedPreKey: PreKeyMetadata | null;
  kemLastResortPreKey: PreKeyMetadata | null;
  ecOneTimePreKeyCount: number;
  kemOneTimePreKeyCount: number;
}

export interface PreKeyBundleResponse {
  userId: string;
  deviceId: number;
  registrationId: number;
  identity: CompositeIdentityPublic;
  ecSignedPreKey: {
    keyId: number;
    publicKey: string;
    signature: string;
  };
  ecOneTimePreKey: {
    keyId: number;
    publicKey: string;
  } | null;
  kemLastResortPreKey: {
    keyId: number;
    publicKey: string;
    signature: string;
  } | null;
  kemOneTimePreKey: {
    keyId: number;
    publicKey: string;
    signature: string;
  } | null;
}

export interface EncryptedProtocolHeader {
  protocol: string;
  version: number;
  messageType?: 'prekey' | 'ratchet' | 'self';
  counter?: number;
  senderRegistrationId?: number;
  hasAttachments?: boolean;
}

export interface EncryptedEnvelopePayload {
  recipientId: string;
  recipientDeviceId: number;
  ciphertext: string;
  protocolHeader: EncryptedProtocolHeader;
  messageType: Exclude<WireMessageType, 'deleted'>;
}

export interface SendEncryptedMessageRequest {
  conversationId: string;
  clientMessageId: string;
  senderDeviceId: number;
  forwarded?: boolean;
  envelopes: EncryptedEnvelopePayload[];
}

export interface EditEncryptedMessageRequest {
  senderDeviceId: number;
  envelopes: EncryptedEnvelopePayload[];
}

export interface EncryptedAttachmentPointer {
  url: string;
  publicId?: string;
  type: 'image' | 'video' | 'document';
  name: string;
  mimeType: string;
  size: number;
  fileKey: string;
  iv: string;
}

export interface DecryptedMessagePayload {
  text: string;
  attachments?: EncryptedAttachmentPointer[];
  replyTo?: string;
  timestamp: number;
}

export interface SafetyNumberInfo {
  userId: string;
  numeric: string;
  fingerprintHex: string;
  trustState: 'UNVERIFIED_TOFU' | 'VERIFIED';
  confirmation: SafetyNumberConfirmation;
}

export interface IdentityMismatchAlert {
  userId: string;
  deviceId: number;
  message: string;
  detectedAt: number;
}
