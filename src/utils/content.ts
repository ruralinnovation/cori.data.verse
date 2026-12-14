import fs from "fs";
import path from "path";
import matter from "gray-matter";
import type {
  ContentMeta,
  ContentType,
  DatasetMeta,
  PackageMeta,
  ProjectMeta,
  BlogPostMeta,
  ChartMeta,
} from "@/types";

const POSTS_DIR = path.join(process.cwd(), "posts");
const CONTENT_DIR = path.join(process.cwd(), "content");

/**
 * Clean markdown content for JSX compatibility.
 * Quarto GFM output contains raw HTML with `class=` attributes;
 * markdown-to-jsx passes these to React which expects `className=`.
 * Also converts `for=` to `htmlFor=` on label elements.
 * Pattern from Real-Currents.github.io reference project.
 */
function cleanMarkdownForJSX(content: string): string {
  return content
    .replace(/(<[^>]+)\bclass=/g, "$1className=")
    .replace(/(<label[^>]*)\bfor=/g, "$1htmlFor=");
}

/**
 * Resolve Quarto-relativized internal links back to absolute NextJS route paths.
 * Quarto converts source-level absolute links like `/blog/12_fcc-data/` to
 * relative links like `../../blog/12_fcc-data/` based on the output file's
 * depth in content/. When rendered at a different URL depth (e.g.
 * /charts-and-data/datasets/fcc-broadband/), the relative link resolves
 * incorrectly. This function resolves relative links against the content-root
 * base to produce absolute paths.
 *
 * contentBasePath: path of the content file relative to content/ root,
 *   e.g. "datasets/fcc-broadband" or "posts/12_fcc-data"
 */
function resolveRelativeLinks(content: string, contentBasePath: string): string {
  const base = "/" + contentBasePath;
  return content.replace(
    /(?<!!)\[([^\]]*)\]\(((?:\.\.\/|\.\/)[^)#\s]*)(#[^)]*)?\)/g,
    (_match, text, href, anchor = "") => {
      const resolved = path.posix.resolve(base, href);
      const withSlash = resolved.endsWith("/") ? resolved : resolved + "/";
      return `[${text}](${withSlash}${anchor})`;
    }
  );
}

/**
 * Rewrite relative asset paths (images, etc.) in rendered markdown to absolute
 * public paths. Quarto GFM preserves relative paths like `images/foo.png`;
 * the browser resolves these against the page URL, not the public/content/
 * directory where copy-post-assets.js places the files.
 */
function rewriteRelativeAssetPaths(content: string, basePath: string): string {
  content = content.replace(
    /!\[([^\]]*)\]\((?!(?:https?:|\/\/|\/|data:))(\.\/)?([^)\s]+)\)/g,
    (_match, alt, _dot, src) => `![${alt}](${basePath}${src})`
  );
  content = content.replace(
    /(<img[^>]*?\ssrc=")(?!(?:https?:|\/\/|\/|data:))(\.\/)?([^"]+)"/g,
    (_match, prefix, _dot, src) => `${prefix}${basePath}${src}"`
  );
  return content;
}

/**
 * Strip Quarto-rendered title block from markdown content.
 * Quarto renders the title as `# Title` and date as `YYYY-MM-DD` at the start
 * of the body, but we render these from frontmatter in the page layout.
 */
function stripQuartoTitleBlock(content: string): string {
  const lines = content.split("\n");
  let i = 0;
  // Skip leading H1 title
  if (lines[i]?.startsWith("# ")) i++;
  // Skip blank lines
  while (lines[i]?.trim() === "") i++;
  // Skip date line (YYYY-MM-DD format)
  if (/^\d{4}-\d{2}-\d{2}$/.test(lines[i]?.trim() || "")) i++;
  // Skip trailing blank lines after date
  while (lines[i]?.trim() === "") i++;
  return lines.slice(i).join("\n");
}

/** Top-level content type directories (datasets/, charts/, packages/, projects/, resources/) */
const CONTENT_TYPE_DIRS: ContentType[] = [
  "datasets",
  "charts",
  "packages",
  "projects",
  "resources",
];

const ROOT_DIR = process.cwd();

/**
 * Read YAML frontmatter from a .qmd or .md file.
 *
 * For .qmd source files, parses frontmatter directly via gray-matter — the
 * file still has its YAML block intact.
 *
 * For rendered .md files (under content/), Quarto's GFM render has stripped
 * the frontmatter from the .md itself. Read the structured-frontmatter
 * sidecar (`<file>.metadata.json`) instead — written by
 * `cori.data.verse::write_metadata_sidecars()` during render.
 *
 * If the .md exists but its sidecar is missing, fall back to gray-matter
 * (which will return the empty-frontmatter shape) and warn — this indicates
 * a render+sync hasn't run since write_metadata_sidecars() was added.
 */
