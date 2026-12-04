"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import {
  findOfficialVsuPortal,
  type OfficialVsuPortal,
} from "@/lib/ai/official-portals";

export type InlineNode =
  | { type: "text"; text: string }
  | { type: "bold"; children: InlineNode[] }
  | { type: "italic"; children: InlineNode[] }
  | { type: "code"; text: string }
  | { type: "link"; href: string; children: InlineNode[] }
  | { type: "portal"; portal: OfficialVsuPortal };

type InlineToken = { start: number; end: number; priority: number; node: InlineNode };

export type MarkdownBlock =
  | { type: "paragraph"; children: InlineNode[] }
  | { type: "list"; ordered: boolean; items: InlineNode[][] };

const bulletPattern = /^[-*]\s+(.+)$/;
const orderedPattern = /^\d+\.\s+(.+)$/;

export function parseChatMarkdown(markdown: string): MarkdownBlock[] {
  const blocks: MarkdownBlock[] = [];
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  let paragraph: string[] = [];
  let activeList: Extract<MarkdownBlock, { type: "list" }> | null = null;

  const flushParagraph = () => {
    if (paragraph.length === 0) return;
    blocks.push({ type: "paragraph", children: parseInline(paragraph.join("\n")) });
    paragraph = [];
  };

  const flushList = () => {
    if (!activeList) return;
    blocks.push(activeList);
    activeList = null;
  };

  for (const line of lines) {
    const trimmed = line.trim();

    if (!trimmed) {
      flushParagraph();
      flushList();
      continue;
    }

    const bulletMatch = trimmed.match(bulletPattern);
    const orderedMatch = trimmed.match(orderedPattern);

    if (bulletMatch || orderedMatch) {
      flushParagraph();
      const ordered = Boolean(orderedMatch);
      const content = bulletMatch?.[1] ?? orderedMatch?.[1] ?? "";

      if (!activeList || activeList.ordered !== ordered) {
        flushList();
        activeList = { type: "list", ordered, items: [] };
      }

      activeList.items.push(parseInline(content));
      continue;
    }

    flushList();
    paragraph.push(trimmed);
  }

  flushParagraph();
  flushList();

  return blocks;
}

function parseInline(text: string, allowLinks = true): InlineNode[] {
  const nodes: InlineNode[] = [];
  let index = 0;

  while (index < text.length) {
    const next = findNextToken(text, index, allowLinks);
    if (!next) {
      nodes.push({ type: "text", text: text.slice(index) });
      break;
    }

    if (next.start > index) {
      nodes.push({ type: "text", text: text.slice(index, next.start) });
    }

    nodes.push(next.node);
    index = next.end;
  }

  return mergeTextNodes(nodes);
}

function findNextToken(text: string, from: number, allowLinks: boolean): InlineToken | null {
  const candidates = [
    findCodeToken(text, from),
    findBoldToken(text, from, allowLinks),
    findItalicToken(text, from, allowLinks),
    ...(allowLinks ? [findMarkdownLinkToken(text, from), findBarePortalToken(text, from)] : []),
  ].filter((token): token is InlineToken => token !== null);

  candidates.sort((a, b) => a.start - b.start || a.priority - b.priority);
  return candidates[0] ?? null;
}

function countAsteriskRun(text: string, index: number): number {
  let end = index;
  while (end < text.length && text[end] === "*") {
    end += 1;
  }
  return end - index;
}

function skipInlineCode(text: string, tickIndex: number): number {
  const closing = text.indexOf("`", tickIndex + 1);
  return closing !== -1 && closing > tickIndex + 1 ? closing + 1 : tickIndex + 1;
}

function findCodeToken(text: string, from: number): InlineToken | null {
  let cursor = from;
  while (cursor < text.length) {
    const start = text.indexOf("`", cursor);
    if (start === -1) return null;
    const end = text.indexOf("`", start + 1);
    if (end === -1) return null;
    if (end === start + 1) {
      cursor = end + 1;
      continue;
    }
    return {
      start,
      end: end + 1,
      priority: 0,
      node: { type: "code", text: text.slice(start + 1, end) },
    };
  }
  return null;
}

