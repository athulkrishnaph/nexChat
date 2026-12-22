import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env';
import { errorHandler, notFoundHandler } from './middleware/error.middleware';
import authRoutes from './modules/auth/auth.routes';
import chatRoutes from './modules/chat/chat.routes';
import userRoutes from './modules/users/user.routes';

export const createApp = () => {
  const app = express();

  app.get('/', (req, res) => res.json({ message: "Welcome to NexChat", version: "1.0.0" }))

  app.use(helmet());
  app.use(
    cors({
      origin: env.clientUrl || true,
      credentials: true
    })
  );
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.status(200).json({ status: 'ok', service: 'nexchat-backend' });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/users', userRoutes);
  app.use('/api/conversations', chatRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
};
