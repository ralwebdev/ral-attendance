import mongoose from 'mongoose';
const { Schema } = mongoose;
const daySchema = new Schema({ dateIST: { type: String, required: true, unique: true }, capacity: { type: Number, required: true }, version: { type: Number, default: 0 } }, { collection: 'practice_days', timestamps: true });
const bookingSchema = new Schema({ dateIST: { type: String, required: true }, studentId: { type: Schema.Types.ObjectId, ref: 'User', required: true }, startLocal: { type: String, required: true }, endLocal: { type: String, required: true }, status: { type: String, enum: ['BOOKED', 'CHECKED_IN', 'COMPLETED', 'CANCELLED'], default: 'BOOKED' }, entryCode: { type: String, required: true }, exitCode: { type: String, required: true }, checkedInAt: Date, checkedOutAt: Date, checkedInBy: { type: Schema.Types.ObjectId, ref: 'User' }, checkedOutBy: { type: Schema.Types.ObjectId, ref: 'User' } }, { collection: 'practice_bookings', timestamps: true });
bookingSchema.index({ dateIST: 1, status: 1 });
export const PracticeDay = mongoose.models.PracticeDay || mongoose.model('PracticeDay', daySchema);
export const PracticeBooking = mongoose.models.PracticeBooking || mongoose.model('PracticeBooking', bookingSchema);
export const practiceModels = [PracticeDay, PracticeBooking];
