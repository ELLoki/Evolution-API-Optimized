import { ConfigService, Database } from '@config/env.config';
import { Logger } from '@config/logger.config';
import { PrismaClient } from '@prisma/client';

export class Query<T> {
  where?: T;
  sort?: 'asc' | 'desc';
  page?: number;
  offset?: number;
}

// The Postgres driver adapter ignores the `schema` query parameter that `prisma migrate` honors, so it is passed explicitly.
export function postgresSchemaFrom(connectionString: string): string | undefined {
  try {
    return new URL(connectionString).searchParams.get('schema') || undefined;
  } catch {
    return undefined;
  }
}

function parsePositiveIntParam(connectionString: string, param: string): number | undefined {
  try {
    const raw = new URL(connectionString).searchParams.get(param);
    if (!raw) return undefined;
    const val = Number.parseInt(raw, 10);
    return Number.isInteger(val) && val > 0 ? val : undefined;
  } catch {
    return undefined;
  }
}

// Prisma 7 exige driver adapter. Carrega sob demanda apenas o adapter configurado em DATABASE_PROVIDER.
function createPrismaAdapter(dbConfig: Database) {
  const connectionString = dbConfig.CONNECTION.URI;
  const provider = process.env.DATABASE_PROVIDER ?? dbConfig.PROVIDER ?? 'postgresql';
  const poolMax = parsePositiveIntParam(connectionString, 'connection_limit') ?? dbConfig.POOL?.MAX ?? 5;
  const poolTimeoutSec = parsePositiveIntParam(connectionString, 'pool_timeout');
  const connectionTimeoutMillis =
    poolTimeoutSec !== undefined ? poolTimeoutSec * 1000 : (dbConfig.POOL?.CONNECTION_TIMEOUT_MS ?? 10000);
  const idleTimeoutMillis = dbConfig.POOL?.IDLE_TIMEOUT_MS ?? 30000;

  if (provider === 'mysql') {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { PrismaMariaDb } = require('@prisma/adapter-mariadb');
    return new PrismaMariaDb(connectionString);
  }

  // postgresql e psql_bouncer usam o adapter do Postgres com pool enxuto (ideal para Neon/Supabase/Northflank/free tier)
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { PrismaPg } = require('@prisma/adapter-pg');
  const schema = postgresSchemaFrom(connectionString);
  return new PrismaPg(
    {
      connectionString,
      max: poolMax,
      idleTimeoutMillis,
      connectionTimeoutMillis,
      keepAlive: true,
    },
    schema ? { schema } : undefined,
  );
}

export class PrismaRepository extends PrismaClient {
  constructor(private readonly configService: ConfigService) {
    super({ adapter: createPrismaAdapter(configService.get<Database>('DATABASE')) });
  }

  private readonly logger = new Logger('PrismaRepository');

  public async onModuleInit() {
    await this.$connect();
    this.logger.info('Repository:Prisma - ON');
  }

  public async onModuleDestroy() {
    await this.$disconnect();
    this.logger.warn('Repository:Prisma - OFF');
  }
}
