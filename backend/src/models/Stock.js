import mongoose from 'mongoose';
import { recordsActivity } from '../utils/activity.js';
import { hidesUnlistedParts } from '../utils/hidesUnlistedParts.js';

const stockSchema = new mongoose.Schema(
  {
    product: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Product',
      required: [true, 'Product is required']
    },
    branch: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Branch',
      required: [true, 'Branch is required']
    },
    quantity: {
      type: Number,
      required: [true, 'Quantity is required'],
      // Below zero only through a sale at a branch that allows selling without
      // stock (deductStock and reserveStock set $locals.allowNegative), or when
      // a change moves an already negative row back up, such as a restock or a
      // refund. Nothing else may make a row negative or more negative.
      validate: {
        validator: function (value) {
          if (value >= 0 || this.$locals?.allowNegative === true) return true;
          const loaded = this.$locals?.loadedQuantity;
          return typeof loaded === 'number' && value >= loaded;
        },
        message: 'Quantity cannot be negative',
      },
      default: 0
    },
    reservedQuantity: {
      type: Number,
      min: [0, 'Reserved quantity cannot be negative'],
      default: 0
    },
    reorderPoint: {
      type: Number,
      min: [0, 'Reorder point cannot be negative'],
      default: 10
    },
    reorderQuantity: {
      type: Number,
      min: [0, 'Reorder quantity cannot be negative'],
      default: 50
    },
    costPrice: {
      type: Number,
      // A part that is not in the catalogue may have cost anything: absent is unknown.
      required: [function () { return !this.unlistedPart; }, 'Cost price is required'],
      min: [0, 'Cost price cannot be negative']
    },
    sellingPrice: {
      type: Number,
      required: [true, 'Selling price is required'],
      min: [0, 'Selling price cannot be negative']
    },
    supplier: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Supplier'
    },
    location: {
      type: String,
      trim: true,
      maxlength: [100, 'Location cannot exceed 100 characters']
    },
    lastRestockedAt: {
      type: Date
    },
    lastRestockedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User'
    }
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
  }
);

// CRITICAL: Compound unique index - one stock record per product+branch combination
stockSchema.index({ product: 1, branch: 1 }, { unique: true });
stockSchema.index({ branch: 1 });
stockSchema.index({ quantity: 1 });

// Remember the stored quantity, for the validator's "moving back up" case.
stockSchema.post('init', function () {
  this.$locals.loadedQuantity = this.quantity;
});

// Virtual for available quantity
stockSchema.virtual('available').get(function() {
  return Math.max(0, this.quantity - this.reservedQuantity);
});

// Alias for backward compatibility
stockSchema.virtual('availableQuantity').get(function() {
  return this.available;
});

// Virtual to check if stock is low
stockSchema.virtual('isLowStock').get(function() {
  return this.quantity <= this.reorderPoint;
});

// Virtual for stock status
stockSchema.virtual('stockStatus').get(function() {
  if (this.quantity <= 0) return 'out-of-stock';
  if (this.quantity <= this.reorderPoint) return 'low-stock';
  return 'in-stock';
});

// Method to check if sufficient stock is available
stockSchema.methods.hasSufficientStock = function(requestedQuantity) {
  return this.available >= requestedQuantity;
};

// Method to reserve stock (for orders)
// `allowNegative` is for a sale at a branch that allows selling without stock.
stockSchema.methods.reserveStock = async function(quantity, { allowNegative = false } = {}) {
  if (!allowNegative && !this.hasSufficientStock(quantity)) {
    throw new Error('Insufficient stock available');
  }
  this.reservedQuantity += quantity;
  if (allowNegative) this.$locals.allowNegative = true;
  return await this.save();
};

// Method to release reserved stock (order cancelled)
stockSchema.methods.releaseReservedStock = async function(quantity) {
  this.reservedQuantity = Math.max(0, this.reservedQuantity - quantity);
  return await this.save();
};

// Method to deduct stock (order completed)
// `allowNegative` lets the quantity go below zero; see reserveStock.
stockSchema.methods.deductStock = async function(quantity, { allowNegative = false } = {}) {
  if (!allowNegative && quantity > this.quantity) {
    throw new Error('Cannot deduct more than available quantity');
  }
  if (allowNegative) this.$locals.allowNegative = true;
  this.quantity -= quantity;
  this.reservedQuantity = Math.max(0, this.reservedQuantity - quantity);
  return await this.save();
};

stockSchema.plugin(hidesUnlistedParts, { identifiedBy: ['_id', 'product'] });
stockSchema.plugin(recordsActivity, { entity: 'Stock' });

const Stock = mongoose.model('Stock', stockSchema);

export default Stock;
