import { Document, Schema, Types, model } from 'mongoose';

export type EncryptedMessageType = 'prekey' | 'ratchet' | 'e2ee_self' | 'deleted';

export interface IProtocolHeader {
  protocol: string;
  version: number;
  messageType?: 'prekey' | 'ratchet' | 'self';
  counter?: number;
  senderRegistrationId?: number;
  hasAttachments?: boolean;
}

export interface IMessage extends Document {
  conversationId: Types.ObjectId;
  clientMessageId: string;
  senderId: Types.ObjectId;
  recipientId: Types.ObjectId;
  senderDeviceId: number;
  recipientDeviceId: number;
  ciphertext: string;
  protocolHeader: IProtocolHeader;
  messageType: EncryptedMessageType;
  readBy: Types.ObjectId[];
  deletedFor: Types.ObjectId[];
  deletedForEveryone: boolean;
  deletedAt?: Date;
  edited: boolean;
  editedAt?: Date;
  forwarded: boolean;
  createdAt: Date;
  updatedAt?: Date;
}

const messageSchema = new Schema<IMessage>(
  {
    conversationId: {
      type: Schema.Types.ObjectId,
      ref: 'Conversation',
      required: true,
      index: true
    },
    clientMessageId: {
      type: String,
      required: true,
      index: true
    },
    senderId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    recipientId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    senderDeviceId: {
      type: Number,
      required: true,
      min: 1
    },
    recipientDeviceId: {
      type: Number,
      required: true,
      min: 1
    },
    ciphertext: {
      type: String,
      default: ''
    },
    protocolHeader: {
      type: Schema.Types.Mixed,
      default: () => ({ protocol: 'signal-pqxdh-triple-ratchet', version: 1 })
    },
    messageType: {
      type: String,
      enum: ['prekey', 'ratchet', 'e2ee_self', 'deleted'],
      required: true
    },
    readBy: [
      {
        type: Schema.Types.ObjectId,
        ref: 'User'
      }
    ],
    deletedFor: [
      {
        type: Schema.Types.ObjectId,
        ref: 'User'
      }
    ],
    deletedForEveryone: {
      type: Boolean,
      default: false
    },
    deletedAt: {
      type: Date
    },
    edited: {
      type: Boolean,
      default: false
    },
    editedAt: {
      type: Date
    },
    forwarded: {
      type: Boolean,
      default: false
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
        if (ret.conversationId !== undefined) {
          ret.conversationId = String(ret.conversationId);
        }

        // Preserve `sender` alongside `senderId` for frontend model compatibility
        if (ret.senderId !== undefined) {
          ret.sender = ret.senderId;
          if (typeof ret.senderId === 'object' && ret.senderId !== null && 'id' in ret.senderId) {
            ret.senderId = String((ret.senderId as { id: unknown }).id);
          } else {
            ret.senderId = String(ret.senderId);
          }
        }
        if (ret.recipientId !== undefined) {
          ret.recipientId = String(ret.recipientId);
        }

        const readByList = Array.isArray(ret.readBy) ? ret.readBy.map(String) : [];
        ret.readBy = readByList;
        ret.read = readByList.length > 0;
        delete ret.deletedFor;

        if (ret.deletedForEveryone) {
          ret.ciphertext = '';
          ret.messageType = 'deleted';
          ret.edited = false;
          ret.forwarded = false;
        }

        return ret;
      }
    }
  }
);

messageSchema.index({ conversationId: 1, createdAt: 1 });
messageSchema.index({ conversationId: 1, recipientId: 1, recipientDeviceId: 1, createdAt: 1 });
messageSchema.index({ conversationId: 1, senderId: 1, senderDeviceId: 1, createdAt: 1 });
messageSchema.index(
  { clientMessageId: 1, recipientId: 1, recipientDeviceId: 1 },
  { unique: true }
);

export const MessageModel = model<IMessage>('Message', messageSchema);
