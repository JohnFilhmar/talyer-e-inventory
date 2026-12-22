import type { PaginatedResponse } from '@/types/api';

/**
 * The server caps a page at PAGINATION.MAX_LIMIT, which is 100.
 *
 * The transfer modal needs every row rather than a page, since it lists the
 * products stocked anywhere. It used to take whatever a single unparameterised
 * request returned, 20 rows, and silently show nothing else.
 */
const MAX_PAGE_SIZE = 100;

/**
 * For a whole list in one response. Above the client's 15s default, which suits
 * a small reply: this one is a few hundred kilobytes over mobile data.
 */
export const WHOLE_LIST_TIMEOUT_MS = 45000;

/** Refuses to loop forever if the API keeps reporting more pages. */
const MAX_PAGES = 50;

/**
 * Read every page of a paginated endpoint.
 *
 * @param fetchPage - Fetches one page at the given size.
 * @returns Every row, in page order.
 *
 * The alternative, raising the server's own cap, is explicitly ruled out by
 * GAP-043: it moves the truncation rather than removing it, and it makes one
 * request unboundedly large.
 */
export async function readAllPages<T>(
  fetchPage: (page: number, limit: number) => Promise<PaginatedResponse<T>>
): Promise<T[]> {
  const rows: T[] = [];

  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const response = await fetchPage(page, MAX_PAGE_SIZE);
    rows.push(...response.data);

    const pages = response.pagination?.pages;
    // No pagination envelope means the endpoint answered with a plain list, so
    // there is nothing more to ask for.
    if (pages === undefined || page >= pages) break;
  }

  return rows;
}