function findBoldToken(text: string, from: number, allowLinks: boolean): InlineToken | null {
  let cursor = from;
  while (cursor < text.length) {
    const start = text.indexOf("**", cursor);
    if (start === -1) return null;

    const openRun = countAsteriskRun(text, start);
    if (openRun > 3) {
      cursor = start + openRun;
      continue;
    }

    const contentStart = start + 2;
    if (contentStart >= text.length || /\s/.test(text[contentStart])) {
      cursor = contentStart;
      continue;
    }

    let pos = contentStart;
    let singleOpen = false;
    let closeIndex = -1;

    while (pos < text.length) {
      if (text[pos] === "`") {
        pos = skipInlineCode(text, pos);
        continue;
      }
      if (text[pos] !== "*") {
        pos += 1;
        continue;
      }

      const runLen = countAsteriskRun(text, pos);
      if (runLen === 1) {
        if (!singleOpen) {
          if (pos + 1 < text.length && !/\s/.test(text[pos + 1])) {
            singleOpen = true;
          }
        } else if (pos > contentStart && !/\s/.test(text[pos - 1])) {
          singleOpen = false;
        }
        pos += 1;
        continue;
      }

      if (runLen >= 3 && singleOpen) {
        if (pos > contentStart && !/\s/.test(text[pos - 1])) {
          closeIndex = pos + 1;
          break;
        }
      }

      if (pos > contentStart && !/\s/.test(text[pos - 1])) {
        closeIndex = pos;
        break;
      }

      pos += runLen;
    }

    if (closeIndex !== -1 && closeIndex > contentStart) {
      return {
        start,
        end: closeIndex + 2,
        priority: 3,
        node: {
          type: "bold",
          children: parseInline(text.slice(contentStart, closeIndex), allowLinks),
        },
      };
    }

    cursor = start + openRun;
  }

  return null;
}

function findItalicToken(text: string, from: number, allowLinks: boolean): InlineToken | null {
  let cursor = from;
  while (cursor < text.length) {
    const start = text.indexOf("*", cursor);
    if (start === -1) return null;

    const openRun = countAsteriskRun(text, start);
    if (openRun !== 1) {
      cursor = start + openRun;
      continue;
    }

    const contentStart = start + 1;
    if (contentStart >= text.length || /\s/.test(text[contentStart])) {
      cursor = contentStart;
      continue;
    }

    let pos = contentStart;
    let boldOpen = false;
    let closeIndex = -1;

    while (pos < text.length) {
      if (text[pos] === "`") {
        pos = skipInlineCode(text, pos);
        continue;
      }
      if (text[pos] !== "*") {
        pos += 1;
        continue;
      }

      const runLen = countAsteriskRun(text, pos);
      if (runLen === 1) {
        if (pos > contentStart && !/\s/.test(text[pos - 1])) {
          closeIndex = pos;
          break;
        }
        pos += 1;
        continue;
      }

      if (runLen === 2) {
        boldOpen = !boldOpen;
        pos += 2;
        continue;
      }

      // runLen >= 3
      if (boldOpen) {
        if (pos > contentStart && !/\s/.test(text[pos - 1])) {
          closeIndex = pos + 2;
          break;
        }
      } else if (pos > contentStart && !/\s/.test(text[pos - 1])) {
        closeIndex = pos;
        break;
      }

      pos += runLen;
    }

    if (closeIndex !== -1 && closeIndex > contentStart) {
      return {
        start,
        end: closeIndex + 1,
        priority: 4,
        node: {
          type: "italic",
          children: parseInline(text.slice(contentStart, closeIndex), allowLinks),
        },
      };
    }

    cursor = contentStart;
  }

  return null;
}

