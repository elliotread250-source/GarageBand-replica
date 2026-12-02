import { describe, expect, it } from 'vitest';
import { compareVersions, updateFromRelease } from './updates';

describe('update checks', () => {
  it('compares versions', () => {
    expect(compareVersions('1.0.0', '0.9.9')).toBe(1);
    expect(compareVersions('v1.0.0', '1.0.0')).toBe(0);
    expect(compareVersions('1.0.0-beta', '1.0.0')).toBe(-1);
    expect(compareVersions('1.10.0', '1.9.0')).toBe(1);
  });
  it('reads the latest release', () => {
    expect(updateFromRelease('1.0.0', { tag_name: 'v1.1.0' })).toEqual({ status: 'available', latest: '1.1.0' });
    expect(updateFromRelease('1.0.0', { tag_name: 'v1.0.0' })).toEqual({ status: 'current', latest: '1.0.0' });
    expect(updateFromRelease('1.0.0', { message: 'Not Found' })).toEqual({ status: 'none' });
  });
});
