'use client';

import Image from 'next/image';
import { localizedText, useInterfaceLocale } from '../lib/locale';

export default function BrandLogo({ compact = false }: { compact?: boolean }) {
  const locale = useInterfaceLocale();
  return (
    <span className={compact ? 'brand-logo brand-logo-compact' : 'brand-logo'}>
      <Image src="/brand/logo-icon-transparent.png" alt="" width={38} height={38} priority />
      {/* The brand name is a proper noun and stays in its Latin form in
          every interface language; it still comes from the catalogue so
          no user-visible copy lives outside it. */}
      <span className="brand-logo-name" lang="en">
        {localizedText(locale, 'brandName')}
      </span>
    </span>
  );
}
