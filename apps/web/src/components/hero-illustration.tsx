// Clean Light Navy hero strip (Muse 5 selected concept): a photographic-feel
// snow-mountain range filling the right of the white hero card, fading into
// the card on the left (mask in dashboard-shell.module.css). Layered ridges,
// snow caps and soft cloud bands in SVG — no raster asset dependency, no
// fabricated photo, purely decorative (aria-hidden).
export default function HeroIllustration() {
  return (
    <svg
      viewBox="0 0 520 220"
      preserveAspectRatio="xMaxYMax slice"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id="hero-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#7db4f2" />
          <stop offset="0.55" stopColor="#bcd9fb" />
          <stop offset="1" stopColor="#e8f3fe" />
        </linearGradient>
        <linearGradient id="hero-far" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#a9c8ee" />
          <stop offset="1" stopColor="#7ea8dc" />
        </linearGradient>
        <linearGradient id="hero-mid" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#6f9fd8" />
          <stop offset="1" stopColor="#4473b8" />
        </linearGradient>
        <linearGradient id="hero-near" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#3d6cae" />
          <stop offset="1" stopColor="#23497e" />
        </linearGradient>
      </defs>
      <rect width="520" height="220" fill="url(#hero-sky)" />
      <g fill="#ffffff" opacity="0.85">
        <ellipse cx="120" cy="42" rx="72" ry="13" />
        <ellipse cx="310" cy="30" rx="88" ry="15" />
        <ellipse cx="455" cy="58" rx="64" ry="11" />
      </g>
      <path
        d="M0 220 L70 118 L118 152 L178 74 L232 128 L292 62 L352 126 L408 84 L470 142 L520 104 L520 220 Z"
        fill="url(#hero-far)"
      />
      <g fill="#ffffff" opacity="0.95">
        <path d="M292 62 L312 86 L300 92 L290 82 L278 90 Z" />
        <path d="M178 74 L194 94 L183 99 L174 90 L164 97 Z" />
        <path d="M408 84 L422 102 L412 107 L404 98 L395 104 Z" />
      </g>
      <path
        d="M0 220 L92 140 L150 176 L226 96 L300 168 L368 108 L440 176 L520 128 L520 220 Z"
        fill="url(#hero-mid)"
      />
      <g fill="#ffffff" opacity="0.9">
        <path d="M226 96 L244 118 L232 124 L222 113 L210 121 Z" />
        <path d="M368 108 L384 128 L373 133 L364 123 L354 130 Z" />
      </g>
      <path
        d="M0 220 L120 164 L205 202 L310 140 L405 200 L520 158 L520 220 Z"
        fill="url(#hero-near)"
      />
      <path d="M310 140 L328 160 L316 165 L307 155 L296 162 Z" fill="#eaf3ff" opacity="0.9" />
      <g fill="#ffffff" opacity="0.35">
        <ellipse cx="180" cy="188" rx="130" ry="12" />
        <ellipse cx="420" cy="202" rx="120" ry="10" />
      </g>
    </svg>
  );
}
