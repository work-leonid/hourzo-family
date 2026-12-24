// Only standalone tags are commands. A quoted name can contain spaces.
export function captureTags(text, people) {
  let project, recipient;
  const title = text
    .replace(
      /(^|\s)([#@])(?:"([^"\n]+)"|([\p{L}\p{N}_-]+))(?=\s|$)/gu,
      (whole, prefix, mark, quoted, word) => {
        const name = (quoted || word).trim();
        if (!name) return whole;
        if (mark === "#" && !project && !/^\d+$/.test(name)) project = name;
        else if (mark === "@" && !recipient) {
          const matches = people.filter(
            (p) => p.name.toLowerCase() === name.toLowerCase(),
          );
          if (matches.length !== 1) return whole;
          recipient = matches[0].userId;
        } else return whole;
        return prefix;
      },
    )
    .trim()
    .replace(/[ \t]+/g, " ");
  return title ? { title, project, recipient } : { title: text };
}

export function splitLines(text) {
  return text
    .split(/\r?\n/)
    .map((s) => s.trim().replace(/^(?:[-*•]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, ""))
    .filter(Boolean);
}

// Use the existing device-sealed archive. Never store a parsed function,
// a DOM element, or a clear-text draft in Web Storage.
export async function draftBook(access, warn) {
  if (!access) return new Map();
  let initial;
  try {
    initial = await access("composer");
  } catch {
    warn();
    return new Map();
  }
  const drafts = new Map(initial?.entries);
  let pending = Promise.resolve(true),
    last = JSON.stringify([...drafts]);
  function save() {
    const entries = [...drafts].map(([key, state]) => {
      if (typeof state === "string") return [key, state];
      const { parsedTitle, ...data } = state;
      return [key, data];
    });
    const value = JSON.stringify(entries);
    if (value === last) return;
    last = value;
    pending = pending.then(async () => {
      if (last !== value) return true;
      try {
        await access(
          "composer",
          entries.length ? { revision: 1, entries: JSON.parse(value) } : null,
        );
        return true;
      } catch {
        last = null;
        warn();
        return false;
      }
    });
  }
  drafts.set = (key, state) => {
    Map.prototype.set.call(drafts, key, state);
    save();
    return drafts;
  };
  drafts.delete = (key) => {
    const removed = Map.prototype.delete.call(drafts, key);
    if (removed) save();
    return removed;
  };
  drafts.saved = () => pending;
  return drafts;
}

export function reorder(group, moving, target, after) {
  const from = group.indexOf(moving);
  if (from < 0 || moving === target || !group.includes(target)) return false;
  group.splice(from, 1);
  group.splice(group.indexOf(target) + Number(after), 0, moving);
  return true;
}

export function swipe(line, complete, move) {
  let touch;
  function reset() {
    touch = null;
    line.style.removeProperty("translate");
    delete line.dataset.swipe;
  }
  line.addEventListener(
    "touchstart",
    (e) => {
      reset();
      if (
        e.touches.length === 1 &&
        !e.target.closest("input,button,a") &&
        !e.target.matches("[contenteditable]:focus") &&
        e.touches[0].clientX > 24
      )
        touch = e.touches[0];
    },
    { passive: true },
  );
  line.addEventListener(
    "touchmove",
    (e) => {
      if (!touch) return;
      const dx = e.touches[0].clientX - touch.clientX,
        dy = e.touches[0].clientY - touch.clientY;
      if (
        e.touches.length !== 1 ||
        Math.abs(dy) > Math.max(10, Math.abs(dx) * 0.55)
      )
        return reset();
      if (Math.abs(dx) < 10) return;
      if (e.cancelable) e.preventDefault();
      line.style.translate = Math.max(-68, Math.min(68, dx)) + "px";
      line.dataset.swipe = dx > 0 ? "done" : "move";
    },
    { passive: false },
  );
  line.addEventListener("touchcancel", reset);
  line.addEventListener(
    "touchend",
    (e) => {
      const dx =
        touch && line.dataset.swipe
          ? e.changedTouches[0].clientX - touch.clientX
          : 0;
      reset();
      if (Math.abs(dx) < 54) return;
      if (e.cancelable) e.preventDefault();
      if (dx > 0) complete();
      else move();
    },
    { passive: false },
  );
}

export const flowStyles = `
.feedTask[data-swipe]{position:relative}
.feedTask[data-swipe]::before{position:absolute;right:100%;width:52px;text-align:center;content:"✓";color:var(--accent);font-size:20px}
.feedTask[data-swipe=move]::before{content:"↗";right:auto;left:100%}
.feedTask[data-drop]{box-shadow:inset 0 2px var(--accent)}
.feedTask[data-drop=after]{box-shadow:inset 0 -2px var(--accent)}
@media(prefers-reduced-motion:no-preference){
 .feedTask .editableTitle{transition:color .16s ease}
 .feedTask:not([data-swipe]){transition:translate .15s ease}
}
.planner dialog.flowPanel{box-sizing:border-box;color:var(--ink);background:var(--paper);border:1px solid var(--line);border-radius:16px;width:min(420px,94vw);padding:12px;max-height:78dvh;overflow:auto;box-shadow:0 8px 36px #0002}
.flowPanel::backdrop{background:#0002}
.planner .flowPanel>.flowHead{display:flex;min-height:36px;margin:0 0 8px;border:0}
.planner .flowPanel:not(.routineSheet)>.flowHead button{margin-left:auto}
.flowPanel .flowHead,.flowTools{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.flowPanel .flowHead{justify-content:space-between;padding:0 6px 6px}
.flowPanel button,.planner .flowTools button{display:flex;align-items:center;gap:8px;padding:6px 9px;min-height:34px;text-align:left;font:500 14px/20px var(--ui);border-radius:8px;color:var(--ink)}
.flowPanel>button,.flowPanel .results>button{width:100%}
.flowPanel button:hover,.flowTools button:hover{background:var(--hover)}
.flowPanel input:not([type=checkbox]),.flowPanel select,.flowPanel textarea,.flowTools input:not([type=checkbox]){box-sizing:border-box;width:100%;font:400 16px/22px var(--ui);background:var(--hover);color:var(--ink);border:none;padding:9px 10px;border-radius:9px;margin:4px 0}
.flowPanel label{display:block;padding:6px;font-size:14px}
.flowPanel .results{margin-top:6px;overflow-wrap:anywhere}
.flowPanel .results button{white-space:normal;overflow-wrap:anywhere}
.flowPanel .results button small{margin-left:auto;flex:none}
.flowTools button[aria-pressed=true],.planner .flowTools .primary,.flowPanel button.primary{background:var(--accent);color:var(--paper)}
.flowTools{margin-block:8px}
@media(pointer:coarse){.flowPanel button,.planner .flowTools button{min-height:42px}}

.planner .flowPanel[open]{width:min(366px,calc(100vw - 24px));padding:10px 14px 14px;border-radius:19px;box-shadow:0 8px 36px #10191018,0 1px 4px #10191009}
.planner .flowPanel>.flowHead{color:var(--ink);padding:0 0 6px 8px;border-bottom:1px solid var(--line);min-height:44px}
.planner .flowPanel>.flowHead strong{font:600 16px/22px var(--ui);letter-spacing:-.025em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1}
.planner .flowPanel button{min-height:38px;font:450 15px/21px var(--ui);padding:6px 9px}
.planner .flowPanel .roundAction{display:grid;place-items:center;flex:none;width:36px;height:36px;min-height:36px;color:var(--muted);padding:0;border-radius:10px}
.planner .flowPanel .glyph{width:17px;height:17px;flex:none}
.planner .flowPanel>.flowHead strong{color:var(--ink)}
.planner .delegation .assignmentTime{display:flex;align-items:center;gap:10px;padding:0 8px 8px;font-size:15px;color:var(--muted)}
.planner .delegation .assignmentTime input{width:76px;text-align:center;margin-left:auto;font-variant-numeric:tabular-nums}
.planner .delegation button.shareTask{justify-content:center;background:var(--accent);color:var(--paper)}
.planner .delegation p{margin:10px 8px}
.planner .delegation small{padding:8px}
.planner .calendarChoice .dueDays button:disabled{opacity:.35}
.planner .flowPanel .calendarChoice .dueBar button{font-size:13px}
.planner .flowPanel .calendarChoice .dueBar span{white-space:nowrap}
.planner .routineSheet>.flowHead{display:grid;grid-template-columns:36px minmax(0,1fr) 36px;align-items:center;padding:0 0 8px;text-align:center}
.planner .routineSheet>.flowHead .confirm{background:var(--accent);color:var(--paper)}
.planner .routineSheet .routineLine,.planner .calendarChoice .dueField,.planner .routineOptions button{display:flex;align-items:center;gap:10px;width:100%;min-height:44px;padding:0 8px;text-align:left;box-sizing:border-box}
.planner .routineSheet .routineLine>.glyph,.planner .calendarChoice .dueField,.planner .routineSheet .addAlert{color:var(--muted)}
.planner .routineSheet .routineLine>span:has(.chevronDown){display:flex;align-items:center;margin-left:auto;color:var(--muted);font-size:14px;gap:5px}
.planner .routineSheet .chevronDown{order:1;width:14px}
.planner .routineOptions small{display:block;padding:12px 8px 4px;color:var(--muted);border-top:1px solid var(--line);margin-top:6px}
.planner .routineOptions button[aria-pressed=true]{color:var(--accent)}
.planner .routineOptions .glyph{margin-left:auto;order:1}
.planner .routineDays{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:3px;margin:4px 2px}
.planner .routineDays button{display:grid;place-items:center;text-align:center;justify-content:center;padding:0;color:var(--muted);font-size:14px;border-radius:10px}
.planner .routineDays button[aria-pressed=true]{background:color-mix(in srgb,var(--accent) 11%,transparent);color:var(--accent);font-weight:600}
.planner .routineReminders{border-top:1px solid var(--line);padding-top:6px;margin-top:6px}
.planner .routineSheet .alertRow{padding-right:0}
.planner .routineSheet .alertRow input,.planner .routineSheet .intervalRow input{width:74px;min-width:0;padding:6px 4px;text-align:center;font-variant-numeric:tabular-nums;margin:0 0 0 auto}
.planner .routineSheet .intervalRow input{width:46px;margin:0}
.planner .intervalRow>span{margin-right:auto}
.planner .routineSheet .intervalRow button{justify-content:center;min-width:32px;font-size:18px}
.planner .routineSheet [role=alert]:not(:empty){display:block;padding:6px;color:var(--muted)}
.planner .calendarChoice .dueCalendar button{display:grid;place-content:center;padding:0;font-size:14px}
.planner .calendarChoice .dueDays button[aria-pressed=true]{background:var(--accent);color:var(--paper)}
.planner .calendarChoice .dueField[aria-expanded=true]{display:none}
.planner .flowPanel [hidden]{display:none!important}
@media(pointer:coarse){
 [role=region] .feedTask .taskMeta .taskProject .writeProjectNote,
 [role=region] .feedTask .taskMeta .taskValue .clearValue{display:none}
 [role=region] .feedTask .taskMeta .taskValue button.property{min-height:22px}
}
@media(max-width:680px){
 .planner .flowPanel[open]{margin:auto auto max(12px,env(safe-area-inset-bottom));width:calc(100vw - 24px);max-height:80dvh;border-radius:21px}
 .planner .flowPanel button{min-height:44px}
 .planner .flowPanel::backdrop{background:#111b1526}
}
[role=region] .feedTask .taskMeta{gap:0 12px;margin-top:0}
[role=region] .taskFilters button{background:transparent;padding:0 8px;color:var(--muted)}
[role=region] .taskFilters button[aria-pressed=true]{background:var(--hover);color:var(--ink)}
[role=region] .taskFilters{gap:2px;margin:10px 0 14px -8px}
[role=region] .taskMenu .menuAction .glyph{width:16px;height:16px}
[role=region] .feedTask div.taskTitle:has(.taskProject){display:block}
/* The second line spans the full row, including the space under title actions. */
[role=region] .feedTask>div:has(> .taskTitle .taskProject){container-type:inline-size}
[role=region] .feedTask .taskTitle .taskMeta:has(.taskProject){
  width:100cqi;max-width:none;margin:0;align-items:center;
}
[role=region] .feedTask .taskMeta :is(button.projectLink,button.property,.listProgress,small){
  font:400 12px/18px var(--ui);font-variant-numeric:tabular-nums;
  min-height:20px;margin:0;padding:0;color:var(--muted);opacity:1;gap:4px;
  letter-spacing:normal;
}
[role=region] .feedTask .taskMeta .glyph{height:13px;width:13px}
[role=region] .feedTask .taskMeta .taskProject{display:contents}
[role=region] .feedTask .taskMeta button.projectLink{min-width:0;max-width:100%}
[role=region] .feedTask .taskMeta .writeProjectNote{order:2;margin-left:auto;flex:none;height:20px}
[role=region] .feedTask .taskTitle .projectMeta:not(:has(.titleHint)){
  flex-wrap:nowrap;justify-content:flex-start;
}
[role=region] .feedTask .projectMeta .taskValue:not(:has(.property[hidden])){display:contents}
[role=region] .feedTask .projectMeta :is(button.property,.listProgress){flex:none}
[role=region] .feedTask .projectMeta .clearValue{order:1;flex:none}
@media(hover:hover) and (pointer:fine){
 [role=region] .feedTask:is(:hover,:focus-within) .projectMeta .clearValue{opacity:1;pointer-events:auto}
}
@media(pointer:coarse){
 [role=region] .feedTask .taskMeta :is(button.projectLink,button.property,.listProgress){min-height:22px}
}

.planner .tagChoices{display:flex;flex-wrap:wrap;gap:5px;flex-basis:100%}
.planner .tagChoices button,.stepPreview{color:var(--accent);font-size:14px;padding:6px}
[role=region] .inlineCapture.entering .dock.quickTask:has(.tagChoices:not([hidden]),.stepPreview){flex-wrap:wrap}
[role=region] .inlineCapture .quickTask.multiline .message{white-space:pre-wrap;max-height:140px;height:auto!important;min-height:74px}
[role=region] .inlineCapture .quickTask.multiline .phraseHints{display:none}
[role=region] .inlineCapture .quickTask.multiline .message{color:var(--ink);-webkit-text-fill-color:var(--ink)}
`;

export const cardStyles = `
.planner .linkedRow{display:flex;gap:9px;align-items:center;min-height:36px}
.planner .linkedRow>input:not([type=checkbox]){flex:1;min-width:0;padding:6px 0;font:400 16px/22px var(--ui);background:transparent;color:var(--ink);border:0}
.linkedRow>input:checked+*{text-decoration:line-through;color:var(--muted)}
.planner .linkedRow button{padding:7px;text-align:left}
.planner .linkedRow input[type=checkbox]{flex:none}
.documentSheet .documentContent :is(.noteEditor,.noteBody){min-height:72px;overflow-wrap:anywhere}
.documentSheet .flowTools{margin:0 0 12px -8px}
.documentSheet .flowTools button{color:var(--muted)}
.cardLinks a{display:grid;padding:10px 12px;margin:6px 0;border-radius:10px;background:var(--hover);color:var(--ink);text-decoration:none}
.cardLinks small{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--muted)}
.planner :is(.noteBody,.noteEditor,.documentContent,.projectNotes) table{border-collapse:collapse;table-layout:fixed;width:100%}
.planner :is(.noteBody,.noteEditor,.documentContent,.projectNotes) :is(th,td){padding:6px;border:1px solid var(--line);text-align:left;overflow-wrap:anywhere}
.planner .flowPanel p{white-space:pre-wrap}
`;
export const projectStyles = `
.planner .projectJump{margin:4px 0 8px -7px;gap:2px;flex-wrap:nowrap}
.planner .projectJump button{padding:5px 7px;color:var(--muted);font-size:13px}
.projectAssets section{margin:8px 0 12px}
.projectAssets section>a{display:block;color:var(--accent);overflow-wrap:anywhere;margin:6px}
.materialGrid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px}
.materialGrid button{padding:0;aspect-ratio:1;overflow:hidden;background:var(--hover)}
.materialGrid img{object-fit:cover;width:100%;height:100%}
.dropProjects{display:grid;position:absolute;bottom:100%;left:0;max-height:40dvh;overflow:auto;padding:6px;background:var(--paper);border-radius:12px;box-shadow:0 5px 22px #0002}
.dropProjects button{padding:8px 10px}
.dropProjects button.over,.projectLine.over,.projectTitle .over{background:var(--hover);color:var(--accent)}
`;
