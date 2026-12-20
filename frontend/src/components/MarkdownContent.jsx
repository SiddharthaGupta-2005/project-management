import React from "react";

const SAFE_URL_RE = /^https?:\/\/[^\s<>"'`]+$/i;

function isSafeHttpUrl(url = "") {
  return SAFE_URL_RE.test(String(url).trim());
}

/**
 * Parses inline markdown tokens into safe React elements:
 * inline code (`...`), links ([text](url)), bold (**...**), italic (*...*),
 * and @username mention pills.
 */
function renderInline(text, keyPrefix = "in") {
  if (!text) return null;
  const nodes = [];
  // Order matters: code -> link -> bold -> italic -> @mention
  const tokenRe =
    /(`[^`]+`)|(\[([^\]]+)\]\(([^)\s]+)\))|(\*\*([^*]+)\*\*)|(__([^_]+)__)|(\*([^*\n]+)\*)|(_([^_\n]+)_)|((?:^|[\s(])@([a-zA-Z0-9_.-]{2,32}))/g;

  let lastIndex = 0;
  let match;
  let idx = 0;

  while ((match = tokenRe.exec(text)) !== null) {
    const full = match[0];
    let matchStart = match.index;

    // For @mention, preserve leading whitespace/paren outside the pill
    if (match[13]) {
      const atPos = full.indexOf("@");
      if (atPos > 0) {
        matchStart += atPos;
      }
    }

    if (matchStart > lastIndex) {
      nodes.push(text.slice(lastIndex, matchStart));
    }

    if (match[1]) {
      // Inline code
      nodes.push(
        <code key={`${keyPrefix}-code-${idx++}`} className="md-inline-code">
          {match[1].slice(1, -1)}
        </code>
      );
    } else if (match[2]) {
      // Link [label](url)
      const label = match[3];
      const href = match[4];
      if (isSafeHttpUrl(href)) {
        nodes.push(
          <a
            key={`${keyPrefix}-link-${idx++}`}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="md-link"
          >
            {label}
          </a>
        );
      } else {
        nodes.push(
          <span key={`${keyPrefix}-unsafe-${idx++}`} className="md-unsafe-link">
            {label}
          </span>
        );
      }
    } else if (match[5] || match[7]) {
      // Bold
      const content = match[6] ?? match[8];
      nodes.push(
        <strong key={`${keyPrefix}-b-${idx++}`}>
          {renderInline(content, `${keyPrefix}-b${idx}`)}
        </strong>
      );
    } else if (match[9] || match[11]) {
      // Italic
      const content = match[10] ?? match[12];
      nodes.push(
        <em key={`${keyPrefix}-i-${idx++}`}>
          {renderInline(content, `${keyPrefix}-i${idx}`)}
        </em>
      );
    } else if (match[13]) {
      // @username mention
      const username = match[14];
      nodes.push(
        <span key={`${keyPrefix}-m-${idx++}`} className="mention-pill">
          @{username}
        </span>
      );
    }

    lastIndex = match.index + full.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

export function MarkdownContent({ content, emptyText = null, className = "" }) {
  if (!content || !String(content).trim()) {
    return emptyText ? (
      <span className={`md-empty ${className}`.trim()}>{emptyText}</span>
    ) : null;
  }

  const lines = String(content).replace(/\r\n/g, "\n").split("\n");
  const blocks = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block
    if (line.trim().startsWith("```")) {
      const lang = line.trim().slice(3).trim();
      const codeLines = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i += 1;
      }
      i += 1; // skip closing fence
      blocks.push(
        <pre key={`pre-${blocks.length}`} className="md-code-block" data-lang={lang || undefined}>
          <code>{codeLines.join("\n")}</code>
        </pre>
      );
      continue;
    }

    // Blank line
    if (!line.trim()) {
      i += 1;
      continue;
    }

    // Heading (# .. ####)
    const headingMatch = line.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const Tag = `h${level}`;
      blocks.push(
        <Tag key={`h-${blocks.length}`} className={`md-heading md-h${level}`}>
          {renderInline(headingMatch[2], `h-${blocks.length}`)}
        </Tag>
      );
      i += 1;
      continue;
    }

    // Blockquote
    if (line.trimStart().startsWith("> ")) {
      const quoteLines = [];
      while (i < lines.length && lines[i].trimStart().startsWith("> ")) {
        quoteLines.push(lines[i].trimStart().slice(2));
        i += 1;
      }
      blocks.push(
        <blockquote key={`bq-${blocks.length}`} className="md-blockquote">
          {quoteLines.map((ql, qi) => (
            <p key={qi}>{renderInline(ql, `bq-${blocks.length}-${qi}`)}</p>
          ))}
        </blockquote>
      );
      continue;
    }

    // Unordered list
    if (/^\s*[-*]\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*]\s+/, ""));
        i += 1;
      }
      blocks.push(
        <ul key={`ul-${blocks.length}`} className="md-list">
          {items.map((item, li) => (
            <li key={li}>{renderInline(item, `ul-${blocks.length}-${li}`)}</li>
          ))}
        </ul>
      );
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, ""));
        i += 1;
      }
      blocks.push(
        <ol key={`ol-${blocks.length}`} className="md-list md-olist">
          {items.map((item, li) => (
            <li key={li}>{renderInline(item, `ol-${blocks.length}-${li}`)}</li>
          ))}
        </ol>
      );
      continue;
    }

    // Paragraph (collect contiguous plain lines)
    const paraLines = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].trim().startsWith("```") &&
      !/^(#{1,4})\s+/.test(lines[i]) &&
      !lines[i].trimStart().startsWith("> ") &&
      !/^\s*[-*]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i])
    ) {
      paraLines.push(lines[i]);
      i += 1;
    }
    blocks.push(
      <p key={`p-${blocks.length}`} className="md-paragraph">
        {renderInline(paraLines.join(" "), `p-${blocks.length}`)}
      </p>
    );
  }

  return <div className={`md-content ${className}`.trim()}>{blocks}</div>;
}
