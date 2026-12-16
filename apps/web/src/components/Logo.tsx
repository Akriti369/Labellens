export function LabelLensLogo({ size = 28 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <path d="M4 10V5.5C4 4.67 4.67 4 5.5 4H10" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
      <path d="M22 4H26.5C27.33 4 28 4.67 28 5.5V10" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
      <path d="M4 22V26.5C4 27.33 4.67 28 5.5 28H10" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
      <path d="M22 28H26.5C27.33 28 28 27.33 28 26.5V22" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
      <rect
        x="9"
        y="9"
        width="14"
        height="14"
        rx="2"
        stroke="currentColor"
        strokeWidth="1.7"
        fill="var(--accent-powder)"
      />
      <path d="M13 9V14L16 12.5L19 14V9" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  );
}
