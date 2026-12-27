import { AsyncLocalStorage } from 'node:async_hooks';
import mongoose from 'mongoose';
import ActivityLog from '../models/ActivityLog.js';
import { USER_ROLES } from '../config/constants.js';
import { roundCurrency } from './currency.js';

const currentRequest = new AsyncLocalStorage();

/**
 * Runs a request handler so that anything it saves is recorded against the
 * signed-in user. asyncHandler does this for every controller; scripts, seeds
 * and imports run outside it and record nothing.
 *
 * @param {import('express').Request} req
 * @param {() => T} handler
 * @returns {T}
 * @template T
 */
export const withActor = (req, handler) => currentRequest.run(req, handler);

const words = (value) => {
  const text = String(value).replace(/[-_]/g, ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
};
const money = (value) =>
  `₱${Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const METHOD_NAMES = { gcash: 'GCash', paymaya: 'PayMaya' };
const methodName = (value) => METHOD_NAMES[value] ?? words(value);
const paymentStatus = (value) => (value === 'pending' ? 'Unpaid' : words(value));
const lines = (items) => items.map((item) => `${item.name} x${item.quantity} at ${money(item.unitPrice)}`).join(', ');

const REQUEST_STATUS = { pending: 'Waiting for approval', approved: 'Approved', rejected: 'Rejected' };
/** Only one request can wait at a time, so the last one is the one that changed. */
const refundRequest = (requests) => {
  const { status, amount, items } = requests.at(-1);
  return `${REQUEST_STATUS[status]}: ${items.map((item) => `${item.name} x${item.quantity}`).join(', ')}, ${money(amount)}`;
};

const PAYMENT_FIELDS = {
  'payment.amountPaid': ['Amount received', money],
  'payment.method': ['Payment method', methodName],
  'payment.status': ['Payment status', paymentStatus],
};
const PRICES = { sellingPrice: ['Selling price', money], costPrice: ['Cost price', money] };
const ACTIVE = { isActive: ['Active'] };

/**
 * What is worth recording per model: how the record is named, and which fields
 * count as a change, as path -> [name people see, optional formatter]. A field
 * that is not listed is never recorded, which is what keeps passwords, tokens
 * and internal counters out.
 */
const TRACKED = {
  SalesOrder: {
    label: (doc) => doc.orderNumber,
    fields: {
      'customer.name': ['Customer'], items: ['Items', lines], discount: ['Discount', money], total: ['Total', money],
      ...PAYMENT_FIELDS, status: ['Status', words], refundedAmount: ['Refunded', money],
      refundRequests: ['Refund request', refundRequest], notes: ['Notes'],
    },
  },
  ServiceOrder: {
    label: (doc) => doc.jobNumber,
    fields: {
      'customer.name': ['Customer'], description: ['Work'], assignedTo: ['Mechanic'], priority: ['Priority', words],
      partsUsed: ['Parts', lines], laborCost: ['Labor', money], otherCharges: ['Other charges', money],
      totalAmount: ['Total', money], ...PAYMENT_FIELDS, status: ['Status', words], notes: ['Notes'],
    },
  },
  // A part that is not in the catalogue is recorded as a PartPiece instead.
  Stock: {
    label: (doc) => nameOf('Product', doc.product),
    when: (doc) => !doc.unlistedPart,
    fields: {
      ...PRICES, reorderPoint: ['Reorder point'], reorderQuantity: ['Reorder quantity'],
      supplier: ['Supplier'], location: ['Location'],
    },
  },
  // Only stock moved by hand. Sales and jobs already have their own entries.
  StockMovement: {
    label: (doc) => nameOf('Product', doc.product),
    when: (doc) => ['restock', 'initial', 'adjustment_add', 'adjustment_remove'].includes(doc.type),
    fields: {},
  },
  StockTransfer: {
    label: (doc) => doc.transferNumber,
    fields: {
      product: ['Product'], quantity: ['Quantity'], fromBranch: ['From'], toBranch: ['To'], status: ['Status', words],
    },
  },
  Product: {
    label: (doc) => doc.name,
    when: (doc) => !doc.unlistedPart,
    fields: {
      name: ['Name'], sku: ['SKU'], barcode: ['Barcode'], brand: ['Brand'], productModel: ['Model'],
      category: ['Category'], motorcycleModels: ['Fits'], ...PRICES, description: ['Description'],
      tags: ['Tags'], isDiscontinued: ['Discontinued'], ...ACTIVE,
    },
  },
  PartPiece: {
    label: (doc) => `${doc.number} ${doc.description}`,
    fields: {
      description: ['Description'], kind: ['Kind'], shape: ['Shape', words], condition: ['Condition', words],
      safety: ['For brakes, steering or wheels', words], suggestedPrice: ['Suggested price', money], ...PRICES,
      source: ['Came from', words], tags: ['Tags'], motorcycleModels: ['Fits'],
      fits: ['Fitted', (fits) => fits.map(({ text, confirmedBy }) => `${text}${confirmedBy ? ' (confirmed)' : ''}`).join(', ')],
      status: ['Status', words],
    },
  },
  PartKind: {
    label: (doc) => doc.name,
    fields: {
      name: ['Name'], aliases: ['Also called'], shape: ['Shape', words], tags: ['Tags'], motorcycleModels: ['Fits'],
      notes: ['Notes'], isSafetyPart: ['For brakes, steering or wheels'], product: ['Catalogue product'], mergedInto: ['Merged into'],
    },
  },
  User: {
    label: (doc) => doc.name,
    fields: { name: ['Name'], email: ['Email'], role: ['Role', words], branch: ['Branch'], ...ACTIVE },
  },
  Branch: {
    label: (doc) => doc.name,
    fields: {
      name: ['Name'], code: ['Code'], 'address.street': ['Street'], 'address.city': ['City'],
      'contact.phone': ['Phone'], 'contact.email': ['Email'], manager: ['Manager'],
      'settings.taxRate': ['Tax rate'], 'settings.lowStockThreshold': ['Low stock level'],
      'settings.allowNegativeStock': ['Sell without stock'], ...ACTIVE,
    },
  },
  Category: {
    label: (doc) => doc.name,
    fields: { name: ['Name'], code: ['Code'], parent: ['Under'], description: ['Description'], ...ACTIVE },
  },
  Supplier: {
    label: (doc) => doc.name,
    fields: {
      name: ['Name'], code: ['Code'], 'contact.personName': ['Contact person'], 'contact.phone': ['Phone'],
      'contact.email': ['Email'], paymentTerms: ['Payment terms'], creditLimit: ['Credit limit', money],
      notes: ['Notes'], ...ACTIVE,
    },
  },
  MotorcycleModel: {
    label: (doc) => `${doc.make} ${doc.model}`,
    fields: {
      make: ['Make'], model: ['Model'], yearFrom: ['Year from'], yearTo: ['Year to'],
      description: ['Description'], ...ACTIVE,
    },
  },
};

/** The current name of a referenced record. Ids mean nothing on the page. */
const nameOf = async (ref, id) => {
  if (!id) return '';
  const doc = await mongoose.model(ref).findById(id).select('name make model').lean();
  if (!doc) return 'Unknown';
  return doc.name ?? `${doc.make} ${doc.model}`;
};

const at = (doc, path) => path.split('.').reduce((value, key) => value?.[key], doc);
const isBlank = (value) => value === undefined || value === null || value === '' || (Array.isArray(value) && !value.length);

const readable = async (value, format, ref) => {
  if (isBlank(value)) return '';
  if (ref) {
    const names = [];
    for (const id of [value].flat()) names.push(await nameOf(ref, id));
    return names.join(', ');
  }
  if (format) return format(value);
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return Array.isArray(value) ? value.join(', ') : String(value);
};

/** The model a path points at, for a single reference or a list of them. */
const refOf = (schema, path) => {
  const type = schema.path(path);
  return type?.options?.ref ?? type?.options?.type?.[0]?.ref;
};

/** Field by field differences, as text. A new record lists what it began with. */
const changesBetween = async (schema, fields, before, after) => {
  const changes = [];
  for (const [path, [field, format]] of Object.entries(fields)) {
    const ref = refOf(schema, path);
    // Compared as ids first: two people can share a name.
    if (before && ref && String(at(before, path) ?? '') === String(at(after, path) ?? '')) continue;
    const from = before ? await readable(at(before, path), format, ref) : '';
    const to = await readable(at(after, path), format, ref);
    if (from !== to) changes.push({ field, from, to });
  }
  return changes;
};

/** Money that stayed in the shop: what was handed over less the change given. */
const kept = (doc) => roundCurrency((doc?.payment?.amountPaid ?? 0) - (doc?.payment?.change ?? 0));

const paymentBetween = (before, after) => {
  const { amountPaid = 0, method } = after.payment ?? {};
  const refunded = roundCurrency((after.refundedAmount ?? 0) - (before?.refundedAmount ?? 0));
  if (refunded) return { amount: -refunded, method };

  const methodMoved = before && kept(before) !== 0 && before.payment?.method !== method;
  if (amountPaid === (before?.payment?.amountPaid ?? 0) && !methodMoved) return undefined;
  return {
    amount: roundCurrency(kept(after) - kept(before)),
    method,
    ...(methodMoved && { methodBefore: before.payment?.method }),
    paidBefore: kept(before),
    paidAfter: kept(after),
  };
};

const actionFor = (before, after, changes, payment) => {
  const changed = (...fields) => changes.some((change) => fields.includes(change.field));
  if (!before) return 'created';
  if ((after.refunds?.length ?? 0) > (before.refunds?.length ?? 0)) return 'refund';
  if ((after.refundRequests?.length ?? 0) > (before.refundRequests?.length ?? 0)) return 'refund_requested';
  if (changed('Refund request')) return 'refund_rejected';
  if ((after.voids?.length ?? 0) > (before.voids?.length ?? 0)) return 'void';
  if (payment) return 'payment';
  if (changed('Active')) return after.isActive ? 'restored' : 'archived';
  if (changed('Status')) return 'status_changed';
  if (changed('Selling price', 'Cost price')) return 'price_changed';
  return 'updated';
};

const write = (user, entry) =>
  ActivityLog.create({ ...entry, actor: { id: user._id, name: user.name, role: user.role } });

const branchOf = (entity, doc, user) => {
  if (entity === 'Branch') return doc._id;
  return doc.branch ?? doc.fromBranch ?? user.branch;
};

const record = async (entity, schema, before, after, { passwordChanged = false } = {}) => {
  const user = currentRequest.getStore()?.user;
  const { label, fields, when } = TRACKED[entity];
  if (!user || (when && !when(after))) return;

  const base = { entity, entityId: after._id, branch: branchOf(entity, after, user) };
  if (entity === 'StockMovement') {
    await write(user, {
      ...base,
      action: after.quantity < 0 ? 'stock_removed' : 'stock_added',
      label: await label(after),
      changes: [{ field: 'Quantity', from: String(after.quantityBefore), to: String(after.quantityAfter) }],
      note: [after.reason, after.notes].filter(Boolean).map(words).join('. '),
    });
    return;
  }

  if (passwordChanged) {
    await write(user, { ...base, action: 'password_changed', label: await label(after) });
  }
  const changes = await changesBetween(schema, fields, before, after);
  const payment = after.payment ? paymentBetween(before, after) : undefined;
  const action = actionFor(before, after, changes, payment);
  if (!changes.length && !payment && action !== 'void') return;
  const request = after.refundRequests?.at(-1);
  const note = {
    refund: after.refunds?.at(-1)?.reason, void: after.voids?.at(-1)?.reason,
    refund_requested: request?.reason, refund_rejected: request?.reviewNote,
    status_changed: after.decisionNote,
  }[action];
  await write(user, { ...base, action, label: await label(after), changes, payment, note });
};

/**
 * Mongoose plugin that records every create and change of a model made while
 * handling a signed-in request. Apply it after the schema's other hooks.
 *
 * It sits on the model rather than in each controller so an endpoint added
 * later is covered without anyone remembering to. Inside a transactional
 * handler the entry commits or rolls back together with the change.
 *
 * @param {import('mongoose').Schema} schema
 * @param {{ entity: keyof typeof TRACKED }} options
 */
export const recordsActivity = (schema, { entity }) => {
  // `voids` is watched but not listed: a void of an unpaid order changes the
  // items and total, and its reason lives there.
  const watched = [...Object.keys(TRACKED[entity].fields), 'voids', 'refunds'].filter((path) => schema.path(path));

  schema.pre('save', async function () {
    this.$locals.activity = undefined;
    if (!currentRequest.getStore()?.user) return;
    const passwordChanged = !this.isNew && entity === 'User' && this.isModified('password');
    if (!this.isNew && !passwordChanged && !watched.some((path) => this.isModified(path))) return;
    this.$locals.activity = {
      before: this.isNew ? null : await this.constructor.findById(this._id).lean(),
      passwordChanged,
    };
  });

  schema.post('save', async function () {
    const pending = this.$locals.activity;
    if (!pending) return;
    this.$locals.activity = undefined;
    const after = this.toObject({ depopulate: true, virtuals: false, getters: false });
    await record(entity, schema, pending.before, after, pending);
  });

  schema.pre('findOneAndUpdate', async function () {
    if (!currentRequest.getStore()?.user) return;
    this._activityBefore = await this.model.findOne(this.getFilter()).lean();
  });

  schema.post('findOneAndUpdate', async function () {
    if (!this._activityBefore) return;
    const after = await this.model.findById(this._activityBefore._id).lean();
    await record(entity, schema, this._activityBefore, after);
  });
};

/**
 * Records a sign-in, a failed one, a sign-out or a password reset. These happen
 * outside a signed-in request, or change nothing the plugin watches. Customers
 * are left out: registration is open, and they are not staff.
 *
 * @param {'login'|'login_failed'|'logout'|'password_changed'} action
 * @param {import('mongoose').Document} user
 * @param {import('express').Request} req
 * @param {string} [reason] why it failed, when that is not just a wrong password
 */
export const recordSession = async (action, user, req, reason) => {
  if (user.role === USER_ROLES.CUSTOMER) return;
  await write(user, {
    action,
    entity: 'User',
    entityId: user._id,
    label: user.name,
    branch: user.branch,
    note: [reason, req.ip && `From ${req.ip}`].filter(Boolean).join('. ') || undefined,
  });
};
