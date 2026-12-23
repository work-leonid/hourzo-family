import { test } from "node:test";
import assert from "node:assert/strict";
import { noteSummary, renderMarkdown } from "../apps/web/planner-markdown.js";

test("Lecture previews show the heading and plain text, not Markdown markers", () => {
  const [title, body] = noteSummary(
    "# Перекрёстки\n\n- [ ] Проверить **знаки** и [схему](https://example.org)\n\n## Примеры\n" +
      "текст ".repeat(1000),
  );
  assert.equal(title, "Перекрёстки");
  assert(body.startsWith("Проверить знаки и схему"));
  assert(body.length <= 140);
});
test("Notes escape HTML and only link to web pages", () => {
  const target = { querySelectorAll: () => [] };
  renderMarkdown(
    target,
    '<img src="demo">\n\n![photo](https://example.org/img) [bad](javascript:alert(1)) [link](https://example.org)',
  );
  assert.doesNotMatch(target.innerHTML, /<img|href="javascript:/);
  assert.match(
    target.innerHTML,
    /href="https:\/\/example.org" target="_blank" rel="noopener noreferrer"/,
  );
});
