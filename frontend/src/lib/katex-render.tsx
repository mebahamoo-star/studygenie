import katex from "katex";
import "katex/dist/katex.min.css";

interface Segment {
  kind: "text" | "math";
  value: string;
  display?: boolean;
}

const MATH_TOKEN_RE = /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$[^$\n]+?\$)/g;

function looksLikePlainFormula(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 140) return false;
  if (/[\u0600-\u06FF]/.test(trimmed)) return false;
  const wordCount = trimmed.split(/\s+/).length;
  if (wordCount > 10) return false;
  return /[=^_\\]|(?:\b(?:sin|cos|tan|log|ln|lim|sum|sqrt|frac)\b)/i.test(trimmed);
}

function tokenizeMath(text: string, forceMath: boolean): Segment[] {
  const raw = text || "";
  const segments: Segment[] = [];
  let lastIndex = 0;
  let foundDelimiters = false;

  for (const match of raw.matchAll(MATH_TOKEN_RE)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      segments.push({ kind: "text", value: raw.slice(lastIndex, idx) });
    }
    const token = match[0];
    foundDelimiters = true;
    if (token.startsWith("$$") && token.endsWith("$$")) {
      segments.push({ kind: "math", value: token.slice(2, -2).trim(), display: true });
    } else if (token.startsWith("\\[") && token.endsWith("\\]")) {
      segments.push({ kind: "math", value: token.slice(2, -2).trim(), display: true });
    } else if (token.startsWith("\\(") && token.endsWith("\\)")) {
      segments.push({ kind: "math", value: token.slice(2, -2).trim(), display: false });
    } else if (token.startsWith("$") && token.endsWith("$")) {
      segments.push({ kind: "math", value: token.slice(1, -1).trim(), display: false });
    }
    lastIndex = idx + token.length;
  }

  if (lastIndex < raw.length) {
    segments.push({ kind: "text", value: raw.slice(lastIndex) });
  }

  if (!foundDelimiters && forceMath && looksLikePlainFormula(raw)) {
    return [{ kind: "math", value: raw.trim(), display: false }];
  }

  return segments.length > 0 ? segments : [{ kind: "text", value: raw }];
}

export function MathText({
  text,
  forceMath = false,
  className,
}: {
  text: string;
  forceMath?: boolean;
  className?: string;
}) {
  const segments = tokenizeMath(text, forceMath);
  return (
    <span dir="auto" className={className}>
      {segments.map((seg, idx) => {
        if (seg.kind === "text") {
          return (
            <bdi key={idx} dir="auto">
              {seg.value}
            </bdi>
          );
        }
        const html = katex.renderToString(seg.value, {
          throwOnError: false,
          displayMode: Boolean(seg.display),
        });
        return (
          <span
            key={idx}
            dir="ltr"
            className={seg.display ? "my-1 block text-center" : "inline-block align-middle mx-0.5"}
            dangerouslySetInnerHTML={{ __html: html }}
          />
        );
      })}
    </span>
  );
}
