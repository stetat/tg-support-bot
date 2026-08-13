import cors from 'cors';
import express from 'express';

import { disconnect } from './db.js';
import { errorHandler } from './errors.js';
import { authRouter } from './routes/auth.js';
import { chatsRouter } from './routes/chats.js';
import { webhookRouter } from './routes/webhook.js';

const app = express();

app.use(cors());
app.use(express.json());

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'api' });
});

app.use('/auth', authRouter);
app.use('/chats', chatsRouter);
app.use('/webhook', webhookRouter);

app.use(errorHandler);

const port = Number(process.env.PORT ?? 3000);

const server = app.listen(port, '0.0.0.0', () => {
  console.log(`api listening on :${port}`);
});

process.on('SIGTERM', () => {
  server.close(async () => {
    await disconnect();
    process.exit(0);
  });
});
