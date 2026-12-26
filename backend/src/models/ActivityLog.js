import mongoose from 'mongoose';

/** Every kind of entry. The activity page filters on these. */
export const ACTIVITY_ACTIONS = [
  'created',
  'updated',
  'status_changed',
  'payment',
  'refund',
  'refund_requested',
  'refund_rejected',
  'void',
  'price_changed',
  'stock_added',
  'stock_removed',
  'archived',
  'restored',
  'password_changed',
  'login',
  'login_failed',
  'logout',
];

/**
 * One thing one person did. Written by utils/activity.js, never edited.
 *
 * Names are copied in rather than looked up later, so an entry still reads the
 * same after the person, product or order it mentions is renamed or archived.
 */
const activityLogSchema = new mongoose.Schema(
  {
    action: { type: String, enum: ACTIVITY_ACTIONS, required: true },
    // Model name and id of the record that changed.
    entity: { type: String, required: true },
    entityId: { type: mongoose.Schema.Types.ObjectId, required: true },
    // What people call it: an order number, a product name.
    label: String,
    branch: { type: mongoose.Schema.Types.ObjectId, ref: 'Branch' },
    actor: {
      id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
      name: { type: String, required: true },
      role: { type: String, required: true },
    },
    // Old and new values, already written the way a person reads them.
    changes: [{ _id: false, field: String, from: String, to: String }],
    note: String,
    // Only on entries that moved money. `amount` is signed and is what stayed
    // in the shop: change handed back is not counted.
    payment: {
      type: new mongoose.Schema(
        { amount: Number, method: String, methodBefore: String, paidBefore: Number, paidAfter: Number },
        { _id: false }
      ),
      default: undefined,
    },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

activityLogSchema.index({ createdAt: -1 });
activityLogSchema.index({ 'actor.id': 1, createdAt: -1 });
activityLogSchema.index({ branch: 1, createdAt: -1 });
activityLogSchema.index({ action: 1, createdAt: -1 });
activityLogSchema.index({ entityId: 1, createdAt: -1 });

const refuse = () => {
  throw new Error('The activity log cannot be changed');
};
activityLogSchema.pre('save', function () {
  if (!this.isNew) refuse();
});
activityLogSchema.pre('deleteOne', { document: true, query: false }, refuse);
activityLogSchema.pre(
  ['updateOne', 'updateMany', 'replaceOne', 'deleteOne', 'deleteMany', 'findOneAndUpdate', 'findOneAndReplace', 'findOneAndDelete'],
  { document: false, query: true },
  refuse
);

export default mongoose.model('ActivityLog', activityLogSchema);
