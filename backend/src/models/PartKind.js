import mongoose from 'mongoose';
import { PART_SHAPES } from '../config/partOptions.js';
import { recordsActivity } from '../utils/activity.js';
import './MotorcycleModel.js';
import './Product.js';

/**
 * A kind of part nobody could match to a catalogue product: what is known about
 * it, shared by every branch and kept for good. The pieces themselves, with
 * their photos and prices, are PartPiece records pointing here.
 */
const partKindSchema = new mongoose.Schema(
  {
    name: { type: String, required: [true, 'Name is required'], trim: true, maxlength: [150, 'Name cannot exceed 150 characters'] },
    // What else people call it, including the names of kinds merged into it.
    aliases: [{ type: String, trim: true, maxlength: 150 }],
    shape: { type: String, enum: PART_SHAPES, required: [true, 'Shape is required'] },
    tags: [{ type: String, trim: true, lowercase: true, maxlength: 40 }],
    motorcycleModels: [{ type: mongoose.Schema.Types.ObjectId, ref: 'MotorcycleModel' }],
    notes: { type: String, trim: true, maxlength: [2000, 'Notes cannot exceed 2000 characters'] },
    // For brakes, steering or wheels: its pieces may not be sold.
    isSafetyPart: { type: Boolean, default: false },
    // The catalogue product it turned out to be.
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product' },
    // Set when this was a duplicate. Kept, so nothing that points here is lost.
    mergedInto: { type: mongoose.Schema.Types.ObjectId, ref: 'PartKind' },
  },
  { timestamps: true }
);

partKindSchema.index({ shape: 1, mergedInto: 1 });
partKindSchema.plugin(recordsActivity, { entity: 'PartKind' });

export default mongoose.model('PartKind', partKindSchema, 'part_kinds');
