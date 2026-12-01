import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, ScanSearch } from "lucide-react";
import { DiscoveryBoard } from "@/components/discover/discovery-board";
import { LiveLaunchFeed } from "@/components/discover/live-launch-feed";
import { PageHeader } from "@/components/page-header";
import { sitePageMetadata } from "@/lib/seo/site-metadata";

export const metadata: Metadata = sitePageMetadata({
  title: "Discover",
  description:
    "Trending tokens, fresh launches, top gainers and volume leaders across Ethereum, Solana, and EVM chains.",
  path: "/discover",
});

export default function DiscoverPage() {
  return (
    <div className="flex w-full flex-col gap-4 sm:gap-6">
      <PageHeader description="Real-time market intelligence across every supported chain — trending tokens, fresh launches, gainers and volume leaders, streamed live.">
        Discover the <span className="gold-text">next runner</span>
      </PageHeader>
      <div className="glass flex flex-wrap items-center justify-between gap-3 rounded-glass px-4 py-3">
        <p className="flex items-center gap-2 text-sm text-ink-soft">
          <ScanSearch className="h-4 w-4 shrink-0 text-gold-dark" aria-hidden />
          Checking an unfamiliar Solana token?
        </p>
        <Link href="/check" className="inline-flex min-h-10 items-center gap-1 rounded-lg text-sm font-bold text-gold-dark hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-deep">
          Check before you swap <ArrowRight className="h-4 w-4" aria-hidden />
        </Link>
      </div>
      <LiveLaunchFeed />
      <DiscoveryBoard />
    </div>
  );
}