function findMarkdownLinkToken(text: string, from: number): InlineToken | null {
  const pattern = /\[([^\]]+)\]\(([^)]+)\)/g;
  pattern.lastIndex = from;
  const match = pattern.exec(text);
  if (!match) return null;

  const [syntax, label, href] = match;
  const portal = findOfficialVsuPortal(href);
  let node: InlineNode = { type: "text", text: syntax };
  if (portal) {
    node = { type: "portal", portal };
  } else if (isInternalHref(href)) {
    node = { type: "link", href, children: parseInline(label, false) };
  }
  // Consume rejected Markdown as a unit, even if its label contains a portal URL.
  return { start: match.index, end: match.index + syntax.length, priority: 1, node };
}

function isInternalHref(href: string): boolean {
  if (href !== href.trim() || !href.startsWith("/")) return false;
  try {
    return !/^\/\s*[/\\]/.test(decodeURIComponent(href));
  } catch {
    return false;
  }
}

function findBarePortalToken(text: string, from: number): InlineToken | null {
  const pattern = /(?<=^|[\s([{<"'“‘])https?:\/\/[^\s<>"'”’]+/gi;
  pattern.lastIndex = from;
  for (const match of text.matchAll(pattern)) {
    const url = match[0].replace(/[.,!)\]}]+$/, "");
    const portal = findOfficialVsuPortal(url);
    if (portal) {
      return {
        start: match.index,
        end: match.index + url.length,
        priority: 2,
        node: { type: "portal", portal },
      };
    }
  }
  return null;
}

function mergeTextNodes(nodes: InlineNode[]): InlineNode[] {
  return nodes.reduce<InlineNode[]>((merged, node) => {
    const previous = merged[merged.length - 1];
    if (previous?.type === "text" && node.type === "text") {
      previous.text += node.text;
      return merged;
    }
    merged.push(node);
    return merged;
  }, []);
}

function renderInline(nodes: InlineNode[], keyPrefix: string): ReactNode[] {
  return nodes.map((node, index) => {
    const key = `${keyPrefix}-${index}`;
    if (node.type === "text") return node.text;
    if (node.type === "bold") return <strong key={key}>{renderInline(node.children, key)}</strong>;
    if (node.type === "italic") return <em key={key}>{renderInline(node.children, key)}</em>;
    if (node.type === "code") {
      return (
        <code
          key={key}
          className="rounded border border-border/50 bg-background/70 px-1.5 py-0.5 font-mono text-[0.85em] text-foreground"
        >
          {node.text}
        </code>
      );
    }
    if (node.type === "portal") {
      return (
        <a
          key={key}
          href={node.portal.href}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 max-w-full items-center rounded-md px-2 align-middle font-medium text-primary underline underline-offset-2 hover:bg-primary/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          {node.portal.label}
        </a>
      );
    }
    return (
      <Link key={key} href={node.href} className="font-medium text-primary underline-offset-2 hover:underline">
        {renderInline(node.children, key)}
      </Link>
    );
  });
}

export function ChatMarkdown({ content }: { content: string }) {
  const blocks = parseChatMarkdown(content);

  return (
    <div className="space-y-2 text-sm [overflow-wrap:anywhere]">
      {blocks.map((block, index) => {
        if (block.type === "paragraph") {
          return (
            <p key={index} className="whitespace-pre-wrap">
              {renderInline(block.children, `p-${index}`)}
            </p>
          );
        }

        const ListTag = block.ordered ? "ol" : "ul";
        return (
          <ListTag
            key={index}
            className={`space-y-1 pl-4 ${block.ordered ? "list-decimal" : "list-disc"}`}
          >
            {block.items.map((item, itemIndex) => (
              <li key={itemIndex}>{renderInline(item, `li-${index}-${itemIndex}`)}</li>
            ))}
          </ListTag>
        );
      })}
    </div>
  );
}
