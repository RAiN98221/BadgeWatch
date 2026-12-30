// Serves the demo page with the fake remote Mac. Run with: npm run demo
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './static-server.js';

const PORT = 8377;
const DEMO_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'demo');

const server = await startServer(DEMO_DIR, PORT);
console.log(`BadgeWatch demo is at ${server.origin}/ (press Ctrl+C to stop)`);
