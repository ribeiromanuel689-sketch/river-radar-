import { defineConfig } from 'drizzle-kit';
import * as dotenv from 'dotenv';

dotenv.config();

const databaseUrl = process.env['DATABASE_URL']?.trim();

function resolveDrizzleSsl(urlStr: string): boolean | { rejectUnauthorized: false } {
  const explicit = (process.env['DATABASE_SSL'] || '').trim().toLowerCase();
  if (explicit === 'false' || explicit === '0' || explicit === 'disable') return false;
  if (explicit === 'true' || explicit === '1' || explicit === 'require') {
    return { rejectUnauthorized: false };
  }
  try {
    const parsed = new URL(urlStr);
    const sslMode = (parsed.searchParams.get('sslmode') || '').toLowerCase();
    if (sslMode === 'disable') return false;
    if (sslMode === 'verify-full' || sslMode === 'verify-ca') return true;
    if (sslMode === 'require') return { rejectUnauthorized: false };
    const host = parsed.hostname.toLowerCase();
    if (host.endsWith('.render.com') || host.endsWith('.neon.tech') || host.endsWith('.supabase.co')) {
      return { rejectUnauthorized: false };
    }
  } catch {
    // Default below
  }
  return false;
}

function buildDrizzleConfig() {
  if (databaseUrl) {
    const parsedUrl = new URL(databaseUrl);
    const sslMode = resolveDrizzleSsl(databaseUrl);
    const needsSslParam = Boolean(sslMode) && !parsedUrl.searchParams.has('sslmode');
    const finalUrl = needsSslParam
      ? `${databaseUrl}${databaseUrl.includes('?') ? '&' : '?'}sslmode=require`
      : databaseUrl;

    return defineConfig({
      schema: './src/db/schema.ts',
      out: './drizzle',
      dialect: 'postgresql',
      schemaFilter: ['public'],
      dbCredentials: {
        url: finalUrl,
      },
      verbose: true,
    });
  }

  const sqlHost = process.env['SQL_HOST'];
  const sqlDbName = process.env['SQL_DB_NAME'];
  const user = process.env['SQL_ADMIN_USER'] || process.env['SQL_USER'];
  const password = process.env['SQL_ADMIN_PASSWORD'] || process.env['SQL_PASSWORD'];

  if (!sqlHost) throw new Error('DATABASE_URL or SQL_HOST must be set in environment variables.');
  if (!sqlDbName) throw new Error('DATABASE_URL or SQL_DB_NAME must be set in environment variables.');
  if (!user) throw new Error('DATABASE_URL or SQL_ADMIN_USER must be set in environment variables.');
  if (!password) throw new Error('DATABASE_URL or SQL_ADMIN_PASSWORD must be set in environment variables.');

  return defineConfig({
    schema: './src/db/schema.ts',
    out: './drizzle',
    dialect: 'postgresql',
    schemaFilter: ['public'],
    dbCredentials: {
      host: sqlHost,
      user,
      password,
      database: sqlDbName,
      ssl: false,
    },
    verbose: true,
  });
}

export default buildDrizzleConfig();
