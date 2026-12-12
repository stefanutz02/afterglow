import Link from "next/link";

export function Logo() {
  return (
    <Link href="/" className="group flex items-center gap-3" aria-label="Afterglow">
      {/* soarele care tocmai a apus: jumătatea de jos aprinsă */}
      <svg width="30" height="30" viewBox="0 0 34 34" aria-hidden className="transition-transform duration-500 group-hover:-rotate-12">
        <defs>
          <linearGradient id="sun" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#2a1a12" />
            <stop offset="0.48" stopColor="#3a2214" />
            <stop offset="0.52" stopColor="#ffb547" />
            <stop offset="1" stopColor="#ff5a36" />
          </linearGradient>
          <filter id="sunglow" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="2.5" />
          </filter>
        </defs>
        <circle cx="17" cy="19" r="12" fill="#ff5a36" opacity=".55" filter="url(#sunglow)" />
        <circle cx="17" cy="17" r="13" fill="url(#sun)" />
      </svg>
      <span className="title text-[1.3rem] !font-bold">Afterglow</span>
    </Link>
  );
}
