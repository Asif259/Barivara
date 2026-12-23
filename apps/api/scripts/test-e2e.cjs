const { spawnSync } = require('node:child_process');

// Require an explicitly provided, disposable local database before Nest loads .env.
const databaseUrl = process.env.DATABASE_URL;
let database;
try {
  database = new URL(databaseUrl);
} catch {
  console.error('Set DATABASE_URL to a local PostgreSQL database named barivara_test.');
  process.exit(1);
}
if (!['postgresql:', 'postgres:'].includes(database.protocol) ||
    !['localhost', '127.0.0.1', '[::1]'].includes(database.hostname) ||
    database.pathname !== '/barivara_test') {
  console.error('Integration tests require a disposable local database named barivara_test.');
  process.exit(1);
}

const result = spawnSync(process.execPath, [require.resolve('jest/bin/jest'),
  '--config', './test/jest-e2e.json', '--runInBand', ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: {
    ...process.env,
    NODE_ENV: 'test',
    DATABASE_URL: databaseUrl,
    JWT_ACCESS_SECRET: 'integration-test-access-key-only',
    JWT_REFRESH_SECRET: 'integration-test-refresh-key-only',
    SUPABASE_URL: '',
    SUPABASE_SERVICE_ROLE_KEY: '',
    SMTP_USER: '',
    SMTP_PASS: '',
    GROQ_API_KEY: '',
    GEMINI_API_KEY: '',
    OPENAI_API_KEY: '',
    RENT_REMINDER_AUTOMATION_ENABLED: 'false',
    RENT_MONTHLY_AUTOMATION_ENABLED: 'false',
    RENT_OVERDUE_AUTOMATION_ENABLED: 'false',
  },
});
process.exitCode = result.status ?? 1;
