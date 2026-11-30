import fs from 'fs';
import path from 'path';
import { Client } from 'pg';

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('DATABASE_URL is required');
    process.exit(1);
  }
  const sqlPath = path.resolve(process.cwd(), 'prisma/triggers.sql');
  const sql = fs.readFileSync(sqlPath, 'utf-8');

  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    await client.query(sql);
    console.log('Applied PostgreSQL integrity triggers and constraints cleanly.');
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error('Failed to apply triggers:', err);
  process.exit(1);
});
