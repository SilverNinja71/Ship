// Bello Book's logo: Pwedo, Ship's little white pigeon, reading an open book.
// BelloLogo is the full-color badge (panel header, welcome page); IconBello is
// the same idea as a line icon for the top bar, in the current text color.

const INK = "#A29C93";
const PUPIL = "#8E887F";
const BLUSH = "#FBBAC4";

export function BelloLogo({ size = 44, aura = true }: { size?: number; aura?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true">
      {aura && <circle cx="32" cy="34" r="25" fill="#FCEFD9" opacity="0.85" />}
      {/* Sparkles: a little star and a heart for a good read */}
      <path d="M11 13l1.1 2.2 2.2 1.1-2.2 1.1L11 19.6l-1.1-2.2-2.2-1.1 2.2-1.1L11 13Z" fill="#FCE38A" />
      <path d="M52.5 13.2c.9-1.6 3.4-1 3.2.9-.2 1.5-2.3 2.8-3.2 3.4-.9-.6-3-1.9-3.2-3.4-.2-1.9 2.3-2.5 3.2-.9Z" fill={BLUSH} />
      {/* Plump white pigeon body */}
      <path d="M14 34c0-10.5 7.2-18 16.5-18C39.3 16 46 22.8 46 32.2 46 41 39.2 47 29.8 47 20.6 47 14 41.8 14 34Z" fill="#FFFFFF" stroke={INK} strokeWidth="2.2" strokeLinejoin="round" />
      {/* Beak */}
      <path d="M44 28.5l6.6 2.6-6.6 3Z" fill="#FFF3A8" stroke={INK} strokeWidth="2" strokeLinejoin="round" />
      {/* Happy reading eye (a smile-shaped lid) and rosy cheek */}
      <path d="M34.6 27.6c1.3-1.6 3.6-1.6 4.8 0" stroke={PUPIL} strokeWidth="2.1" strokeLinecap="round" />
      <ellipse cx="35" cy="32.4" rx="2.7" ry="1.7" fill={BLUSH} />
      {/* The open book, held up in front */}
      <path d="M21 39.5c4-2.4 8-2.4 11 0v11c-3-2.3-7-2.3-11 0Z" fill="#FDE7EF" stroke={INK} strokeWidth="2" strokeLinejoin="round" />
      <path d="M32 39.5c3-2.4 7-2.4 11 0v11c-4-2.3-8-2.3-11 0Z" fill="#ECE4FB" stroke={INK} strokeWidth="2" strokeLinejoin="round" />
      <path d="M24.5 43.2c1.8-.8 3.6-.8 5 0M24.5 46.4c1.8-.8 3.6-.8 5 0M34.5 43.2c1.4-.8 3.2-.8 5 0" stroke="#D9C9D0" strokeWidth="1.3" strokeLinecap="round" />
      {/* A wing holding the book's corner */}
      <path d="M17.5 38.5c.6 3.6 2.6 5.8 5.6 6.2" stroke={INK} strokeWidth="2.1" strokeLinecap="round" />
      {/* Tiny feet peeking out */}
      <path d="M27 51.5v2.6M36 51.5v2.6" stroke={INK} strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

/** The top bar's line icon: Pwedo's outline over a little open book. */
export function IconBello({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4.5 12.5C4.5 8.2 7.4 5 11.2 5c3.6 0 6.3 2.8 6.3 6.6" />
      <path d="M17.2 9.6l2.8 1.1-2.8 1.2" />
      <path d="M12.6 9.4c.5-.6 1.4-.6 1.9 0" />
      <path d="M4 15.2c2.6-1.4 5.3-1.4 8 0 2.7-1.4 5.4-1.4 8 0v4.6c-2.6-1.4-5.3-1.4-8 0-2.7-1.4-5.4-1.4-8 0Z" />
      <path d="M12 15.2v4.6" />
    </svg>
  );
}
