import MarkdownIt from "markdown-it";

// Read and store plain Markdown only. Never request remote images or allow raw HTML.
const md = new MarkdownIt({ html: false, linkify: true, breaks: true }).disable(
  ["image", "table"],
);
md.validateLink = (href) => /^https?:\/\//i.test(href) && URL.canParse(href);
md.renderer.rules.link_open = (tokens, index, options, env, renderer) => {
  tokens[index].attrSet("target", "_blank");
  tokens[index].attrSet("rel", "noopener noreferrer");
  return renderer.renderToken(tokens, index, options);
};

export function renderMarkdown(parent, text, update) {
  const tokens = md.parse(text, {});
  const lines = text.split("\n");
  for (const token of tokens) {
    if (token.type !== "list_item_open") continue;
    const n = token.map[0];
    if (/^\s*[-+*]\s+\[[ xX]\]\s/.test(lines[n])) {
      token.attrSet("data-check", String(n));
    }
  }
  parent.innerHTML = md.renderer.render(tokens, md.options, {});
  for (const item of parent.querySelectorAll("li[data-check]")) {
    const n = Number(item.dataset.check);
    const start = item.firstChild?.nodeName === "P" ? item.firstChild : item;
    const first = start.firstChild;
    if (first?.nodeType !== Node.TEXT_NODE || !/^\[[ xX]\]\s/.test(first.data))
      continue;
    first.deleteData(0, 4);
    const box = document.createElement("input");
    box.type = "checkbox";
    box.checked = /^\s*[-+*]\s+\[x\]/i.test(lines[n]);
    box.setAttribute("aria-label", start.textContent.split("\n")[0]);
    box.disabled = !update;
    box.onchange = () => {
      lines[n] = lines[n].replace(/\[[ xX]\]/, box.checked ? "[x]" : "[ ]");
      update(lines.join("\n"));
    };
    start.prepend(box);
  }
}

export function continueList(event) {
  const input = event.currentTarget;
  if (
    event.isComposing ||
    event.key !== "Enter" ||
    event.shiftKey ||
    event.altKey ||
    event.metaKey ||
    event.ctrlKey ||
    input.selectionStart !== input.selectionEnd
  )
    return;
  const pos = input.selectionStart;
  const before = input.value.slice(0, pos);
  const line = before.slice(before.lastIndexOf("\n") + 1);
  const match = /^(\s*)([-+*]|(\d{1,9})\.)(?: (\[[ xX]\]))? (.*)$/.exec(line);
  if (!match) return;
  event.preventDefault();
  const [, indent, marker, num, check, content] = match;
  const next =
    indent + (num ? Number(num) + 1 + "." : marker) + (check ? " [ ] " : " ");
  if (!content.trim() && !input.value.slice(pos).split("\n")[0].trim())
    input.setRangeText("", pos - line.length, pos, "end");
  else input.setRangeText("\n" + next, pos, pos, "end");
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

// Only parse the opening lines of long documents in the index.
export function noteSummary(raw) {
  const rows = md
    .parse(raw.slice(0, 480), {})
    .filter((t) => t.type === "inline")
    .flatMap((t) =>
      t.children
        .map((c) =>
          c.type === "softbreak" || c.type === "hardbreak" ? "\n" : c.content,
        )
        .join("")
        .split("\n"),
    )
    .map((s) => s.replace(/^\[[xX ]\] /, "").trim())
    .filter(Boolean);
  const [first = raw, ...rest] = rows;
  return [
    first.slice(0, 100),
    [first.slice(100), ...rest].join(" ").trim().slice(0, 140),
  ];
}
