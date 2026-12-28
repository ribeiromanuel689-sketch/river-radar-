import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool, type PoolConfig } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

function resolveSslConfig(connectionString: string): PoolConfig['ssl'] {
  const explicitSsl = (process.env['DATABASE_SSL'] || '').trim().toLowerCase();
  if (explicitSsl === 'false' || explicitSsl === '0' || explicitSsl === 'disable') {
    return false;
  }
  if (explicitSsl === 'true' || explicitSsl === '1' || explicitSsl === 'require') {
    return { rejectUnauthorized: false };
  }

  try {
    const parsed = new URL(connectionString);
    const sslMode = (parsed.searchParams.get('sslmode') || '').toLowerCase();
    if (sslMode === 'disable') return false;
    if (sslMode === 'verify-full' || sslMode === 'verify-ca') return true;
    if (sslMode === 'require' || sslMode === 'prefer' || sslMode === 'no-verify') {
      return { rejectUnauthorized: false };
    }

    const host = parsed.hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1') {
      return false;
    }
    if (
      host.endsWith('.render.com') ||
      host.endsWith('.neon.tech') ||
      host.endsWith('.supabase.co') ||
      host.endsWith('.supabase.com') ||
      host.endsWith('.rlwy.net') ||
      host.endsWith('.fly.dev') ||
      host.endsWith('.aivencloud.com')
    ) {
      return { rejectUnauthorized: false };
    }
    // Render internal Postgres hostnames (e.g. dpg-xxxx-a) normally do not require TLS
    if (/^dpg-[a-z0-9-]+$/i.test(host)) {
      return false;
    }
    if (process.env['NODE_ENV'] === 'production') {
      return { rejectUnauthorized: false };
    }
  } catch {
    // Fall back to non-SSL if URL parsing fails
  }

  return false;
}

export function hasDatabaseEnvConfig(): boolean {
  return Boolean(
    process.env['DATABASE_URL']?.trim() ||
      (process.env['SQL_HOST']?.trim() && process.env['SQL_DB_NAME']?.trim()),
  );
}

export function buildPoolConfig(): PoolConfig {
  const databaseUrl = process.env['DATABASE_URL']?.trim();
  if (databaseUrl) {
    return {
      connectionString: databaseUrl,
      ssl: resolveSslConfig(databaseUrl),
      max: 10,
      connectionTimeoutMillis: 15000,
    };
  }

  const sqlPort = Number(process.env['SQL_PORT'] || 5432);
  return {
    host: process.env['SQL_HOST'],
    port: Number.isFinite(sqlPort) ? sqlPort : 5432,
    user: process.env['SQL_USER'],
    password: process.env['SQL_PASSWORD'],
    database: process.env['SQL_DB_NAME'],
    max: 10,
    connectionTimeoutMillis: 15000,
  };
}

export const createPool = () => {
  if (!global._postgresPool) {
    if (!hasDatabaseEnvConfig()) {
      console.warn(
        '[River Radar DB] Nenhuma configuração PostgreSQL encontrada (defina DATABASE_URL ou SQL_HOST/SQL_USER/SQL_PASSWORD/SQL_DB_NAME).',
      );
    }
    global._postgresPool = new Pool(buildPoolConfig());

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return global._postgresPool;
};

const pool = createPool();
export const db = drizzle(pool, { schema });
