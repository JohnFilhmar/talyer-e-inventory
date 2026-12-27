/**
 * Mongoose plugin for Product and Stock. A part that is not in the catalogue
 * gets a product and a stock row when an admin approves it, so that sales,
 * refunds and voids treat it like anything else, but it must not turn up in
 * the catalogue, a search, a count or a stock list.
 *
 * It sits on the model, not in each list, so a list added later hides them too.
 * A query that names the record (`identifiedBy`) or `unlistedPart` itself still
 * finds them, and `withUnlistedParts` in the query options shows everything.
 *
 * @param {import('mongoose').Schema} schema
 * @param {{ identifiedBy: string[] }} options filter fields that mean the caller
 *   already knows which record it wants
 */
export const hidesUnlistedParts = (schema, { identifiedBy }) => {
  schema.add({ unlistedPart: { type: Boolean } });
  const named = [...identifiedBy, 'unlistedPart'];
  const asksFor = (filter) => named.some((field) => field in filter);

  schema.pre(['find', 'countDocuments', 'distinct'], function () {
    if (this.getOptions().withUnlistedParts || asksFor(this.getFilter())) return;
    this.where({ unlistedPart: { $ne: true } });
  });
  schema.pre('aggregate', function () {
    const [first] = this.pipeline();
    if (asksFor(first?.$match ?? {})) return;
    this.pipeline().unshift({ $match: { unlistedPart: { $ne: true } } });
  });
};
