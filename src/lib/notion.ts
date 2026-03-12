import { Client } from "@notionhq/client";
import { NotionToMarkdown } from "notion-to-md";
import { marked } from "marked";
import type {
  PageObjectResponse,
  DatabaseObjectResponse,
} from "@notionhq/client/build/src/api-endpoints";

export const notion = new Client({
  auth: import.meta.env.NOTION_TOKEN,
});

const n2m = new NotionToMarkdown({ notionClient: notion });

n2m.setCustomTransformer("child_page", async () => "");

n2m.setCustomTransformer("bookmark", async (block: any) => {
  const url = block.bookmark?.url ?? "";
  const caption = block.bookmark?.caption?.[0]?.plain_text ?? url;
  return `<a href="${url}" target="_blank" rel="noopener noreferrer" class="notion-bookmark">
    <span class="notion-bookmark-text">${caption}</span>
    <span class="notion-bookmark-url">${url}</span>
  </a>`;
});

export async function getPageHtml(pageId: string): Promise<string> {
  const mdBlocks = await n2m.pageToMarkdown(pageId);
  const mdString = n2m.toMarkdownString(mdBlocks);
  return await marked(mdString.parent ?? "");
}

export type TocItem = { id: string; text: string };

export type LogMonth = { id: string; title: string; html: string; days: number };

export async function getProjectLog(logPageId: string): Promise<LogMonth[]> {
  const res = await notion.blocks.children.list({ block_id: logPageId });
  const childPages = res.results.filter((b: any) => b.type === "child_page");

  const months = await Promise.all(
    childPages.map(async (block: any) => {
      const mdBlocks = await n2m.pageToMarkdown(block.id);
      const mdString = n2m.toMarkdownString(mdBlocks);
      const md = mdString.parent ?? "";
      const days = (md.match(/^## /gm) ?? []).length;
      const html = await marked(md);
      return {
        id: block.child_page.title.replace(/\./g, "-"),
        title: block.child_page.title,
        html,
        days,
      };
    })
  );

  return months;
}

export async function getPageHtmlWithToc(
  pageId: string
): Promise<{ html: string; toc: TocItem[] }> {
  const mdBlocks = await n2m.pageToMarkdown(pageId);
  const mdString = n2m.toMarkdownString(mdBlocks);
  const md = mdString.parent ?? "";

  const toc: TocItem[] = [...md.matchAll(/^## (.+)$/gm)].map((m) => ({
    id: m[1].trim().replace(/\s+/g, "-"),
    text: m[1].trim(),
  }));

  const renderer = new marked.Renderer();
  const _heading = renderer.heading.bind(renderer);
  renderer.heading = function ({ text, depth }) {
    if (depth === 2) {
      const id = text.trim().replace(/\s+/g, "-");
      return `<h2 id="${id}">${text}</h2>`;
    }
    return _heading({ text, depth, raw: text, tokens: [] });
  };

  const html = await marked(md, { renderer });
  return { html, toc };
}

// ─── Projects ────────────────────────────────────────────────────────────────

export type Project = {
  id: string;
  slug: string;
  name: string;
  description: string;
  tags: string[];
  thumbnail: string | null;
  url: string | null;
  github: string | null;
  log: string | null;
  order: number;
};

export async function getProjects(): Promise<Project[]> {
  const res = await notion.databases.query({
    database_id: import.meta.env.NOTION_PROJECTS_DB_ID,
    filter: { property: "Published", checkbox: { equals: true } },
    sorts: [{ property: "Order", direction: "ascending" }],
  });

  return res.results
    .filter((p): p is PageObjectResponse => p.object === "page")
    .map((p) => {
      const props = p.properties;
      return {
        id: p.id,
        slug: getRichText(props.Slug),
        name: getText(props.Name),
        description: getRichText(props.Description),
        tags: getMultiSelect(props.Tags),
        thumbnail: getFile(props.Thumbnail),
        url: getUrl(props.URL),
        github: getUrl(props.GitHub),
        log: getRichText(props.Log) || null,
        order: getNumber(props.Order),
      };
    });
}

export async function getProject(slug: string): Promise<Project | null> {
  const projects = await getProjects();
  return projects.find((p) => p.slug === slug) ?? null;
}

// ─── Gallery ─────────────────────────────────────────────────────────────────

export type GalleryItem = {
  id: string;
  name: string;
  image: string | null;
  category: string | null;
  url: string | null;
};

export async function getGallery(): Promise<GalleryItem[]> {
  const res = await notion.databases.query({
    database_id: import.meta.env.NOTION_GALLERY_DB_ID,
    filter: { property: "Published", checkbox: { equals: true } },
  });

  return res.results
    .filter((p): p is PageObjectResponse => p.object === "page")
    .map((p) => {
      const props = p.properties;
      return {
        id: p.id,
        name: getText(props.Name),
        image: getFile(props.Image),
        category: getSelect(props.Category),
        url: getUrl(props.URL),
      };
    });
}

// ─── Blog ─────────────────────────────────────────────────────────────────────

export type BlogPost = {
  id: string;
  name: string;
  slug: string;
  summary: string;
  tags: string[];
  date: string | null;
};

export async function getBlogPosts(): Promise<BlogPost[]> {
  const res = await notion.databases.query({
    database_id: import.meta.env.NOTION_BLOG_DB_ID,
    filter: { property: "Published", checkbox: { equals: true } },
    sorts: [{ property: "Date", direction: "descending" }],
  });

  return res.results
    .filter((p): p is PageObjectResponse => p.object === "page")
    .map((p) => {
      const props = p.properties;
      return {
        id: p.id,
        name: getText(props.Name),
        slug: getRichText(props.Slug),
        summary: getRichText(props.Summary),
        tags: getMultiSelect(props.Tags),
        date: getDate(props.Date),
      };
    });
}

export async function getBlogPost(slug: string): Promise<BlogPost | null> {
  const posts = await getBlogPosts();
  return posts.find((p) => p.slug === slug) ?? null;
}

export async function getPageBlocks(pageId: string) {
  const res = await notion.blocks.children.list({ block_id: pageId });
  return res.results;
}

// ─── Property helpers ─────────────────────────────────────────────────────────

function getText(prop: any): string {
  return prop?.title?.[0]?.plain_text ?? "";
}

function getRichText(prop: any): string {
  return prop?.rich_text?.map((t: any) => t.plain_text).join("") ?? "";
}

function getMultiSelect(prop: any): string[] {
  return prop?.multi_select?.map((s: any) => s.name) ?? [];
}

function getSelect(prop: any): string | null {
  return prop?.select?.name ?? null;
}

function getFile(prop: any): string | null {
  const file = prop?.files?.[0];
  if (!file) return null;
  return file.type === "external" ? file.external.url : file.file.url;
}

function getUrl(prop: any): string | null {
  return prop?.url ?? null;
}

function getNumber(prop: any): number {
  return prop?.number ?? 0;
}

function getDate(prop: any): string | null {
  return prop?.date?.start ?? null;
}
