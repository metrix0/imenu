// components/assistant/SalesMarkdown.tsx
"use client";

import type { ReactNode } from "react";

import PanelTabCard from "@/components/restaurant-owner/ia-vendas/PanelTabCard";
import { isPanelTabKey, type PanelTabKey } from "@/lib/ia-vendas/panelTabs";

export default function SalesMarkdown({
  content,
  panelTabs = [],
  mobileCompact = false,
}: {
  content: string;
  panelTabs?: PanelTabKey[];
  mobileCompact?: boolean;
}) {
  const allowedPanelTabs = new Set(panelTabs);
  for (const match of content.matchAll(/\[\[tab:([a-z0-9-]+)\]\]/gi)) {
    const tab = match[1]?.toLowerCase();
    if (isPanelTabKey(tab)) allowedPanelTabs.add(tab);
  }

  return (
    <div className={mobileCompact ? "space-y-3 text-sm panel-type-sm leading-5 text-gray-700 md:space-y-4 md:leading-7" : "space-y-4 text-sm panel-type-sm leading-7 text-gray-700"}>
      {parseBlocks(content, allowedPanelTabs)}
    </div>
  );
}

function parseBlocks(source: string, panelTabs: ReadonlySet<PanelTabKey>) {
  const lines = repairRepeatedBoldLabels(source)
    .replace(/\r\n?/g, "\n")
    .split("\n");
  const output: ReactNode[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index] ?? "";
    const trimmed = line.trim();

    if (!trimmed) {
      index += 1;
      continue;
    }

    const fence = /^```([^\s`]*)\s*$/.exec(trimmed);
    if (fence) {
      const language = fence[1] || null;
      const code: string[] = [];
      index += 1;

      while (index < lines.length && !/^```\s*$/.test(lines[index]!.trim())) {
        code.push(lines[index]!);
        index += 1;
      }

      if (index < lines.length) index += 1;

      output.push(
        <pre
          key={`code-${output.length}`}
          className="overflow-x-auto rounded-xl panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-gray-950 px-4 py-3 text-xs panel-type-xs leading-6 text-gray-100"
        >
          {language ? (
            <div className="mb-2 border-b border-white/10 pb-2 text-[10px] font-bold panel-weight-medium uppercase tracking-[0.14em] text-gray-400">
              {language}
            </div>
          ) : null}
          <code>{code.join("\n")}</code>
        </pre>,
      );
      continue;
    }

    const heading = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    if (heading) {
      const level = heading[1].length;
      const text = heading[2];
      const className =
        level === 1
          ? "text-xl panel-type-xl font-bold panel-weight-medium tracking-tight text-gray-950"
          : level === 2
            ? "text-base panel-type-base font-bold panel-weight-medium text-gray-950"
            : "text-sm panel-type-sm font-bold panel-weight-medium text-gray-900 panel-text-primary";

      output.push(
        level === 1 ? (
          <h2 key={`heading-${output.length}`} className={className}>
            {renderInline(text, "inline", panelTabs)}
          </h2>
        ) : level === 2 ? (
          <h3 key={`heading-${output.length}`} className={className}>
            {renderInline(text, "inline", panelTabs)}
          </h3>
        ) : (
          <h4 key={`heading-${output.length}`} className={className}>
            {renderInline(text, "inline", panelTabs)}
          </h4>
        ),
      );
      index += 1;
      continue;
    }

    if (/^\s*(?:---+|___+|\*\*\*+)\s*$/.test(line)) {
      output.push(
        <hr key={`rule-${output.length}`} className="border-gray-200 panel-border-standard" />,
      );
      index += 1;
      continue;
    }

    if (/^>\s?/.test(trimmed)) {
      const quote: string[] = [];
      while (index < lines.length && /^>\s?/.test(lines[index]!.trim())) {
        quote.push(lines[index]!.trim().replace(/^>\s?/, ""));
        index += 1;
      }

      output.push(
        <blockquote
          key={`quote-${output.length}`}
          className="rounded-r-xl border-l-4 border-brand/35 bg-brand-soft/35 px-4 py-3 text-gray-600 panel-text-secondary"
        >
          {renderInlineLines(quote, panelTabs)}
        </blockquote>,
      );
      continue;
    }

    if (isTableStart(lines, index)) {
      const tableLines = [lines[index]!, lines[index + 1]!];
      index += 2;

      while (
        index < lines.length &&
        lines[index]!.includes("|") &&
        lines[index]!.trim()
      ) {
        tableLines.push(lines[index]!);
        index += 1;
      }

      output.push(renderTable(tableLines, output.length, panelTabs));
      continue;
    }

    if (/^\s*[-*+]\s+/.test(line)) {
      const items: string[] = [];
      while (index < lines.length) {
        const match = /^\s*[-*+]\s+(.+)$/.exec(lines[index]!);
        if (!match) break;
        items.push(match[1]);
        index += 1;
      }

      output.push(
        <ul
          key={`ul-${output.length}`}
          className="list-disc space-y-1.5 pl-5 marker:text-brand"
        >
          {items.map((item, itemIndex) => (
            <li key={itemIndex}>{renderInline(item, "inline", panelTabs)}</li>
          ))}
        </ul>,
      );
      continue;
    }

    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items: string[] = [];
      while (index < lines.length) {
        const match = /^\s*\d+[.)]\s+(.+)$/.exec(lines[index]!);
        if (!match) break;
        items.push(match[1]);
        index += 1;
      }

      output.push(
        <ol
          key={`ol-${output.length}`}
          className="list-decimal space-y-1.5 pl-5 marker:font-bold marker:text-brand"
        >
          {items.map((item, itemIndex) => (
            <li key={itemIndex}>{renderInline(item, "inline", panelTabs)}</li>
          ))}
        </ol>,
      );
      continue;
    }

    const paragraph = [trimmed];
    index += 1;

    while (index < lines.length && lines[index]!.trim()) {
      if (startsBlock(lines, index)) break;
      paragraph.push(lines[index]!.trim());
      index += 1;
    }

    output.push(
      <p key={`paragraph-${output.length}`} className="text-gray-700">
        {renderInlineLines(paragraph, panelTabs)}
      </p>,
    );
  }

  return output;
}

function repairRepeatedBoldLabels(value: string) {
  return value
    .replace(/^\s*\*{4}([^*\n]+?):\*{2}\s+\*{2}\s*/gm, "**$1:** ")
    .replace(/^\s*_{4}([^_\n]+?):_{2}\s+_{2}\s*/gm, "__$1:__ ");
}

function startsBlock(lines: string[], index: number) {
  const line = lines[index] ?? "";
  const trimmed = line.trim();

  return (
    /^```/.test(trimmed) ||
    /^(#{1,3})\s+/.test(trimmed) ||
    /^>\s?/.test(trimmed) ||
    /^\s*[-*+]\s+/.test(line) ||
    /^\s*\d+[.)]\s+/.test(line) ||
    /^\s*(?:---+|___+|\*\*\*+)\s*$/.test(line) ||
    isTableStart(lines, index)
  );
}

