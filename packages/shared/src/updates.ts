/** Release versions: "v1.2.3" or "1.2.3", with an optional pre-release suffix that sorts before the release. */
export function compareVersions(a: string, b: string): number {
  const parse = (v: string) => {
    const [main, pre] = v.trim().replace(/^v/i, '').split('-', 2) as [string, string | undefined];
    return { nums: main.split('.').map((x) => Number.parseInt(x, 10) || 0), pre: pre ?? '' };
  };
  const x = parse(a);
  const y = parse(b);
  for (let i = 0; i < Math.max(x.nums.length, y.nums.length); i++) {
    const d = (x.nums[i] ?? 0) - (y.nums[i] ?? 0);
    if (d !== 0) return Math.sign(d);
  }
  if (x.pre === y.pre) return 0;
  if (!x.pre) return 1;
  if (!y.pre) return -1;
  return x.pre < y.pre ? -1 : 1;
}

export type UpdateCheck = { status: 'current'; latest: string } | { status: 'available'; latest: string } | { status: 'none' } | { status: 'error'; message: string };

/** Reads GitHub's "latest release" reply against the running version. */
export function updateFromRelease(current: string, release: unknown): UpdateCheck {
  const tag = typeof release === 'object' && release !== null ? (release as { tag_name?: unknown }).tag_name : undefined;
  if (typeof tag !== 'string' || !/^v?\d+(\.\d+)*/.test(tag)) return { status: 'none' };
  const latest = tag.replace(/^v/i, '');
  return compareVersions(latest, current) > 0 ? { status: 'available', latest } : { status: 'current', latest };
}
