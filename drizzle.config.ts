import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './src/db/migrations',
  dialect: 'sqlite',
  dbCredentials: {
    url: process.env.DEV_METRICS_DB ?? './dev-metrics.db',
  },
  strict: true,
  verbose: true,
});
