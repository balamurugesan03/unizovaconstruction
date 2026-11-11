/* Create a company Super Admin login, or reset its password if that email already exists.
   Run: node src/create-admin.js <email> <password> ["Full Name"] [COMPANY-CODE]
   (company code e.g. UZ-0001; may be left out when there is only one company).
   New companies are normally created from the Super Admin panel (/admin). */
import 'dotenv/config';
import mongoose from 'mongoose';
import { User, Tenant } from './models/index.js';

const [email, password, name = 'Super Admin', companyCode] = process.argv.slice(2);

async function run() {
  if (!email || !password) {
    console.error('Usage: node src/create-admin.js <email> <password> ["Full Name"]');
    process.exit(1);
  }
  if (password.length < 6) {
    console.error('✖ Password must be at least 6 characters');
    process.exit(1);
  }
  await mongoose.connect(process.env.MONGO_URI);

  let user = await User.findOne({ email: email.toLowerCase().trim() });
  if (user) {
    user.password = password;
    user.role = 'Super Admin';
    user.active = true;
    await user.save();
    console.log(`✔ Password reset for ${user.email} (Super Admin)`);
  } else {
    const companies = companyCode ? await Tenant.find({ code: companyCode.toUpperCase() }) : await Tenant.find().limit(2);
    if (companies.length !== 1) {
      console.error(companyCode ? `✖ Company ${companyCode} not found` : '✖ Pass the company code (e.g. UZ-0001) as the 4th argument');
      process.exit(1);
    }
    user = await User.create({ tenant: companies[0]._id, name, email, password, role: 'Super Admin', designation: 'Managing Director' });
    console.log(`✔ Super Admin created: ${user.email}`);
  }
  await mongoose.disconnect();
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
