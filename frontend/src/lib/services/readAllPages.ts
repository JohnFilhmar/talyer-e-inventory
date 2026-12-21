import type { PaginatedResponse } from '@/types/api';

/**
 * The server caps a page at PAGINATION.MAX_LIMIT, which is 100.
 *
 * Two callers need every row rather than a page: the New Sale product picker,
 * which filters by motorcycle fitment client-side because no endpoint can, and
 * the transfer modal, which lists the products stocked anywhere. Both used to
 * take whatever a single unparameterised request returned, 50 rows and 20 rows
 * respectively, and silently show nothing else.
 */
const MAX_PAGE_SIZE = 100;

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
