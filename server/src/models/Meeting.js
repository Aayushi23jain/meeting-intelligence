import mongoose from 'mongoose';
const schema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    title: { type: String, default: 'Untitled meeting' },
    sourceType: {
      type: String,
      enum: ['transcript', 'audio', 'video', 'nylas'],
      default: 'transcript',
    },
    originalName: String,
    storageKey: String,
    mimeType: String,
    fileSize: Number,
    // Set when a Nylas Notetaker bot records a live meeting instead of a file upload.
    meetingLink: String,
    nylas: {
      notetakerId: { type: String, index: true },
      state: String,
      meetingState: String,
      joinTime: Date,
    },
    transcript: { type: String, default: '' },
    transcriptLines: [
      { id: String, speaker: String, text: String, timestamp: String, startSeconds: Number },
    ],
    summary: { type: String, default: '' },
    decisions: [{ text: String, timestamp: String }],
    speakers: [{ name: String, wordCount: Number, sentiment: String }],
    processingStatus: {
      type: String,
      enum: ['uploaded', 'scheduled', 'recording', 'queued', 'processing', 'completed', 'failed', 'cancelled'],
      default: 'uploaded',
    },
    processingError: String,
    analytics: { sentiment: String, engagement: Number },
    processedAt: Date,
  },
  { timestamps: true },
);
export default mongoose.model('Meeting', schema);
