import { join, sep } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ protocol: { registerSchemesAsPrivileged: vi.fn(), handle: vi.fn() } }));

const { resolveInside, CONTENT_SECURITY_POLICY } = await import('./protocol');

describe('app protocol path resolution', () => {
  const root = join(sep, 'opt', 'app', 'renderer');
  it('serves index.html for the root', () => {
    expect(resolveInside(root, '/')).toBe(join(root, 'index.html'));
  });
  it('serves nested assets', () => {
    expect(resolveInside(root, '/assets/app.js')).toBe(join(root, 'assets', 'app.js'));
  });
  it('refuses traversal out of the renderer folder', () => {
    expect(resolveInside(root, '/../../etc/passwd')).toBe(join(root, 'etc', 'passwd'));
    expect(resolveInside(root, '/%2e%2e/%2e%2e/secret')).toBe(join(root, 'secret'));
    expect(resolveInside(root, '/a/%00b')).toBeNull();
    expect(resolveInside(root, '/%E0%A4%A')).toBeNull();
  });
  it('ships a strict CSP', () => {
    expect(CONTENT_SECURITY_POLICY).toContain("default-src 'self'");
    expect(CONTENT_SECURITY_POLICY).toContain("object-src 'none'");
    expect(CONTENT_SECURITY_POLICY).not.toContain("'unsafe-eval'");
  });
});
