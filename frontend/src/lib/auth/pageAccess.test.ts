import { readdirSync } from 'node:fs';
import { join, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { UserRole } from '@/types/auth';
import { canOpenPage, safeRedirect } from './pageAccess';

const root = join(__dirname, '../../app/(protected)');
const pages = readdirSync(root, { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith(`${sep}page.tsx`))
  .map((file) => `/${file.split(sep).slice(0, -1).join('/')}`)
  .sort();
const open = (role: UserRole) => pages.filter((page) => canOpenPage(page.replace('[id]', '6a729c02a7a56ca951d00f50'), role));

describe('canOpenPage, over every page that exists', () => {
  it('gives a salesperson sales and services, and no inventory', () => {
    expect(open('salesperson')).toEqual([
      '/dashboard', '/parts', '/sales', '/sales/[id]', '/sales/[id]/invoice', '/sales/new', '/services', '/services/[id]',
      '/services/[id]/invoice', '/services/new', '/sync',
    ]);
  });

  it('gives a mechanic their jobs only', () => {
    expect(open('mechanic')).toEqual([
      '/dashboard', '/services/[id]', '/services/[id]/invoice', '/services/my-jobs', '/sync',
    ]);
  });

  it('gives a customer nothing, and an admin everything but a mechanic\'s own list', () => {
    expect(open('customer')).toEqual([]);
    expect(pages.filter((page) => !open('admin').includes(page))).toEqual(['/services/my-jobs']);
  });

  it('locks unknown pages and is not fooled by a trailing slash', () => {
    expect(canOpenPage('/reports', 'salesperson')).toBe(false);
    expect(canOpenPage('/reports', 'admin')).toBe(true);
    expect(canOpenPage('/users/', 'mechanic')).toBe(false);
    expect(canOpenPage('/services/new', 'mechanic')).toBe(false);
    expect(canOpenPage('/sales', undefined)).toBe(false);
  });
});

describe('safeRedirect', () => {
  it('keeps paths on this site and drops anything else', () => {
    expect(safeRedirect('/sales/new?x=1')).toBe('/sales/new?x=1');
    for (const bad of [null, '', 'https://evil.example', '//evil.example', '/\\evil.example', '/\t/evil.example', 'javascript:alert(1)', 'sales']) {
      expect(safeRedirect(bad)).toBe('/dashboard');
    }
  });
});
