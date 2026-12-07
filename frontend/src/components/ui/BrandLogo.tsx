export function BrandLogo({ size = 28 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect width="36" height="36" rx="10" className="fill-white/15 dark:fill-olive-800" />
      <path d="M13 10.5L25 18L13 25.5V10.5Z" fill="#F8F8F5" />
    </svg>
  );
}
