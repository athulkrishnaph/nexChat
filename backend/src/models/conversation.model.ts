import { Document, Schema, Types, model } from 'mongoose';

export interface IConversation extends Document {
  participants: Types.ObjectId[];
  isGroup: boolean;
  name?: string;
  description?: string;
  icon?: string;
  createdBy?: Types.ObjectId;
  admins: Types.ObjectId[];
  lastMessage?: Types.ObjectId | null;
  deletedFor: Types.ObjectId[];
  createdAt: Date;
  updatedAt: Date;
}

const conversationSchema = new Schema<IConversation>(
  {
    participants: [
      {
        type: Schema.Types.ObjectId,
        ref: 'User',
        required: true
      }
    ],
    isGroup: {
      type: Boolean,
      default: false
    },
    name: {
      type: String,
      trim: true,
      maxlength: 80
    },
    description: {
      type: String,
      trim: true,
      maxlength: 240,
      default: ''
    },
    icon: {
      type: String,
      trim: true
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: 'User'
    },
    admins: [
      {
        type: Schema.Types.ObjectId,
        ref: 'User'
      }
    ],
    lastMessage: {
      type: Schema.Types.ObjectId,
      ref: 'Message',
      default: null
    },
    deletedFor: [
      {
        type: Schema.Types.ObjectId,
        ref: 'User'
      }
    ]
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
        if (ret.createdBy !== undefined && ret.createdBy !== null) {
          ret.createdBy = String(ret.createdBy);
        }
        if (Array.isArray(ret.admins)) {
          ret.admins = ret.admins.map(String);
        }
        delete ret.deletedFor;
        return ret;
      }
    }
  }
);

conversationSchema.index({ participants: 1, updatedAt: -1 });

export const ConversationModel = model<IConversation>('Conversation', conversationSchema);
