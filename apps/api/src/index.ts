import { buildApp } from './app.js';

const port = Number(process.env.PORT || 3001);
const host = process.env.HOST || '127.0.0.1';

const app = await buildApp();
app.listen({ port, host }).then(() => {
  console.log(`MAAS API listening on http://${host}:${port}`);
});
