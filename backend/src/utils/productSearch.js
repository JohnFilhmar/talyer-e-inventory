/**
 * Normalises the `motorcycleModel` filter, which arrives either as a repeated
 * query param (`?motorcycleModel=a&motorcycleModel=b`, parsed by Express into
 * an array) or as one comma-joined string, the form the frontend sends, since
 * axios's default array serialisation appends `[]` to the key.
 *
 * Free-text product search lives in utils/productRelevance.js.
 *
 * @param {string|string[]|undefined} raw
 * @returns {string[]} ids, empty when nothing usable was supplied
 */
export const parseMotorcycleModelFilter = (raw) => {
  if (raw === undefined || raw === null) return [];

  const values = Array.isArray(raw) ? raw : String(raw).split(',');

  return values
    .map((value) => String(value).trim())
    .filter((value) => /^[0-9a-fA-F]{24}$/.test(value));
};
