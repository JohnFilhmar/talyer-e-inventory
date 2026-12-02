/**
 * Parse RFC 4180 CSV text into one object per record, keyed by the header row.
 *
 * Handles a UTF-8 byte-order mark, quoted fields containing commas, quotes
 * (escaped by doubling) and line breaks, and both CRLF and LF line endings.
 * Blank lines are skipped.
 *
 * @param {string} text - The whole file's contents.
 * @returns {{ header: string[], records: Record<string, string>[] }} The header
 *   and every data record. A record with fewer fields than the header gets ''
 *   for the missing ones.
 * @throws {Error} When the text is empty, a quote is left open, or a record has
 *   more fields than the header.
 */
export const parseCsv = (text) => {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;

  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (quoted) {
      if (ch === '"' && source[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        quoted = false;
      } else {
        field += ch;
      }
    } else if (ch === '"' && field === '') {
      quoted = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && source[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (quoted) throw new Error('CSV ends inside a quoted field');
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  const nonBlank = rows.filter((r) => !(r.length === 1 && r[0] === ''));
  if (nonBlank.length === 0) throw new Error('CSV is empty');

  const [header, ...data] = nonBlank;
  const records = data.map((values, index) => {
    if (values.length > header.length) {
      throw new Error(`CSV record ${index + 2} has ${values.length} fields, header has ${header.length}`);
    }
    return Object.fromEntries(header.map((name, col) => [name, values[col] ?? '']));
  });
  return { header, records };
};
