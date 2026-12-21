import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ResourceGuideView } from '@/components/resource-guides';
import { publicUrl, type PublicRoute } from '@/lib/public-routes';
import { publishedGuides } from '@/lib/content-registry';
import { resourceGuideBySlug, resourceGuideRoute } from '@/lib/resource-guides';

/** Static public guide articles (18.06). No author/date is claimed. */
export const dynamic = 'force-static';

export function generateStaticParams() {
  return publishedGuides().map((guide) => ({ slug: guide.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const guide = resourceGuideBySlug(slug);
  if (!guide) return {};
  const route = resourceGuideRoute(guide) as PublicRoute;
  return {
    title: `${guide.metaTitle} | CareerScope`,
    description: guide.metaDescription,
    alternates: { canonical: publicUrl(route) },
    openGraph: {
      title: `${guide.metaTitle} | CareerScope`,
      description: guide.metaDescription,
      url: publicUrl(route),
      type: 'article',
    },
    robots: { index: true, follow: true },
  };
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const guide = resourceGuideBySlug(slug);
  if (!guide) notFound();
  return <ResourceGuideView guide={guide} />;
}
