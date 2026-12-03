/**
 * The app mark: a rounded-triangle pick shape holding a five-bar waveform, in
 * the accent blue on graphite. Original artwork. The .ico is rendered from the
 * same geometry by tools/make-icon.mjs.
 */
export function AppIcon({ className, size }: { className?: string; size?: number }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" rx="14" fill="#2a2a2c" />
      <path d="M32 55c-4 0-17-17-19-28C11 16 20 9 32 9s21 7 19 18c-2 11-15 28-19 28z" fill="#0a84ff" />
      <g fill="#f2f2f7">
        <rect x="19" y="22" width="3.6" height="10" rx="1.8" />
        <rect x="24.600" y="17" width="3.6" height="20" rx="1.8" />
        <rect x="30.200" y="14" width="3.6" height="28" rx="1.8" />
        <rect x="35.800" y="18" width="3.6" height="19" rx="1.8" />
        <rect x="41.400" y="22" width="3.6" height="10" rx="1.8" />
      </g>
    </svg>
  );
}
