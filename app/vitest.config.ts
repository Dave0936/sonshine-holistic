import { defineConfig } from 'vitest/config';
import path from 'node:path';

// Tests run the Worker in Node against the real migrations, on Node's built-in SQLite (tests/helpers/fake-d1.ts).
export default defineConfig({
  resolve: { alias: { '@client': path.resolve(__dirname, '../clients', process.env.CLIENT || 'sonshine') } },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
});
