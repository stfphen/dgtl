// Draws a draft's Markdown as real elements from lib/shared/markdown.js's tree.
// Nothing is ever set as HTML, so a draft can hold anything.

import { parseMarkdown } from "../lib/shared/markdown.js";

function Inline({ parts }) {
  return parts.map((part, i) => {
    if (part.type === "bold") return <strong key={i}>{part.text}</strong>;
    if (part.type === "italic") return <em key={i}>{part.text}</em>;
    if (part.type === "code") return <code key={i}>{part.text}</code>;
    if (part.type === "link") {
      return (
        <a key={i} href={part.href} target="_blank" rel="noreferrer noopener">
          {part.text}
        </a>
      );
    }
    return part.text;
  });
}

export default function Markdown({ source, empty = "Nothing written yet." }) {
  const blocks = parseMarkdown(source);
  if (!blocks.length) return <p className="sl-md__empty">{empty}</p>;
  return (
    <div className="sl-md">
      {blocks.map((block, i) => {
        if (block.type === "heading") {
          const Tag = `h${Math.min(4, block.level + 1)}`;
          return (
            <Tag key={i}>
              <Inline parts={block.inline} />
            </Tag>
          );
        }
        if (block.type === "list") {
          const Tag = block.ordered ? "ol" : "ul";
          return (
            <Tag key={i}>
              {block.items.map((item, j) => (
                <li key={j}>
                  <Inline parts={item} />
                </li>
              ))}
            </Tag>
          );
        }
        if (block.type === "quote") {
          return (
            <blockquote key={i}>
              <Inline parts={block.inline} />
            </blockquote>
          );
        }
        if (block.type === "rule") return <hr key={i} />;
        if (block.type === "code") return <pre key={i}>{block.text}</pre>;
        return (
          <p key={i}>
            <Inline parts={block.inline} />
          </p>
        );
      })}
    </div>
  );
}
