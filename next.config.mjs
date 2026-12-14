import { fileURLToPath } from "url";
import { dirname } from "path";

const __dirname = dirname(fileURLToPath(import.meta.url));

/** @type {import('next').NextConfig} */
const nextConfig = {
  distDir: "out",
  output: "export",
  trailingSlash: true,
  reactStrictMode: true,
  typescript: { ignoreBuildErrors: true },
  basePath: process.env.NEXT_PUBLIC_BASE_PATH || "",
  // The deep-agents session console (shared package, TypeScript source).
  transpilePackages: ["@cori.agent/deep-agents-console"],
  turbopack: {
    root: __dirname,
    // The console reads this app's generated amplify_outputs.json
    // (scripts/outputs.sh development|sandbox) by this name.
    resolveAlias: { "@cori.agent/amplify-outputs": "./amplify_outputs.json" },
  },
  images: { unoptimized: true },
};

export default nextConfig;
