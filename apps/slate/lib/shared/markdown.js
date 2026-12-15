// A small Markdown reader for drafts: headings, paragraphs, lists, quotes,
// rules, code, and bold / italic / code / links inline. It returns a tree, not
// HTML, so the page builds real elements from it and nothing a draft contains
// is ever parsed as markup. Pure.

const INLINE = /(\*\*([^*\n]+)\*\*|__([^_\n]+)__|\*([^*\n]+)\*|_([^_\n]+)_|`([^`\n]+)`|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\))/g;

/** Inline text to [{ type: "text" | "bold" | "italic" | "code" | "link", text, href? }]. */
export function parseInline(source) {
  const text = String(source || "");
  const out = [];
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    if (m.index > last) out.push({ type: "text", text: text.slice(last, m.index) });
    if (m[2] !== undefined || m[3] !== undefined) out.push({ type: "bold", text: m[2] ?? m[3] });
    else if (m[4] !== undefined || m[5] !== undefined) out.push({ type: "italic", text: m[4] ?? m[5] });
    else if (m[6] !== undefined) out.push({ type: "code", text: m[6] });
    else out.push({ type: "link", text: m[7], href: m[8] });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ type: "text", text: text.slice(last) });
  return out;
}

/** Markdown to blocks: heading, paragraph, list, quote, rule, code. */
export function parseMarkdown(source) {
  const lines = String(source || "").replace(/\r\n?/g, "\n").split("\n");
  const blocks = [];
  let paragraph = [];
  const flush = () => {
    if (paragraph.length) blocks.push({ type: "paragraph", inline: parseInline(paragraph.join("\n")) });
    paragraph = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^```/.test(line)) {
      flush();
      const body = [];
      for (i += 1; i < lines.length && !/^```/.test(lines[i]); i++) body.push(lines[i]);
      blocks.push({ type: "code", text: body.join("\n") });
      continue;
    }
    if (!line.trim()) {
      flush();
      continue;
    }
    const heading = /^(#{1,4})\s+(.+?)\s*#*$/.exec(line);
    if (heading) {
      flush();
      blocks.push({ type: "heading", level: heading[1].length, inline: parseInline(heading[2]) });
      continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      flush();
      blocks.push({ type: "rule" });
      continue;
    }
    const item = /^\s*([-*+]|\d+[.)])\s+(.*)$/.exec(line);
    if (item) {
      flush();
      const ordered = /\d/.test(item[1]);
      const last = blocks[blocks.length - 1];
      const list = last?.type === "list" && last.ordered === ordered && lines[i - 1]?.trim() ? last : null;
      if (list) list.items.push(parseInline(item[2]));
      else blocks.push({ type: "list", ordered, items: [parseInline(item[2])] });
      continue;
    }
    const quote = /^>\s?(.*)$/.exec(line);
    if (quote) {
      flush();
      const last = blocks[blocks.length - 1];
      if (last?.type === "quote" && lines[i - 1]?.startsWith(">")) last.inline.push({ type: "text", text: "\n" }, ...parseInline(quote[1]));
      else blocks.push({ type: "quote", inline: parseInline(quote[1]) });
      continue;
    }
    paragraph.push(line);
  }
  flush();
  return blocks;
}
