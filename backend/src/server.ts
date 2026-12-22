import http from 'http';
import mongoose from 'mongoose';
import { createApp } from './app';
import { connectDatabase } from './config/db';
import { env } from './config/env';
import { initSocketServer } from './modules/chat/chat.socket';

const startServer = async (): Promise<void> => {
  await connectDatabase();

  const app = createApp();
  const httpServer = http.createServer(app);
  initSocketServer(httpServer);

  httpServer.listen(env.port, '0.0.0.0', () => {
    console.log(`nexChat backend listening on http://0.0.0.0:${env.port}`);
  });

  const shutdown = async () => {
    console.log('Shutting down nexChat backend...');
    httpServer.close(async () => {
      await mongoose.disconnect();
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
};

startServer().catch((err) => {
  console.error('Failed to start nexChat backend:', err);
  process.exit(1);
});
