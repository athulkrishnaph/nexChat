import dotenv from 'dotenv';

dotenv.config();

const requireEnv = (key: string, fallback?: string): string => {
  const value = process.env[key] ?? fallback;
  if (!value) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return value;
};

const nodeEnv = process.env.NODE_ENV ?? 'development';

export const env = {
  port: Number(process.env.BACKEND_PORT ?? process.env.PORT ?? 5001),
  nodeEnv,
  mongoUri: requireEnv('MONGO_URI', 'mongodb://127.0.0.1:27017/nexchat'),
  jwtSecret: requireEnv('JWT_SECRET', 'nexchat-dev-secret-change-in-production'),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? '7d',
  clientUrl: process.env.CLIENT_URL ?? (nodeEnv === 'production' ? '' : 'http://localhost:4200'),
  cloudinaryCloudName: process.env.CLOUDINARY_CLOUD_NAME ?? '',
  cloudinaryApiKey: process.env.CLOUDINARY_API_KEY ?? '',
  cloudinaryApiSecret: process.env.CLOUDINARY_API_SECRET ?? ''
};
