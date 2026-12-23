import { Document, Schema, Types, model } from 'mongoose';
import { IdentityNamespace } from './signed-prekey.model';

export type OneTimePreKeyKind = 'ec' | 'kem';

export interface IOneTimePreKey extends Document {
  userId: Types.ObjectId;
  deviceId: number;
  identityType: IdentityNamespace;
  keyType: OneTimePreKeyKind;
  keyId: number;
  publicKey: string;
  signature?: string;
  createdAt: Date;
}

const oneTimePreKeySchema = new Schema<IOneTimePreKey>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    deviceId: {
      type: Number,
      required: true,
      min: 1
    },
    identityType: {
      type: String,
      enum: ['aci', 'pni'],
      default: 'aci'
    },
    keyType: {
      type: String,
      enum: ['ec', 'kem'],
      required: true
    },
    keyId: {
      type: Number,
      required: true,
      min: 0
    },
    publicKey: {
      type: String,
      required: true
    },
    signature: {
      type: String
    }
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    collection: 'one_time_prekeys',
    toJSON: {
      virtuals: true,
      versionKey: false,
      transform(_doc, ret: Record<string, unknown>) {
        if (ret._id !== undefined) {
          ret.id = String(ret._id);
          delete ret._id;
        }
        if (ret.userId !== undefined) {
          ret.userId = String(ret.userId);
        }
        return ret;
      }
    }
  }
);

oneTimePreKeySchema.index(
  { userId: 1, deviceId: 1, identityType: 1, keyType: 1, keyId: 1 },
  { unique: true }
);
oneTimePreKeySchema.index({ userId: 1, deviceId: 1, identityType: 1, keyType: 1, createdAt: 1 });

export const OneTimePreKeyModel = model<IOneTimePreKey>('OneTimePreKey', oneTimePreKeySchema);
