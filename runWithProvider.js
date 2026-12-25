const dotenv = require('dotenv');
const { execSync } = require('child_process');
const { cpSync, existsSync, rmSync } = require('fs');
const path = require('path');

dotenv.config();

const { DATABASE_PROVIDER } = process.env;
const databaseProviderDefault = DATABASE_PROVIDER || 'postgresql';

if (!DATABASE_PROVIDER) {
  console.warn(`DATABASE_PROVIDER is not set in the .env file, using default: ${databaseProviderDefault}`);
}

function getMigrationsFolder(provider) {
  switch (provider) {
    case 'psql_bouncer':
      return 'postgresql-migrations';
    default:
      return `${provider}-migrations`;
  }
}

const migrationsFolder = getMigrationsFolder(databaseProviderDefault);
const rawArgs = process.argv.slice(2);
const shouldSyncMigrations = rawArgs.includes('--sync-migrations');
const filteredArgs = rawArgs.filter((arg) => arg !== '--sync-migrations');

// Cross-platform migration folder sync (works identically on Windows, Linux, macOS, Docker, and PaaS)
if (shouldSyncMigrations) {
  const sourceDir = path.join('prisma', migrationsFolder);
  const targetDir = path.join('prisma', 'migrations');
  if (existsSync(targetDir)) {
    rmSync(targetDir, { recursive: true, force: true });
  }
  if (existsSync(sourceDir)) {
    cpSync(sourceDir, targetDir, { recursive: true });
  }
}

let command = filteredArgs.join(' ').replace(/DATABASE_PROVIDER/g, databaseProviderDefault);

const migrationsPattern = new RegExp(`${databaseProviderDefault}-migrations`, 'g');
command = command.replace(migrationsPattern, migrationsFolder);

if (command.includes('rmdir') && existsSync(path.join('prisma', 'migrations'))) {
  rmSync(path.join('prisma', 'migrations'), { recursive: true, force: true });
}

// Prisma 7 prisma.config.ts requires DATABASE_CONNECTION_URI even for `prisma generate` (which does not connect).
const execEnv = { ...process.env };
if (command.includes('prisma generate') && !execEnv.DATABASE_CONNECTION_URI) {
  execEnv.DATABASE_CONNECTION_URI =
    databaseProviderDefault === 'mysql'
      ? 'mysql://user:pass@localhost:3306/evolution'
      : 'postgresql://user:pass@localhost:5432/evolution';
}

try {
  execSync(command, { stdio: 'inherit', env: execEnv });
} catch {
  console.error(`Error executing command: ${command}`);
  process.exit(1);
}
