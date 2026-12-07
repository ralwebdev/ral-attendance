import mongoose from 'mongoose';

// CI-only local replica set; never run against an existing database server.
const uri = 'mongodb://127.0.0.1:27017/admin?directConnection=true';
let connected = false;
for (let attempt = 0; attempt < 30 && !connected; attempt++) {
  try { await mongoose.connect(uri, { serverSelectionTimeoutMS: 1000 }); connected = true; }
  catch { await new Promise(resolve => setTimeout(resolve, 1000)); }
}
if (!connected) throw new Error('Test MongoDB did not start');
await mongoose.connection.db.admin().command({ replSetInitiate: { _id: 'raltest', members: [{ _id: 0, host: '127.0.0.1:27017' }] } });
for (let attempt = 0; attempt < 30; attempt++) {
  const hello = await mongoose.connection.db.admin().command({ hello: 1 });
  if (hello.isWritablePrimary) { await mongoose.disconnect(); process.exit(0); }
  await new Promise(resolve => setTimeout(resolve, 1000));
}
throw new Error('Test MongoDB did not elect a primary');
