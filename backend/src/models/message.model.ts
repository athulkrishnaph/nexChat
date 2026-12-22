import { Document, Schema, Types, model } from 'mongoose';

export type AttachmentType = 'image' | 'video' | 'document';

export interface IAttachment {
  url: string;
  publicId?: string;
  type: AttachmentType;
  name: string;
  mimeType: string;
  size: number;
}

export interface IMessage extends Document {
  conversationId: Types.ObjectId;
  sender: Types.ObjectId;
  content: string;
  attachments: IAttachment[];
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

const attachmentSchema = new Schema<IAttachment>(
  {
    url: { type: String, required: true },
    publicId: { type: String },
    type: { type: String, enum: ['image', 'video', 'document'], required: true },
    name: { type: String, required: true },
    mimeType: { type: String, required: true },
    size: { type: Number, required: true }
  },
  { _id: false }
);

const messageSchema = new Schema<IMessage>(
  {
    conversationId: {
      type: Schema.Types.ObjectId,
      ref: 'Conversation',
      required: true,
      index: true
    },
    sender: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    content: {
      type: String,
      trim: true,
      maxlength: 2000,
      default: ''
    },
    attachments: {
      type: [attachmentSchema],
      default: []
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
        const readByList = Array.isArray(ret.readBy) ? ret.readBy.map(String) : [];
        ret.readBy = readByList;
        ret.read = readByList.length > 0;
        delete ret.deletedFor;

        if (ret.deletedForEveryone) {
          ret.content = 'This message was deleted';
          ret.attachments = [];
          ret.edited = false;
          ret.forwarded = false;
        }

        return ret;
      }
    }
  }
);

messageSchema.index({ conversationId: 1, createdAt: 1 });

export const MessageModel = model<IMessage>('Message', messageSchema);
