/* One-time upgrade of a single-company database to multi-company.
   Puts all existing data under one company (from the current company settings) with a Lifetime licence.
   Safe to run again: it only touches records that have no company yet.
   Run: npm run migrate   (from /server) */
import 'dotenv/config';
import mongoose from 'mongoose';
import { Tenant } from './models/index.js';
import { Counter } from './models/plugins.js';

const PLATFORM_PREFIXES = new Set(['UZ', 'UZP']);

async function run() {
  await mongoose.connect(process.env.MONGO_URI);
  const db = mongoose.connection.db;

  let tenant = await Tenant.findOne().sort('createdAt');
  if (!tenant) {
    const s = await db.collection('settings').findOne({ key: 'company' });
    tenant = await Tenant.create({
      name: s?.companyName || 'Unizova',
      contactEmail: s?.email || undefined,
      contactPhone: s?.phone,
      address: s?.address,
      gstin: s?.gstin,
      licenseType: 'Lifetime',
    });
    console.log(`✔ Created company ${tenant.code} · ${tenant.name}`);
  } else {
    console.log(`• Using company ${tenant.code} · ${tenant.name}`);
  }

  for (const Model of Object.values(mongoose.models)) {
    if (Model.schema.options.skipTenant || !Model.schema.path('tenant')) continue;
    const { modifiedCount } = await Model.collection.updateMany({ tenant: { $exists: false } }, { $set: { tenant: tenant._id } });
    if (modifiedCount) console.log(`  ${Model.collection.name}: ${modifiedCount} linked`);
  }

  // Old single-company unique indexes → replaced by { tenant, … } versions
  for (const [coll, idx] of [['settings', 'key_1'], ['payrolls', 'month_1']]) {
    try {
      await db.collection(coll).dropIndex(idx);
      console.log(`  dropped index ${coll}.${idx}`);
    } catch { /* already gone */ }
  }
  for (const Model of Object.values(mongoose.models)) {
    try {
      await Model.createIndexes();
    } catch (e) {
      // e.g. two old records share a document number: the app still works, but fix the duplicates and run again
      console.warn(`  ⚠ index on ${Model.collection.name} not created: ${e.message}`);
    }
  }

  // Document number counters become per company: "PRJ" → "<tenantId>:PRJ"
  for (const c of await Counter.find({ _id: { $not: /:/ } }).lean()) {
    if (PLATFORM_PREFIXES.has(c._id)) continue;
    await Counter.updateOne({ _id: `${tenant._id}:${c._id}` }, { $max: { seq: c.seq } }, { upsert: true });
    await Counter.deleteOne({ _id: c._id });
    console.log(`  counter ${c._id} → company scope (${c.seq})`);
  }

  console.log('✔ Migration done');
  await mongoose.disconnect();
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
