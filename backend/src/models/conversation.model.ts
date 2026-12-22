import { Document, Schema, Types, model } from 'mongoose';
import { createSchemaOptions } from '../utils/schema-options';

export interface IConversation extends Document {
  participants: Types.ObjectId[];
  isGroup: boolean;
  name?: string;
  lastMessage?: Types.ObjectId | null;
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
    lastMessage: {
      type: Schema.Types.ObjectId,
      ref: 'Message',
      default: null
    }
  },
  createSchemaOptions<IConversation>()
);

conversationSchema.index({ participants: 1, updatedAt: -1 });

export const ConversationModel = model<IConversation>('Conversation', conversationSchema);
