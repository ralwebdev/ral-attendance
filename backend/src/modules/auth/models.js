import mongoose from 'mongoose';

const userSchema = new mongoose.Schema({
  userId: { type: String, required: true, unique: true },
  name: { type: String, required: true },
  emailNormalized: { type: String, required: true, unique: true },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ['ADMIN', 'CEO', 'FACULTY', 'STUDENT'], required: true },
  isActive: { type: Boolean, default: true },
  authVersion: { type: Number, default: 0 },
  resetHash: { type: String, select: false },
  resetExpiresAt: { type: Date, select: false }
}, { timestamps: true, collection: 'users' });

const sessionSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  tokenHash: { type: String, required: true, unique: true },
  familyId: { type: String, index: true },
  rotatedAt: Date,
  authVersion: { type: Number, required: true },
  expiresAt: { type: Date, required: true, index: { expires: 0 } },
  revokedAt: { type: Date, default: null }
}, { timestamps: true, collection: 'refresh_sessions' });

export const User = mongoose.models.User || mongoose.model('User', userSchema);
export const RefreshSession = mongoose.models.RefreshSession || mongoose.model('RefreshSession', sessionSchema);
