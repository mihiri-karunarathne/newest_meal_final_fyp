import { execSync } from 'child_process';
import { Client } from 'pg';

function run(cmd) {
  console.log(`\n> ${cmd}`);
  execSync(cmd, { stdio: 'inherit', env: process.env });
}

async function shouldSeed(databaseUrl) {
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    const res = await client.query('SELECT COUNT(*)::int AS cnt FROM "DietType"');
    return (res.rows[0]?.cnt ?? 0) === 0;
  } catch {
    return true;
  } finally {
    await client.end();
  }
}

async function main() {
  run('npx prisma generate');

  const dbUrl = process.env.DATABASE_URL;
  if (dbUrl && !dbUrl.includes('localhost') && !dbUrl.includes('127.0.0.1')) {
    console.log('Cloud DATABASE_URL detected — syncing schema and triggers...');
    run('npx prisma db push --skip-generate');
    run('npx tsx scripts/apply-triggers.ts');

    const empty = await shouldSeed(dbUrl);
    if (empty) {
      console.log('Empty database detected — seeding MOH Circular 01-21/2015 + demo data...');
      run('npx tsx prisma/seed.ts');
    } else {
      console.log('Database already seeded — skipping initial seed.');
      run('npx tsx scripts/ensure-47-wards.ts');
    }
    run('npx tsx scripts/ensure-demo-updates.ts');
  } else {
    console.log('Local or unset DATABASE_URL — skipping cloud DB push during build.');
  }

  run('npx next build');
}

main().catch((err) => {
  console.error('Vercel build failed:', err);
  process.exit(1);
});
