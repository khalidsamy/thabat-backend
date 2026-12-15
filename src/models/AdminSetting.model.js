const mongoose = require('mongoose');

/**
 * The door's own switches, in one document.
 *
 * Today that is one switch: whether new signups are open. It lives in the
 * database rather than in the process, so a restart does not quietly reopen
 * registration and the state is the same for every instance.
 */
const adminSettingSchema = new mongoose.Schema(
  {
    key: { type: String, unique: true, default: 'door' },
    signupsPaused: { type: Boolean, default: false },
    signupsPausedReason: { type: String, default: '' },
    signupsPausedAt: { type: Date, default: null },
    signupsPausedBy: { type: String, default: '' },
  },
  { versionKey: false },
);

module.exports = mongoose.models.AdminSetting || mongoose.model('AdminSetting', adminSettingSchema);
