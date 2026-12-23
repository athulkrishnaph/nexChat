import { Document, Schema, Types, model } from 'mongoose';

export type DeviceType = 'web' | 'desktop' | 'mobile' | 'tablet';
export type DeviceStatus = 'active' | 'revoked';

export interface ICompositeIdentityPublic {
  version: number;
  x25519PublicKey: string;
  ed25519PublicKey: string;
}

export interface IDevice extends Document {
  userId: Types.ObjectId;
  deviceId: number;
  deviceName: string;
  deviceType: DeviceType;
  registrationId: number;
  identityKey: ICompositeIdentityPublic;
  identityCommitment?: string;
  status: DeviceStatus;
  lastSeenAt: Date;
  revokedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const compositeIdentitySchema = new Schema<ICompositeIdentityPublic>(
  {
    version: { type: Number, required: true, default: 1 },
    x25519PublicKey: { type: String, required: true },
    ed25519PublicKey: { type: String, required: true }
  },
  { _id: false }
);

const deviceSchema = new Schema<IDevice>(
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
    deviceName: {
      type: String,
      trim: true,
      maxlength: 100,
      default: 'Web Browser'
    },
    deviceType: {
      type: String,
      enum: ['web', 'desktop', 'mobile', 'tablet'],
      default: 'web'
    },
    registrationId: {
      type: Number,
      required: true,
      min: 1
    },
    identityKey: {
      type: compositeIdentitySchema,
      required: true
    },
    identityCommitment: {
      type: String
    },
    status: {
      type: String,
      enum: ['active', 'revoked'],
      default: 'active',
      index: true
    },
    lastSeenAt: {
      type: Date,
      default: Date.now
    },
    revokedAt: {
      type: Date
    }
  },
  {
    timestamps: true,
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

deviceSchema.index({ userId: 1, deviceId: 1 }, { unique: true });
deviceSchema.index({ userId: 1, status: 1 });

export const DeviceModel = model<IDevice>('Device', deviceSchema);
