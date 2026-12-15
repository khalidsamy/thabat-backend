const mongoose = require('mongoose');

/**
 * A confirmation the owner was shown, and the exact thing it was about.
 *
 * The raw value never reaches this collection: only its hash. A confirmation is
 * bound to one action, one target and one version of that target, it expires,
 * and it can be spent once. Spending it is a single atomic update, so two
 * requests racing on the same confirmation cannot both win.
 */
const adminConfirmSchema = new mongoose.Schema(
  {
    nonceHash: { type: String, required: true, unique: true },
    action: { type: String, required: true },
    targetId: { type: String, required: true },
    version: { type: String, required: true },
    // The state of the world the owner was shown, such as which announcement was
    // live at the time. A confirmation cannot be spent against a different one.
    context: { type: String, default: '' },
    actor: { type: String, required: true },
    issuedAt: { type: Date, default: Date.now },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date, default: null },
  },
  { versionKey: false },
);

// Expired confirmations clean themselves up; an unspent one is worthless anyway.
adminConfirmSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.models.AdminConfirm || mongoose.model('AdminConfirm', adminConfirmSchema);
