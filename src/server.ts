import 'dotenv/config';
import { buildApp } from './app.js';

const port = Number.parseInt(process.env.PORT ?? '3000', 10);
const host = process.env.HOST ?? '0.0.0.0';
await buildApp({ logger: true }).listen({ port, host });
