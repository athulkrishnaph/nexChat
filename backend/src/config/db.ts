import mongoose from 'mongoose';
import { env } from './env';

/**
 * Establishes the MongoDB connection via Mongoose.
 */
export const connectDatabase = async (): Promise<void> => {
  await mongoose.connect(env.mongoUri);
  console.log(`MongoDB connected: ${mongoose.connection.host}/${mongoose.connection.name}`);
};
