import { Fragment, type ReactNode } from "react";
import { marked, type Token, type Tokens } from "marked";
import { safeLink } from "./data/community";
import "./markdown.css";

// Only construct the elements below. Never insert parser-generated HTML or attributes.
function render(tokens: Token[], depth = 0): ReactNode {
  if (depth > 16) return tokens.map(t => t.raw).join("");
  return tokens.map((token, i) => {
    const children = () => "tokens" in token && token.tokens ? render(token.tokens, depth + 1) : null;
    switch (token.type) {
      case "space": case "def": return null;
      case "paragraph": return <p key={i}>{children()}</p>;
      case "heading": return <h3 key={i}>{children()}</h3>;
      case "br": return <br key={i} />;
      case "strong": return <strong key={i}>{children()}</strong>;
      case "em": return <em key={i}>{children()}</em>;
      case "codespan": return <code key={i}>{token.text}</code>;
      case "code": return <pre key={i}><code>{token.text}</code></pre>;
      case "blockquote": return <blockquote key={i}>{children()}</blockquote>;
      case "list": {
        const List = token.ordered ? "ol" : "ul";
        return <List key={i}>{token.items.map((item: Tokens.ListItem, j: number) =>
          <li key={j}>{render(item.tokens, depth + 1)}</li>)}</List>;
      }
      case "link": return safeLink(token.href)
        ? <a key={i} href={token.href} rel="noopener noreferrer nofollow ugc">{children()}</a>
        : <Fragment key={i}>{children()}</Fragment>;
      case "text": return token.tokens ? <Fragment key={i}>{children()}</Fragment> : token.text;
      case "escape": case "image": return token.text;
      default: return token.raw;
    }
  });
}

export default function Markdown({ children }: { children: string }) {
  let content: ReactNode;
  try { content = render(marked.lexer(children, { gfm: false })); }
  catch { content = children; }
  return <div className="markdown">{content}</div>;
}
