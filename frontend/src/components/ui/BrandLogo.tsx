export function BrandLogo({ size = 32 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect width="64" height="64" rx="16" fill="#9BAE84" />
      <rect x="14" y="10" width="36" height="44" rx="7" stroke="#FFFFFF" strokeWidth="5.2" />
      <line x1="23" y1="23.5" x2="41" y2="23.5" stroke="#FFFFFF" strokeWidth="4.8" strokeLinecap="round" />
      <line x1="23" y1="32.5" x2="41" y2="32.5" stroke="#FFFFFF" strokeWidth="4.8" strokeLinecap="round" />
      <line x1="23" y1="41.5" x2="41" y2="41.5" stroke="#FFFFFF" strokeWidth="4.8" strokeLinecap="round" />
    </svg>
  );
}
