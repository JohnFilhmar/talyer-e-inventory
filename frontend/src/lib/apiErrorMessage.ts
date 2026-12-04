// The body of a rejected request, read structurally so it works for a real
// AxiosError and for any object of the same shape.
function responseData(error: unknown): unknown {
  if (typeof error !== 'object' || error === null || !('response' in error)) return undefined;
  const { response } = error;
  if (typeof response !== 'object' || response === null || !('data' in response)) return undefined;
  return response.data;
}

function fieldMessage(entry: unknown): string {
  if (typeof entry !== 'object' || entry === null || !('message' in entry)) return '';
  return typeof entry.message === 'string' ? entry.message.trim() : '';
}

/**
 * Turn a failed API call into the sentence the server meant the user to read.
 *
 * axios names a rejection after its status ("Request failed with status code
 * 400"), which tells staff nothing. The API's own `message` says why, and for a
 * validation failure the per-field `errors[].message` entries say what to fix,
 * so those win; the generic "Validation failed" is replaced by them.
 *
 * @param error - Whatever the request threw.
 * @param fallback - Text when the error carries no message at all.
 * @returns The server's message or field messages, else the error's own message,
 *   else `fallback`.
 */
export function apiErrorMessage(error: unknown, fallback = 'Something went wrong. Please try again.'): string {
  const data = responseData(error);
  if (typeof data === 'object' && data !== null) {
    const message = 'message' in data && typeof data.message === 'string' ? data.message.trim() : '';
    const details = 'errors' in data && Array.isArray(data.errors)
      ? data.errors.map(fieldMessage).filter(Boolean)
      : [];
    if (details.length > 0 && (!message || message === 'Validation failed')) return details.join(' ');
    if (message) return message;
  }
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}
