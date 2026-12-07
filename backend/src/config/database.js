import mongoose from 'mongoose';

export async function connectDatabase(uri) {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000, autoIndex: false });
}

export function databaseReady() {
  return mongoose.connection.readyState === 1;
}
