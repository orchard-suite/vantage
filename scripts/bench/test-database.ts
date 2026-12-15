/**
 * What it costs to hand a hub test its database (VAN-5065): a clean one,
 * and one holding a world, each after a test that wrote. In processor
 * time, so a busy machine reads the same as an idle one.
 *
 *   bun scripts/bench/test-database.ts [--loans 200]
 */
import { TestPool } from '../../packages/hub/src/db/test-pool.ts';

const loans = Number(process.argv[process.argv.indexOf('--loans') + 1]) || 200;
const pool = new TestPool();
const millis = (from: NodeJS.CpuUsage): number => {
  const spent = process.cpuUsage(from);
  return (spent.user + spent.system) / 1000;
};
const WRITE = "insert into orgs (id, name, slug) select gen_random_uuid(), 'o' || g, 'bench-' || g from generate_series(1, 50) g";

async function time(world: string | undefined): Promise<number> {
  let spent = 0;
  for (let i = 0; i < loans; i++) {
    const from = process.cpuUsage();
    const loan = await pool.take(world);
    spent += millis(from);
    if (world !== undefined && loan.kept === undefined) {
      await loan.db.exec(WRITE);
      await loan.keep({});
    }
    await loan.db.exec(WRITE.replace('bench-', `again-${i}-`));
    await loan.db.close();
  }
  return spent / loans;
}

const start = process.cpuUsage();
await (await pool.take()).db.close();
console.log(`the first database of a process: ${millis(start).toFixed(0)} ms`);
console.log(`a clean database, after a test that wrote: ${(await time(undefined)).toFixed(1)} ms`);
console.log(`a database holding a world, after a test that wrote: ${(await time('bench')).toFixed(1)} ms`);
process.exit(0);