function readFrontmatter(filePath: string, slug: string): ContentMeta {
  let data: Record<string, unknown> = {};

  if (filePath.endsWith(".md")) {
    const sidecarPath = filePath + ".metadata.json";
    if (fs.existsSync(sidecarPath)) {
      try {
        data = JSON.parse(fs.readFileSync(sidecarPath, "utf-8"));
      } catch (err) {
        console.warn(`Failed to parse sidecar ${sidecarPath}:`, err);
      }
    } else {
      // Sidecar missing — fall back to gray-matter on the .md (typically
      // returns near-empty data because Quarto stripped the frontmatter).
      const fileContent = fs.readFileSync(filePath, "utf-8");
      data = matter(fileContent).data as Record<string, unknown>;
      console.warn(
        `Metadata sidecar missing for ${filePath}. ` +
          `Frontmatter will be incomplete until the next render+sync.`
      );
    }
  } else {
    // .qmd source file — frontmatter is intact, parse directly.
    const fileContent = fs.readFileSync(filePath, "utf-8");
    data = matter(fileContent).data as Record<string, unknown>;
  }

  return {
    ...data,
    slug,
    title: (data.title as string) || slug,
    categories: (data.categories as string[]) || [],
    tags: (data.tags as string[]) || [],
  } as ContentMeta;
}

/**
 * Compare two content titles for alphabetical (A-Z) ordering.
 * Case-insensitive, with numeric-aware collation so "Table 2" precedes "Table 10".
 */
function compareByTitle(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
}

/**
 * Get metadata for all items of a given content type (datasets, packages, etc.).
 * Reads frontmatter from posts/[contentType]/[name]/index.qmd files.
 */
