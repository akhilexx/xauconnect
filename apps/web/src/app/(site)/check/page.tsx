import type { Metadata } from "next";
import { Suspense } from "react";
import { Skeleton } from "@xauconnect/ui";
import { TokenCheckPanel } from "@/components/token-check/token-check-panel";
import { sitePageMetadata } from "@/lib/seo/site-metadata";

export const metadata: Metadata = {
  ...sitePageMetadata({
    title: "Check before you swap on Solana",
    description: "See the pool, token permissions and a sell-back quote before spending USDC on an unfamiliar Solana token.",
    path: "/check",
  }),
};

export default function TokenCheckPage() {
  return (
    <div className="mx-auto w-full max-w-5xl">
      <Suspense fallback={<Skeleton className="h-96 w-full" />}>
        <TokenCheckPanel />
      </Suspense>
    </div>
  );
}
