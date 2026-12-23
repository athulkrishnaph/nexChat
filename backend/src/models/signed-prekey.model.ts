import { Document, Schema, Types, model } from 'mongoose';

export type IdentityNamespace = 'aci' | 'pni';

export interface ISignedPreKey extends Document {
  userId: Types.ObjectId;
  deviceId: number;
  identityType: IdentityNamespace;
  keyId: number;
  publicKey: string;
  signature: string;
  kyberPreKeyId?: number;
  kyberPublicKey?: string;
  kyberSignature?: string;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const signedPreKeySchema = new Schema<ISignedPreKey>(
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
      type: String,
      required: true
    },
    kyberPreKeyId: {
      type: Number,
      min: 0
    },
    kyberPublicKey: {
      type: String
    },
    kyberSignature: {
      type: String
    },
    expiresAt: {
      type: Date,
      required: true
    }
  },
  {
    timestamps: true,
    collection: 'signed_prekeys',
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

signedPreKeySchema.index({ userId: 1, deviceId: 1, identityType: 1 }, { unique: true });

export const SignedPreKeyModel = model<ISignedPreKey>('SignedPreKey', signedPreKeySchema);
