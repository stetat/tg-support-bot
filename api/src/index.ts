import cors from 'cors';
import express from 'express';

import { disconnect } from './db.js';
import { errorHandler } from './errors.js';
import { authRouter } from './routes/auth.js';
import { closeRealtime, initRealtime } from './realtime.js';
import { chatsRouter } from './routes/chats.js';
import { operatorsRouter } from './routes/operators.js';
import { webhookRouter } from './routes/webhook.js';

const app = express();

app.use(cors());
app.use(express.json());

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'api' });
});

app.use('/auth', authRouter);
app.use('/chats', chatsRouter);
app.use('/operators', operatorsRouter);
app.use('/webhook', webhookRouter);

app.use(errorHandler);

const port = Number(process.env.PORT ?? 3000);

const server = app.listen(port, '0.0.0.0', () => {
  console.log(`api listening on :${port}`);
});

// Shares the HTTP server on purpose: a second port would mean a second tunnel
// and the CORS we got rid of in #5.
initRealtime(server);

process.on('SIGTERM', () => {
  server.close(async () => {
    await closeRealtime();
    await disconnect();
    process.exit(0);
  });
});
