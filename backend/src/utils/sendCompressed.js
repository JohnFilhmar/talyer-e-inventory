import { promisify } from 'node:util';
import { gzip } from 'node:zlib';

const compress = promisify(gzip);

/**
 * Send a large JSON list gzipped when the client accepts it. For whole-list
 * reads that would otherwise be hundreds of kilobytes over mobile data; the
 * proxy in front compresses HTML only.
 *
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {unknown[]} data - Plain rows. Must hold nothing the caller may not
 *   see: this does not pass through `res.json`, so hideCostFromNonAdmins never
 *   runs on it.
 */
export const sendCompressedList = async (req, res, data) => {
  const json = JSON.stringify({ success: true, data });
  res.type('application/json').vary('Accept-Encoding');
  if (!req.acceptsEncodings('gzip')) return res.send(json);
  return res.set('Content-Encoding', 'gzip').send(await compress(json));
};
