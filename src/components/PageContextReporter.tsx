"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

import { useAuth } from "@cori.agent/deep-agents-console/auth/AuthContext";
import { formatPageContext, setPageContext } from "@cori.agent/deep-agents-console/lib/chat/page-context";

/**
 * The public markdown for this environment's content (scripts/deploy-aws.sh sets it per
 * environment: sandbox reads dev/content, development reads prod/content). Path-style, because
 * the bucket's dotted name does not match S3's wildcard TLS certificate.
 */
const CONTENT_BASE =
  process.env.NEXT_PUBLIC_CONTENT_BASE_URL?.replace(/\/$/, "") ||
  "https://s3.us-east-1.amazonaws.com/cori.data.verse/prod/content";

/** Route folders whose `[slug]` pages come from `content/<folder>/<slug>/index.md`. */
const SLUG_ROUTES: [RegExp, string][] = [
  [/^\/blog\/([^/]+)$/, "posts"],
  [/^\/(?:charts-and-data\/)?datasets\/([^/]+)$/, "datasets"],
  [/^\/charts-and-data\/charts\/([^/]+)$/, "charts"],
  [/^\/packages\/([^/]+)$/, "packages"],
  [/^\/projects\/([^/]+)$/, "projects"],
  [/^\/resources\/([^/]+)$/, "resources"],
];

/** The content file behind a page, relative to CONTENT_BASE; null for pages without one (listings). */
export function contentPathFor(pathname: string): string | null {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (path === "/") return "index.md";
  if (path === "/about") return "about.md";
  if (path === "/resources") return "resources/index.md";
  for (const [pattern, folder] of SLUG_ROUTES) {
    const match = path.match(pattern);
    if (match) return `${folder}/${match[1]}/index.md`;
  }
  return null;
}

/**
 * Tells the console which page is showing, with the page's markdown, on the first load and
 * on each navigation while signed in. The console sends it to the agent with the next
 * message, once per page per conversation (page-context.ts in the console package).
 */
export default function PageContextReporter() {
  const pathname = usePathname();
  const { status } = useAuth();

  useEffect(() => {
    if (status !== "signed-in") {
      setPageContext(null);
      return;
    }
    const controller = new AbortController();
    const url = window.location.origin + pathname;
    const contentPath = contentPathFor(pathname);
    const sourceUrl = contentPath ? `${CONTENT_BASE}/${contentPath}` : undefined;

    void (async () => {
      let text: string | undefined;
      if (sourceUrl) {
        try {
          const response = await fetch(sourceUrl, { signal: controller.signal });
          if (response.ok) text = await response.text();
        } catch {
          // Aborted by a newer navigation, or unreachable: the note still names the page.
        }
      }
      if (controller.signal.aborted) return;
      setPageContext({
        key: url,
        note: formatPageContext({
          appName: "Rural Dataverse",
          url,
          // Read after the fetch, by which time the new page has set its title.
          title: document.title || undefined,
          sourceUrl: text ? sourceUrl : undefined,
          text,
        }),
      });
    })();

    return () => controller.abort();
  }, [pathname, status]);

  return null;
}
