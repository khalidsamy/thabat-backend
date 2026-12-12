const mongoose = require('mongoose');

const messageSchema = new mongoose.Schema(
  {
    role: { type: String, enum: ['user', 'model'], required: true },
    text: { type: String, required: true, maxlength: 4000 },
    at: { type: Date, default: Date.now },
  },
  { _id: false }
);

/**
 * One conversation with the assistant.
 *
 * Kept per user so a person can reopen what they asked last week instead of
 * starting from nothing. The assistant only ever sends the last few turns to
 * the model, but the record here is the whole conversation.
 */
const chatConversationSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    title: { type: String, default: '', maxlength: 120 },
    messages: { type: [messageSchema], default: [] },
    lastMessageAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

// The list screen asks for one user's conversations, newest first.
chatConversationSchema.index({ user: 1, lastMessageAt: -1 });

// A conversation is kept for 30 days after its last turn and then MongoDB
// deletes it. What someone asks the assistant is the most personal thing this
// app stores, so it should not sit there forever because nobody remembered to
// clear it. The window restarts with each new turn, so an active conversation
// is never cut in the middle.
const RETENTION_DAYS = 30;

chatConversationSchema.index(
  { lastMessageAt: 1 },
  { expireAfterSeconds: RETENTION_DAYS * 24 * 60 * 60 },
);

module.exports = mongoose.model('ChatConversation', chatConversationSchema);
