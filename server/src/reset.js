/* Erase all business data (leads, projects, stock, bills, …) of EVERY company but keep companies,
   plans, platform payments, platform admins and company Super Admin logins.
   Run: npm run reset   (production: NODE_ENV=production node src/reset.js --force) */
import 'dotenv/config';
import mongoose from 'mongoose';
import { User, Setting, Tenant } from './models/index.js';

const KEEP = new Set(['users', 'tenants', 'plans', 'tenantpayments', 'platformadmins']);

async function run() {
  if (process.env.NODE_ENV === 'production' && !process.argv.includes('--force')) {
    console.error('✖ Reset erases all data. Refusing in production (pass --force to override).');
    process.exit(1);
  }
  await mongoose.connect(process.env.MONGO_URI);
  const db = mongoose.connection.db;

  for (const { name } of await db.listCollections().toArray()) {
    if (KEEP.has(name) || name.startsWith('system.')) continue;
    // Company document counters ("<tenantId>:PRJ") restart; platform counters (UZ-0001 company codes) stay
    const { deletedCount } = await db.collection(name).deleteMany(name === 'counters' ? { _id: /:/ } : {});
    console.log(`  ${name}: ${deletedCount} removed`);
  }

  const { deletedCount } = await User.deleteMany({ role: { $ne: 'Super Admin' } });
  console.log(`  users: ${deletedCount} removed`);
  await User.updateMany({}, { $unset: { client: 1, subcontractor: 1, worker: 1 } });
  for (const t of await Tenant.find()) await Setting.create({ tenant: t._id, key: 'company', companyName: t.name });

  const admins = await User.find({}, 'email');
  console.log(`✔ Data erased. Remaining login(s): ${admins.map((u) => u.email).join(', ') || 'none'}`);
  await mongoose.disconnect();
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
