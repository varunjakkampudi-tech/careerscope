import Image from 'next/image';

// Clean Light Navy hero strip (Muse 5 selected concept): a photographic
// snow-mountain range filling the right of the white hero card, fading into
// the card on the left (mask in dashboard-shell.module.css). The photograph
// is CC0 (WordPress Photo Directory, photo 34267ffd1c by shirishpoudel07;
// cropped to the sky-and-peaks band, metadata stripped; generated at
// build time from its tracked base64 twin) — see
// docs/ASSET-CREDITS.md. Purely decorative (aria-hidden, empty alt).
export default function HeroIllustration() {
  return (
    <Image
      src="/brand/hero-mountains.jpg"
      alt=""
      aria-hidden="true"
      fill
      sizes="(max-width: 767px) 100vw, 68vw"
      draggable={false}
    />
  );
}