function isTableStart(lines: string[], index: number) {
  const header = lines[index] ?? "";
  const separator = lines[index + 1] ?? "";

  return (
    header.includes("|") &&
    /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(separator)
  );
}

function renderTable(lines: string[], keyIndex: number, panelTabs: ReadonlySet<PanelTabKey>) {
  const header = splitTableRow(lines[0]);
  const rows = lines.slice(2).map(splitTableRow);

  return (
    <div
      key={`table-${keyIndex}`}
      className="overflow-x-auto rounded-xl panel-radius-card border panel-control-border border-gray-200 panel-border-standard"
    >
      <table className="min-w-full border-collapse text-left text-xs panel-type-xs">
        <thead className="bg-gray-50 panel-bg-canvas text-gray-700">
          <tr>
            {header.map((cell, index) => (
              <th
                key={index}
                className="border-b border-gray-200 panel-border-standard px-3 py-2.5 font-bold panel-weight-medium"
              >
                {renderInline(cell, "inline", panelTabs)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, rowIndex) => (
            <tr
              key={rowIndex}
              className="border-b border-gray-100 panel-border-standard last:border-0"
            >
              {header.map((_, cellIndex) => (
                <td
                  key={cellIndex}
                  className="px-3 py-2.5 align-top text-gray-600 panel-text-secondary"
                >
                  {renderInline(row[cellIndex] ?? "", "inline", panelTabs)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function splitTableRow(line: string) {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

function renderInlineLines(
  lines: string[],
  panelTabs: ReadonlySet<PanelTabKey>,
) {
  return lines.flatMap((line, index) => [
    ...(index > 0 ? [<br key={`break-${index}`} />] : []),
    ...renderInline(line, `line-${index}`, panelTabs),
  ]);
}

function renderInline(
  text: string,
  keyPrefix = "inline",
  panelTabs: ReadonlySet<PanelTabKey> = new Set(),
) {
  const tokenPattern =
    /(\[\[tab:[a-z0-9-]+\]\]|\*\*[^*]+\*\*|__[^_]+__|`[^`]+`|\[[^\]]+\]\([^\s)]+\)|\*[^*\n]+\*|_[^_\n]+_)/gi;
  const nodes: ReactNode[] = [];
  let cursor = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenPattern.exec(text)) !== null) {
    if (match.index > cursor) nodes.push(text.slice(cursor, match.index));

    const token = match[0];
    const key = `${keyPrefix}-${nodes.length}`;

    const panelTab = /^\[\[tab:([a-z0-9-]+)\]\]$/i.exec(token);
    if (panelTab) {
      const tab = panelTab[1].toLowerCase();
      if (isPanelTabKey(tab) && panelTabs.has(tab)) {
        nodes.push(<PanelTabCard key={key} tab={tab} inline />);
      }
    } else if (
      (token.startsWith("**") && token.endsWith("**")) ||
      (token.startsWith("__") && token.endsWith("__"))
    ) {
      nodes.push(
        <strong key={key} className="font-bold panel-weight-medium text-gray-950">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith("`") && token.endsWith("`")) {
      nodes.push(
        <code
          key={key}
          className="rounded-md panel-control-radius bg-gray-100 panel-bg-soft px-1.5 py-0.5 text-[0.9em] font-semibold panel-weight-medium text-gray-800 panel-text-primary"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith("[")) {
      const link = /^\[([^\]]+)\]\(([^\s)]+)\)$/.exec(token);
      const href = link ? safeHref(link[2]) : null;
      nodes.push(
        href ? (
          <a
            key={key}
            href={href}
            target="_blank"
            rel="noreferrer"
            className="font-semibold panel-weight-medium text-brand panel-accent underline decoration-brand/30 underline-offset-2 hover:decoration-brand"
          >
            {link![1]}
          </a>
        ) : (
          token
        ),
      );
    } else {
      nodes.push(
        <em key={key} className="italic">
          {token.slice(1, -1)}
        </em>,
      );
    }

    cursor = match.index + token.length;
  }

  if (cursor < text.length) nodes.push(text.slice(cursor));
  return nodes;
}

function safeHref(value: string) {
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) ? value : null;
  } catch {
    return null;
  }
}