export function getContentMetadata<T extends ContentMeta = ContentMeta>(
  contentType: ContentType
): T[] {
  const sourceDir = path.join(ROOT_DIR, contentType);
  const contentTypeDir = path.join(CONTENT_DIR, contentType);
  const items: T[] = [];
  const seen = new Set<string>();

  // Source-backed items: read frontmatter from .qmd
  if (fs.existsSync(sourceDir)) {
    for (const entry of fs.readdirSync(sourceDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const qmdPath = path.join(sourceDir, entry.name, "index.qmd");
      if (!fs.existsSync(qmdPath)) continue;
      const meta = readFrontmatter(qmdPath, entry.name) as T;
      if ((meta as Record<string, unknown>).draft === true) continue;
      items.push(meta);
      seen.add(entry.name);
    }
  }

  // Content-only items (e.g. pulled from S3): read frontmatter from .md
  if (fs.existsSync(contentTypeDir)) {
    for (const entry of fs.readdirSync(contentTypeDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      if (seen.has(entry.name)) continue;
      const mdPath = path.join(contentTypeDir, entry.name, "index.md");
      if (!fs.existsSync(mdPath)) continue;
      const meta = readFrontmatter(mdPath, entry.name) as T;
      if ((meta as Record<string, unknown>).draft === true) continue;
      items.push(meta);
      seen.add(entry.name);
    }
  }

  // Sort by title ascending
  items.sort((a, b) => compareByTitle(a.title, b.title));

  return items;
}

/**
 * Get metadata for blog posts.
 * Blog posts live in posts/ as numbered directories (01_*, 02_*, etc.)
 * excluding the content type subdirectories.
 */
export function getBlogMetadata(): BlogPostMeta[] {
  const postsContentDir = path.join(CONTENT_DIR, "posts");
  const posts: BlogPostMeta[] = [];
  const seen = new Set<string>();

  // Source-backed posts: read frontmatter from .qmd
  if (fs.existsSync(POSTS_DIR)) {
    for (const entry of fs.readdirSync(POSTS_DIR, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      if (CONTENT_TYPE_DIRS.includes(entry.name as ContentType)) continue;
      if (entry.name.startsWith("_") || entry.name.startsWith(".")) continue;
      const qmdPath = path.join(POSTS_DIR, entry.name, "index.qmd");
      if (!fs.existsSync(qmdPath)) continue;
      const meta = readFrontmatter(qmdPath, entry.name) as BlogPostMeta;
      if (meta.draft === true) continue;
      posts.push(meta);
      seen.add(entry.name);
    }
  }

  // Content-only posts (e.g. pulled from S3): read frontmatter from .md
  if (fs.existsSync(postsContentDir)) {
    for (const entry of fs.readdirSync(postsContentDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      if (seen.has(entry.name)) continue;
      const mdPath = path.join(postsContentDir, entry.name, "index.md");
      if (!fs.existsSync(mdPath)) continue;
      const meta = readFrontmatter(mdPath, entry.name) as BlogPostMeta;
      if (meta.draft === true) continue;
      posts.push(meta);
      seen.add(entry.name);
    }
  }

  // Sort by title ascending
  posts.sort((a, b) => compareByTitle(a.title, b.title));

  return posts;
}

/**
 * Read the preprocessed GFM markdown body for a content item.
 * Looks in content/[contentType]/[slug]/index.md (or content/{slug}/index.md for blog).
 */
export function getMarkdownBody(
  contentType: ContentType | "blog",
  slug: string
): string {
  // For blog posts, the content is at content/{slug}/index.md
  // For typed content, it's at content/[contentType]/[slug]/index.md
  const mdPath =
    contentType === "blog"
      ? path.join(CONTENT_DIR, "posts", slug, "index.md")
      : path.join(CONTENT_DIR, contentType, slug, "index.md");

  // Base path for resolving relative assets in public/content/
  // Blog: posts/<slug>/ → public/content/<slug>/  →  /content/<slug>/
  // Other: <type>/<slug>/  → public/content/<type>/<slug>/  →  /content/<type>/<slug>/
  const assetBase =
    contentType === "blog"
      ? `/content/${slug}/`
      : `/content/${contentType}/${slug}/`;

  // Content-root-relative path of the file (for resolving Quarto-relativized links)
  const contentBasePath =
    contentType === "blog" ? `posts/${slug}` : `${contentType}/${slug}`;

  const transform = (raw: string) => {
    const { content } = matter(raw);
    return resolveRelativeLinks(
      rewriteRelativeAssetPaths(
        cleanMarkdownForJSX(stripQuartoTitleBlock(content)),
        assetBase
      ),
      contentBasePath
    );
  };

  if (!fs.existsSync(mdPath)) {
    // Fallback: try .md file directly
    const altPath = mdPath.replace("/index.md", ".md");
    if (fs.existsSync(altPath)) {
      return transform(fs.readFileSync(altPath, "utf-8"));
    }
    // Relative to the project, so a build never publishes local folder names.
    return `> Content not found: ${path.relative(process.cwd(), mdPath)}`;
  }

  return transform(fs.readFileSync(mdPath, "utf-8"));
}

/**
 * Get all slugs for a content type. Used by generateStaticParams().
 */
export function getAllSlugs(contentType: ContentType): string[] {
  const sourceDir = path.join(ROOT_DIR, contentType);
  const contentTypeDir = path.join(CONTENT_DIR, contentType);
  const slugs = new Set<string>();

  // Source-backed: has index.qmd in the source tree
  if (fs.existsSync(sourceDir)) {
    for (const entry of fs.readdirSync(sourceDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const qmdPath = path.join(sourceDir, entry.name, "index.qmd");
      if (!fs.existsSync(qmdPath)) continue;
      const meta = readFrontmatter(qmdPath, entry.name);
      if ((meta as unknown as Record<string, unknown>).draft === true) continue;
      slugs.add(entry.name);
    }
  }

  // Content-only: has index.md in content/ but no source .qmd (e.g. pulled from S3)
  if (fs.existsSync(contentTypeDir)) {
    for (const entry of fs.readdirSync(contentTypeDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const mdPath = path.join(contentTypeDir, entry.name, "index.md");
      if (!fs.existsSync(mdPath)) continue;
      if (fs.existsSync(path.join(sourceDir, entry.name, "index.qmd"))) continue;
      const meta = readFrontmatter(mdPath, entry.name);
      if ((meta as unknown as Record<string, unknown>).draft === true) continue;
      slugs.add(entry.name);
    }
  }

  return Array.from(slugs);
}

/**
 * Get all blog post slugs. Used by generateStaticParams().
 */
export function getBlogSlugs(): string[] {
  const postsContentDir = path.join(CONTENT_DIR, "posts");
  const slugs = new Set<string>();

  // Source-backed
  if (fs.existsSync(POSTS_DIR)) {
    for (const entry of fs.readdirSync(POSTS_DIR, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      if (CONTENT_TYPE_DIRS.includes(entry.name as ContentType)) continue;
      if (entry.name.startsWith("_") || entry.name.startsWith(".")) continue;
      const qmdPath = path.join(POSTS_DIR, entry.name, "index.qmd");
      if (!fs.existsSync(qmdPath)) continue;
      const meta = readFrontmatter(qmdPath, entry.name);
      if ((meta as unknown as Record<string, unknown>).draft === true) continue;
      slugs.add(entry.name);
    }
  }

  // Content-only (e.g. pulled from S3)
  if (fs.existsSync(postsContentDir)) {
    for (const entry of fs.readdirSync(postsContentDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const mdPath = path.join(postsContentDir, entry.name, "index.md");
      if (!fs.existsSync(mdPath)) continue;
      if (fs.existsSync(path.join(POSTS_DIR, entry.name, "index.qmd"))) continue;
      const meta = readFrontmatter(mdPath, entry.name);
      if ((meta as unknown as Record<string, unknown>).draft === true) continue;
      slugs.add(entry.name);
    }
  }

  return Array.from(slugs);
}

/** Convenience typed getters */
export function getDatasets(): DatasetMeta[] {
  return getContentMetadata<DatasetMeta>("datasets");
}

export function getCharts(): ChartMeta[] {
  return getContentMetadata<ChartMeta>("charts");
}

export function getPackages(): PackageMeta[] {
  return getContentMetadata<PackageMeta>("packages");
}

export function getProjects(): ProjectMeta[] {
  return getContentMetadata<ProjectMeta>("projects");
}
