import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const bundle = await build({
  entryPoints: ["src/Markdown.tsx"], bundle: true, write: false, format: "esm", jsx: "automatic",
  loader: { ".css": "empty" }, define: { "process.env.NODE_ENV": '"production"' },
});
const { default: Markdown } = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
const render = value => renderToStaticMarkup(createElement(Markdown, null, value));

test("shared previews render formatted text, lists, quotes and code as React elements", () => {
  const html = render("**重点** 和 *强调*、`a < b`\n\n> 引用\n\n- 一\n- 二\n\n1. 三\n\n```js\nif (a < b) {}\n```");
  for (const tag of ["strong", "em", "blockquote", "ul", "ol", "li", "code", "pre"]) assert.ok(html.includes("<" + tag + ">"), tag);
  assert.match(html, /if \(a &lt; b\)/);
});

test("raw HTML and images never become elements, only HTTPS and local hash links are active", () => {
  const html = render("<img src=x onerror=alert(1)>\n\n<script>alert(2)</script>\n\n![像素](https://example.org/x.png)\n\n" +
    "[A](javascript:alert%281%29) [B](data:text/html,test) [C](//example.org) [D](java&#x73;cript:foo)\n\n" +
    "[安全](https://example.org/path) [站内](#/works)");
  assert.doesNotMatch(html, /<(script|img|iframe|svg)\b/i);
  assert.deepEqual([...html.matchAll(/href="([^"]+)"/g)].map(m => m[1]), ["https://example.org/path", "#/works"]);
});
