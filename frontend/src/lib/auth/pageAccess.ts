import type { UserRole } from '@/types/auth';

/**
 * Who may open which signed-in page: the one list behind both the menu and the
 * page lock in the protected layout. `[id]` stands for any single segment.
 *
 * A page that is not listed is admins only, so a new page starts locked. This
 * decides what people see; the API decides what they can read or change, and
 * checks the role again on every request.
 */
const PAGE_ROLES: Record<string, UserRole[]> = {
  '/dashboard': ['admin', 'salesperson', 'mechanic'],
  '/sync': ['admin', 'salesperson', 'mechanic'],
  '/parts': ['admin', 'salesperson'],
  '/sales': ['admin', 'salesperson'],
  '/sales/new': ['admin', 'salesperson'],
  '/sales/[id]': ['admin', 'salesperson'],
  '/sales/[id]/invoice': ['admin', 'salesperson'],
  '/services': ['admin', 'salesperson'],
  '/services/new': ['admin', 'salesperson'],
  '/services/my-jobs': ['mechanic'],
  // A mechanic opens their own jobs from My Jobs; the API refuses any other.
  '/services/[id]': ['admin', 'salesperson', 'mechanic'],
  '/services/[id]/invoice': ['admin', 'salesperson', 'mechanic'],
};

const matches = (pattern: string, path: string): boolean => {
  const want = pattern.split('/');
  const have = path.split('/');
  return want.length === have.length && want.every((part, i) => (part === '[id]' ? have[i] !== '' : part === have[i]));
};

/**
 * Whether a role may open a page.
 *
 * @param pathname - The path without its query, e.g. `/sales/new`.
 * @param role - The signed-in user's role; undefined opens nothing.
 */
export function canOpenPage(pathname: string, role: UserRole | undefined): boolean {
  if (!role) return false;
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  // An exact page wins over a pattern: /services/new is not a job with id "new".
  const roles = PAGE_ROLES[path] ?? Object.entries(PAGE_ROLES).find(([pattern]) => matches(pattern, path))?.[1];
  return (roles ?? ['admin']).includes(role);
}

/**
 * Where to go after signing in. Only a path inside this site: the value comes
 * from the address bar, and a link to our login page that ends on someone
 * else's copy of it is how passwords are phished.
 *
 * @param requested - The `redirect` query value.
 */
export function safeRedirect(requested: string | null): string {
  if (!requested) return '/dashboard';
  try {
    const base = 'https://site.invalid';
    const url = new URL(requested, base);
    // Resolved the way a browser would, so `//host`, `/\host` and `javascript:` all fail here.
    return requested.startsWith('/') && url.origin === base ? url.pathname + url.search + url.hash : '/dashboard';
  } catch {
    return '/dashboard';
  }
}
