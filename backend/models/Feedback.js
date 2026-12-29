import mongoose from 'mongoose';

const FeedbackSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true },
    userId: { type: String, default: null },
    userEmail: { type: String, default: null },
    userName: { type: String, default: 'Guest' },
    targetUrl: { type: String, default: '' },
    productName: { type: String, default: '' },
    overallScore: { type: Number, default: 0 },
    rating: { type: Number, required: true, min: 1, max: 5 },
    tags: { type: [String], default: [] },
    comment: { type: String, required: true },
    timestamp: { type: String, required: true },
  },
  {
    timestamps: true,
  }
);

export default mongoose.models.Feedback || mongoose.model('Feedback', FeedbackSchema);
