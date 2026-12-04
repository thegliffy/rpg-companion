/** Crest used in the header and on the sign-in screen. An inline mark, not an emoji,
 * so it stays a sword on every platform. */
export function BrandMark() {
  return (
    <span className="brand__mark" aria-hidden="true">
      <svg viewBox="0 0 24 24" width="20" height="20">
        <path
          fill="currentColor"
          d="M12 1.6 20 4.8v6.8c0 5.1-3.3 8.7-8 10.4C7.3 20.3 4 16.7 4 11.6V4.8L12 1.6z"
        />
      </svg>
    </span>
  );
}

export function BrandLockup() {
  return (
    <span className="brand">
      <BrandMark />
      <span className="brand__wordmark">
        RPG Companion
        <span className="brand__tag">Table toolkit</span>
      </span>
    </span>
  );
}
