import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env';
import { errorHandler, notFoundHandler } from './middleware/error.middleware';
import authRoutes from './modules/auth/auth.routes';
import chatRoutes from './modules/chat/chat.routes';
import messagesRoutes from './modules/chat/messages.routes';
import keysRoutes from './modules/keys/keys.routes';
import userRoutes from './modules/users/user.routes';

export const createApp = () => {
  const app = express();
  app.set('trust proxy', 1);

  app.get('/', (_req, res) => res.json({ message: 'Welcome to NexChat', version: '1.0.0' }));

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      hsts:
        env.nodeEnv === 'production'
          ? { maxAge: 31536000, includeSubDomains: true, preload: true }
          : false
    })
  );

  if (env.nodeEnv === 'production' && process.env.ENFORCE_HTTPS === 'true') {
    app.use((req, res, next) => {
      if (req.header('x-forwarded-proto') === 'http') {
        return res.redirect(301, `https://${req.header('host')}${req.url}`);
      }
      next();
    });
  }

  app.use(
    cors({
      origin: env.clientUrl || true,
      credentials: true
    })
  );
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', (_req, res) => {
    res.status(200).json({ status: 'ok', service: 'nexchat-backend' });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/users', userRoutes);
  app.use('/api/conversations', chatRoutes);
  app.use('/api/messages', messagesRoutes);
  app.use('/api/keys', keysRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
};
