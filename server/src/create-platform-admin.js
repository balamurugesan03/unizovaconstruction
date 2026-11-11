/* Create a Unizova platform admin (Super Admin panel at /admin), or reset its password.
   Run: npm run platform-admin -- <email> <password> ["Full Name"]   (from /server) */
import 'dotenv/config';
import mongoose from 'mongoose';
import { PlatformAdmin } from './models/index.js';

const [email, password, name = 'Unizova Admin'] = process.argv.slice(2);

async function run() {
  if (!email || !password) {
    console.error('Usage: node src/create-platform-admin.js <email> <password> ["Full Name"]');
    process.exit(1);
  }
  if (password.length < 6) {
    console.error('✖ Password must be at least 6 characters');
    process.exit(1);
  }
  await mongoose.connect(process.env.MONGO_URI);
  let admin = await PlatformAdmin.findOne({ email: email.toLowerCase().trim() });
  if (admin) {
    admin.set({ password, active: true });
    await admin.save();
    console.log(`✔ Password reset for platform admin ${admin.email}`);
  } else {
    admin = await PlatformAdmin.create({ name, email, password });
    console.log(`✔ Platform admin created: ${admin.email}`);
  }
  await mongoose.disconnect();
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
