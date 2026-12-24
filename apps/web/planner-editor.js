import { TableKit } from "@tiptap/extension-table";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { TaskList, TaskItem } from "@tiptap/extension-list";
import { Markdown } from "@tiptap/markdown";
import { Tokenizer } from "marked";

// Notes are plain Markdown. Never turn literal HTML into DOM during import.
class NoteTokenizer extends Tokenizer {
  html() {}
  tag() {}
}
const webLink = (href) => /^https?:\/\//i.test(href) && URL.canParse(href);

export function noteEditor(
  host,
  { text = "", label, update, finish, cancel, focus, blur },
) {
  host.classList.add("richNote");
  const editor = new Editor({
    element: host,
    injectCSS: false,
    extensions: [
      StarterKit.configure({
        link: {
          openOnClick: false,
          defaultProtocol: "https",
          isAllowedUri: webLink,
        },
        underline: false,
        trailingNode: false,
      }),
      TableKit,
      TaskList,
      TaskItem.configure({
        nested: true,
        a11y: { checkboxLabel: (node) => node.textContent || label },
      }),
      Markdown.configure({
        markedOptions: { breaks: true, tokenizer: new NoteTokenizer() },
      }),
    ],
    content: text,
    contentType: "markdown",
    editorProps: {
      attributes: {
        class: "noteEditor markdownText",
        role: "textbox",
        "aria-label": label,
        "aria-multiline": "true",
        "data-placeholder": label,
      },
      handleClick(view, pos, event) {
        const url = event.target.closest("a")?.getAttribute("href");
        if (!webLink(url)) return false;
        event.preventDefault();
        window.open(url, "_blank", "noopener,noreferrer");
        return true;
      },
      handlePaste(view, event) {
        const data = event.clipboardData;
        const raw = data?.getData("text/plain");
        if (
          !raw ||
          data.getData("text/html") ||
          !/\n|^#{1,6} |\*\*|\]\(/.test(raw)
        )
          return false;
        return editor.commands.insertContent(raw, { contentType: "markdown" });
      },
      handleKeyDown(view, event) {
        if (event.isComposing) return false;
        if (
          event.key === "Escape" ||
          (event.key === "Enter" && (event.metaKey || event.ctrlKey))
        ) {
          event.preventDefault();
          event.stopPropagation();
          const action = event.key === "Escape" ? cancel : finish;
          if (action) action();
          else view.dom.blur();
          return true;
        }
        return false;
      },
    },
    onFocus: focus ?? (() => {}),
    onBlur: blur ?? (() => {}),
    onUpdate: ({ editor }) =>
      update(editor.isEmpty ? "" : editor.getMarkdown()),
  });
  // Panels are rebuilt by the planner, including on navigation and search.
  const observer = new MutationObserver(() => {
    if (host.isConnected && host.contains(editor.view.dom)) return;
    observer.disconnect();
    editor.destroy();
  });
  observer.observe(host.getRootNode(), { childList: true, subtree: true });
  const area=editor.view.dom;
  area.insertTable=()=>editor.chain().focus().insertTable({rows:3,cols:2,withHeaderRow:true}).run();
  area.selectionText=()=>editor.state.doc.textBetween(editor.state.selection.from,editor.state.selection.to," ");
  return area;
}
