"use client";

import { type ReactNode, useMemo } from "react";
import { useRouter } from "next/navigation";

import { ConsoleShell } from "@cori.agent/deep-agents-console/ConsoleShell";
import { createSiteNavigator } from "@cori.agent/deep-agents-console/lib/chat/page-navigation";

/**
 * The deep-agents console around the site, with on-site navigation for the agent's
 * go_to_page tool: Next's client-side router (as <Link> uses), so the console and its
 * conversation stay open, and PageContextReporter tells the agent about the new page.
 * Only the site's own sections are allowed, and only pages the site serves.
 */
const SECTIONS: (string | RegExp)[] = [
  "/",
  "/about",
  "/blog",
  /^\/blog\/[^/]+$/,
  "/charts-and-data",
  /^\/charts-and-data\/(charts|datasets)\/[^/]+$/,
  /^\/(datasets|packages|projects|resources)(\/[^/]+)?$/,
];

export default function SiteConsoleShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const extensions = useMemo(
    () => ({
      appName: "Rural Dataverse",
      // next.config.mjs sets trailingSlash: true.
      onNavigate: createSiteNavigator({ sections: SECTIONS, trailingSlash: true, push: (path) => router.push(path) }),
    }),
    [router],
  );
  return <ConsoleShell extensions={extensions}>{children}</ConsoleShell>;
}
