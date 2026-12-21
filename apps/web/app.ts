import { familyAvatars } from "../../shared/avatars.js";
import { installClearance } from "./clearance.js";
import {securityUI} from "./security.js";
import { bindDialog } from "../../shared/dialog.js";
import { city, cityOptions, deviceCity } from "../../shared/clock.js";
type Role = "owner" | "admin" | "member" | "viewer";
type Family = { name: string; id: string; role: Role };
type Prefs = {
  lang?: "ru" | "en";
  view?: number;
  zone?: string;
  firstDay?: number;
};
type Me = {
  id: string;
  name: string;
  email: string;
  prefs: Prefs;
  families: Family[];
};
type Details = {
  active?:boolean;
  files: boolean;
  people: string[];
  members: { name: string; role: Role; userId: string }[];
};
installClearance(document.querySelector<HTMLMetaElement>('meta[name="hourzo-site"]')?.content);
const root = document.querySelector<HTMLElement>("#app")!;
let lang =
  localStorage.lang || (navigator.language.startsWith("ru") ? "ru" : "en");
const t = (en: string, ru: string) => (lang === "ru" ? ru : en);
const query = new URLSearchParams(location.search);
const code = location.hash.slice(1);
if (/^[\da-f-]{72}$/.test(code)) {
  sessionStorage.removeItem("hourzoPair");
  sessionStorage.invite = code;
  history.replaceState(null, "", location.pathname);
}
if (/^pair=[a-f0-9-]{36}\.[a-f0-9]{32}$/.test(code)) {
  sessionStorage.removeItem("invite");
  sessionStorage.hourzoPair = code.slice(5);
  history.replaceState(null, "", location.pathname);
}
const error = document.createElement("p");
error.setAttribute("role", "alert");
function handle(e: unknown) {
  error.textContent = e instanceof Error ? e.message : String(e);
  if (!error.isConnected) root.append(error);
}
async function request<T = any>(
  path: string,
  body?: unknown,
  method = body ? "POST" : "GET",
): Promise<T> {
  const res = await fetch("/api" + path, {
    method,
    ...(body
      ? {
          body: JSON.stringify(body),
          headers: { "Content-Type": "application/json" },
        }
      : {}),
  });
  if (res.status === 401 && path === "/me") return null as T;
  if (res.status === 409 && path.endsWith("/invite"))
    throw Error(
      t(
        "This person already has access or an invitation managed by someone else.",
        "У этого человека уже есть доступ или приглашение от другого администратора.",
      ),
    );
  if (!res.ok)
    throw Error(
      res.status === 410
        ? t(
            "Check the invited Google account. This link may have expired, been replaced or already been used.",
            "Проверь, на какую почту пришло приглашение. Ссылка могла истечь, измениться или уже была использована.",
          )
        : res.status === 409
          ? t(
              "Check for duplicates or calendars you own.",
              "Проверь дубликаты и календари, которыми владеешь.",
            )
          : t(
              "Please check the details and try again.",
              "Проверь данные и попробуй ещё раз.",
            ),
    );
  return res.json();
}
function node<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  parent: HTMLElement,
  text = "",
  cls = "",
) {
  const n = document.createElement(tag);
  n.textContent = text;
  n.className = cls;
  parent.append(n);
  return n;
}
function button(
  parent: HTMLElement,
  label: string,
  fn: () => unknown,
  cls = "",
) {
  const b = node("button", parent, label, cls);
  b.type = "button";
  b.onclick = async () => {
    b.disabled = true;
    error.remove();
    try {
      await fn();
    } catch (e) {
      handle(e);
    } finally {
      b.disabled = false;
    }
  };
  return b;
}
function input(parent: HTMLElement, label: string, type = "text") {
  const box = node("label", parent, label);
  const n = node("input", box);
  n.type = type;
  n.placeholder = label;
  n.required = true;
  n.maxLength = type === "email" ? 254 : 40;
  return n;
}
function select(
  parent: HTMLElement,
  title: string,
  options: Record<string, string>,
  active?: string,
) {
  const label = node("label", parent, title);
  const list = node("select", label);
  for (const [value, text] of Object.entries(options))
    list.add(new Option(text, value, false, value === active));
  return list;
}
function submit(parent: HTMLElement, name: string, fn: () => Promise<void>) {
  const b = node("button", parent, name, "primary");
  parent.onsubmit = async (e) => {
    e.preventDefault();
    error.remove();
    b.disabled = true;
    try {
      await fn();
    } catch (e) {
      handle(e);
    } finally {
      b.disabled = false;
    }
  };
}
function screen(title: string) {
  root.className = "card";
  root.replaceChildren();
  const row = node("div", root, "", "row");
  const brand = node("strong", row, "Hourzo", "wordmark");
  const logo = new Image(31, 31);
  logo.src = "/brand.svg";
  brand.prepend(logo);
  button(
    row,
    t("RU", "EN"),
    async () => {
      const newLang = t("ru", "en");
      const me = await request<Me>("/me");
      if (me)
        await request("/preferences", {
          firstDay: 1,
          view: 0,
          zone: "auto",
          ...me.prefs,
          lang: newLang,
        });
      localStorage.lang = newLang;
      location.reload();
    },
    "quiet",
  );
  node("h1", root, title);
}
function validYear(value: string | null): value is string {
  return value !== null && /^20[0-9]{2}$/.test(value);
}
function restoreYear(userId: string, familyId: string) {
  const key = "hourzo.year." + userId + "." + familyId;
  const url = new URL(location.href);
  const year = url.searchParams.get("year");
  try {
    if (validYear(year)) {
      localStorage.setItem(key, year);
      return;
    }
    const saved = localStorage.getItem(key);
    if (validYear(saved)) {
      url.searchParams.set("year", saved);
      history.replaceState(history.state, "", url);
    }
  } catch {
    // Storage can be disabled. The calendar still has its normal default.
  }
}
async function login() {
  screen(
    sessionStorage.hourzoPair
      ? t("Sign in to connect your phone", "Войдите для подключения телефона")
      : sessionStorage.invite
      ? t("Join your family", "Войти в семейный календарь")
      : t("Plan your year together", "Планируйте год вместе"),
  );
  const providers = await request("/providers");
  for (const service of ["Google"])
    if (providers[service.toLowerCase()])
      button(root, t("Continue with ", "Войти через ") + service, async () => {
        const { url } = await request("/auth/sign-in/social", {
          provider: service.toLowerCase(),
          callbackURL: location.origin + "/" + (validYear(query.get("year")) ? "?year=" + query.get("year") : ""),
        });
        location.assign(url);
      });
  node("a", root, t("Privacy", "Конфиденциальность")).href = "/privacy.html";
  if (!providers.email) {
    if (!providers.google)
      node(
        "p",
        root,
        t("Registration opens soon.", "Регистрация скоро откроется."),
      );
    return;
  }
  const f = node("form", root);
  const email = input(f, t("Email", "Электронная почта"), "email");
  email.autocomplete = "email";
  email.placeholder = "you@example.com";
  submit(f, t("Continue with email", "Получить код"), async () => {
    const address = email.value.trim();
    await request("/auth/email-otp/send-verification-otp", {
      type: "sign-in",
      email: address,
    });
    screen(t("Check your email", "Проверь почту"));
    node(
      "p",
      root,
      location.hostname === "127.0.0.1"
        ? t(
            "Local preview · code in the server terminal",
            "Локальная версия · код в терминале сервера",
          )
        : address,
    );
    const verify = node("form", root);
    const otp = input(verify, t("Six-digit code", "Код из 6 цифр"));
    otp.autocomplete = "one-time-code";
    otp.inputMode = "numeric";
    otp.pattern = "[0-9]{6}";
    otp.maxLength = 6;
    otp.focus();
    const name = input(
      verify,
      t("Display name for a new account", "Имя для нового аккаунта"),
    );
    name.value = address.split("@")[0].slice(0, 40);
    name.autocomplete = "given-name";
    submit(verify, t("Sign in", "Войти"), async () => {
      await request("/auth/sign-in/email-otp", {
        email: address,
        otp: otp.value,
        name: name.value.trim(),
      });
      location.reload();
    });
    button(root, t("Change email", "Изменить почту"), login, "quiet");
  });
  node(
    "small",
    root,
    t(
      "New here? Your first sign-in creates an account.",
      "При первом входе создадим аккаунт.",
    ),
  );
}
function enter(id: string) {
  localStorage.family = id;
  location.assign("/");
}
async function logout() {
  await request("/auth/sign-out", {});
  sessionStorage.removeItem("invite");
  localStorage.removeItem("family");
  location.assign("/");
}
const security=securityUI({node,button,t,request,screen,root,logout,handle,enter});
let session:Awaited<ReturnType<typeof security.unlock>>;
const setupName="Hourzo · setup pending";
function create(me: Me, pending?:Family) {
  screen(t("Your family calendar", "Ваш семейный календарь"));
  const f = node("form", root);
  const name = input(f, t("Calendar name", "Название календаря"));
  name.value = t("Our year", "Наш год");
  const members = input(
    f,
    t("Names, separated by commas", "Имена через запятую"),
  );
  members.value = me.name.slice(0, 40);
  members.maxLength = 480;
  node(
    "small",
    f,
    t(
      "Include kids or anyone else you plan for. They won’t need accounts.",
      "Можно добавить детей и близких без аккаунта.",
    ),
  );
  submit(f, t("Create calendar", "Создать календарь"), async () => {
    const labels=members.value.split(",").map(x=>x.trim()).filter(Boolean);
    if(!name.value.trim()||labels.length>20||labels.some(x=>x.length>40)||new Set(labels).size!==labels.length)throw Error(t("Check names","Проверьте имена"));
    const family=pending??await request<{id:string}>("/families",{name:setupName,people:[]});
    localStorage.family=family.id;
    screen(t("Protect your calendar","Защитите календарь"));
    await security.setup(root,{...family,name:name.value.trim(),people:labels},me,()=>enter(family.id),false);
  });
  if (me.families.length)
    button(root, t("Cancel", "Отмена"), () => location.assign("/"));
  button(root, t("Sign out", "Выйти"), logout, "quiet");
}
function calendarURL() {
  const url = new URL(location.href);
  url.searchParams.delete("settings");
  return url.pathname + url.search;
}
let settingsDialog: HTMLDialogElement | undefined;
let saves = Promise.resolve();
let refresh = false;
let saveFailed = false;
async function closeSettings() {
  while (true) {
    const last = saves;
    await last;
    if (last === saves) break;
  }
  if (saveFailed) {
    saveFailed = false;
    return;
  }
  if (refresh) return location.assign(calendarURL());
  if (settingsDialog?.open) settingsDialog.close();
  else location.assign(calendarURL());
}
type Joined = {
  id: string;
  name: string;
  userId: string;
  joined: number | null;
};
async function connectedMembers() {
  if (!session) return null;
  const doc = await session.load();
  return new Set<string>(
    doc.devices
      .filter(
        (d: { kind: string }) => d.kind === "phone" || d.kind === "browser",
      )
      .map((d: { uid: string }) => d.uid),
  );
}
function joinNotices(
  api: string,
  account: () => void,
  dialog: HTMLDialogElement,
) {
  const tray = node("aside", document.body, "", "join-notice");
  tray.hidden = true;
  tray.setAttribute("aria-live", "polite");
  let busy = false,
    last = 0,
    retry = 0;
  async function refresh() {
    if (document.hidden || dialog.open) return;
    clearTimeout(retry);
    if (busy || Date.now() - last < 1000) {
      retry = window.setTimeout(refresh, 1000);
      return;
    }
    last = Date.now();
    busy = true;
    try {
      const [item] = await request<Joined[]>(api + "/joins");
      if (!item) {
        tray.hidden = true;
        delete tray.dataset.key;
        tray.replaceChildren();
        return;
      }
      const connected = (await connectedMembers())?.has(item.userId) ?? true;
      if (dialog.open) return;
      const key = item.id + connected;
      if (tray.dataset.key === key) return;
      tray.dataset.key = key;
      tray.replaceChildren();
      const text = node("div", tray);
      node(
        "strong",
        text,
        t(
          item.name + " joined the calendar",
          "Приглашение принято · " + item.name,
        ),
      );
      node(
        "small",
        text,
        connected
          ? t("Calendar access is active", "Доступ к календарю открыт")
          : t("Device confirmation needed", "Нужно подтвердить устройство"),
      );
      const acknowledge = async () => {
        await request(api + "/joins", { id: item.id });
        tray.hidden = true;
        tray.replaceChildren();
        delete tray.dataset.key;
        last = 0;
        void refresh();
      };
      button(
        tray,
        connected
          ? t("View access", "К доступу")
          : t("Connect device", "Подключить"),
        async () => {
          account();
          if (!connected) {
            const pair =
              dialog.querySelector<HTMLDetailsElement>(".pair-input");
            if (pair) {
              pair.open = true;
              pair.querySelector("input")?.focus();
            }
          } else
            dialog
              .querySelector(".member")
              ?.scrollIntoView({ block: "nearest" });
          await acknowledge();
        },
      );
      const close = button(tray, "×", acknowledge, "dismiss");
      close.setAttribute("aria-label", t("Dismiss", "Закрыть"));
      tray.hidden = false;
    } catch {
      tray.hidden = true;
      delete tray.dataset.key;
    } finally {
      busy = false;
    }
  }
  void refresh();
  window.addEventListener("focus", refresh);
  document.addEventListener("visibilitychange", refresh);
  dialog.addEventListener("close", refresh);
  setInterval(refresh, 45000);
}
function settings(me: Me, f: Family, details: Details) {
  const admin = f.role === "owner" || f.role === "admin",
    owner = f.role === "owner",
    api = "/families/" + f.id;
  root.className = "card settings";
  root.replaceChildren();
  const top = node("div", root, "", "settings-top");
  const identity = node("div", top);
  node("h1", identity, f.name);
  node("small", identity, me.email);
  const close = button(top, "", closeSettings, "close");
  close.innerHTML =
    '<svg width="18" height="18" aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="1.8"><path d="M5 5l10 10M15 5L5 15"/></svg>';
  close.setAttribute(
    "aria-label",
    t("Back to calendar", "Вернуться в календарь"),
  );
  if(session)security.pairing(root,f,session);
  const columns = node("div", root, "", "columns");
  const family = node("section", columns);
  const preferences = node("section", columns);
  const bottom = node("div", root, "", "settings-bottom");
  const labels = {
    owner: t("Owner", "Владелец"),
    admin: t("Admin", "Администратор"),
    member: t("Editor", "Редактор"),
    viewer: t("Viewer", "Просмотр"),
  };
  const options = {
    member: labels.member,
    viewer: labels.viewer,
    ...(owner ? { admin: labels.admin } : {}),
  };
  node("h2", family, t("Access", "Доступ"));
  const members = node("div", family);
  let connected:Set<string>|null=null;
  function renderMembers(list: Details["members"]) {
    members.replaceChildren();
    const memberAvatar = familyAvatars(details.people, list.map(m => m.name));
    for (const m of list) {
      const row = node("div", members, "", "row member");
      row.append(memberAvatar(m.name));
      const identity=node("div",row,"","member-identity");
      node("span",identity,m.name);
      if(admin && m.userId!==me.id && connected){
        const ready=connected.has(m.userId);
        node("small",identity,ready?t("Device connected","Устройство подключено"):t("Awaiting device confirmation","Ждёт подтверждения устройства"),ready?"connected":"pending");
      }
      if (
        admin &&
        m.userId !== me.id &&
        m.role !== "owner" &&
        (owner || m.role !== "admin")
      ) {
        const role = select(
          row,
          "",
          { ...options, remove: t("Remove", "Исключить") },
          m.role,
        );
        role.setAttribute("aria-label", m.name);
        role.onchange = async () => {
          try {
            if (
              role.value === "remove" &&
              !confirm(t("Remove access?", "Закрыть доступ?"))
            ) {
              role.value = m.role;
              return;
            }
            if(session&&role.value==="remove")await session.change("exclude",m.userId);
            await request(api + "/members", {
              userId: m.userId,
              role: role.value,
            });
            location.reload();
          } catch (e) {
            handle(e);
          }
        };
      } else node("span", row, labels[m.role]);
    }
  }
  renderMembers(details.members);
  if(admin&&session)void connectedMembers().then(ids=>{
    if(!members.isConnected)return;
    connected=ids;
    renderMembers(details.members);
  }).catch(()=>{});
  // Someone may have joined since this calendar was opened.
  if (settingsDialog)
    request<Details>(api)
      .then((fresh) => {
        if (!members.isConnected) return;
        const self = fresh.members.find((m) => m.userId === me.id);
        if (self?.role !== f.role) return location.reload();
        if (JSON.stringify(fresh.members) !== JSON.stringify(details.members)) {
          details.members = fresh.members;
          renderMembers(fresh.members);
        }
      })
      .catch((e) => {
        if (members.isConnected) handle(e);
      });
  function share(target: HTMLElement, value: string) {
    const field = node("input", target);
    field.value = value;
    field.readOnly = true;
    field.select();
    const copy = button(target, t("Copy", "Скопировать"), async () => {
      await navigator.clipboard.writeText(value);
      copy.textContent = t("Copied", "Скопировано");
    });
  }
  if (admin) {
    const address = input(
      family,
      t("Recipient’s Google email", "Почта Google получателя"),
      "email",
    );
    address.placeholder = "name@gmail.com";
    address.autocomplete = "off";
    address.maxLength = 254;
    const invite = node("div", family, "", "row");
    const role = select(invite, t("Invite as", "Права доступа"), options);
    const result = node("div", family, "", "invite-result");
    const issue = button(
      invite,
      t("Create link", "Создать ссылку"),
      () => generate(false),
      "primary",
    );
    const revoke = button(
      family,
      t("Revoke open invites", "Отозвать приглашения"),
      async () => {
        issue.disabled = role.disabled = address.disabled = true;
        try {
          await request(api + "/invite", {}, "DELETE");
          result.replaceChildren();
          node(
            "small",
            result,
            t("Open invitations revoked.", "Открытые приглашения отозваны."),
          );
        } finally {
          issue.disabled = role.disabled = address.disabled = false;
        }
      },
      "quiet",
    );
    address.oninput = () => result.replaceChildren();
    role.onchange = () => {
      if (result.querySelector("input")) generate(true).catch(handle);
    };
    async function generate(replacing: boolean) {
      if (!address.reportValidity()) return;
      const permission = role.value as keyof typeof labels;
      const email = address.value.trim().toLowerCase();
      error.remove();
      result.replaceChildren();
      issue.disabled =
        revoke.disabled =
        role.disabled =
        address.disabled =
          true;
      try {
        const { code } = await request(api + "/invite", {
          role: permission,
          email,
        });
        node("strong", result, labels[permission] + " · " + email);
        node(
          "small",
          result,
          (replacing
            ? t("Previous link revoked. ", "Прежняя ссылка отозвана. ")
            : "") +
            t(
              "Share this one-time link directly. Valid for 7 days.",
              "Отправь ссылку лично. Она действует один раз в течение 7 дней.",
            ),
        );
        share(result, location.origin + "/#" + code);
      } catch (e) {
        if (replacing)
          node(
            "small",
            result,
            t(
              "Replacement not confirmed. Revoke open invites before sharing.",
              "Замена не подтверждена. Отзови открытые приглашения перед отправкой.",
            ),
          );
        throw e;
      } finally {
        issue.disabled =
          revoke.disabled =
          role.disabled =
          address.disabled =
            false;
      }
    }
  }
  node("h2", family, t("People on the calendar", "Участники событий"));
  node(
    "small",
    family,
    t(
      "Names for plans and filters. Adding a name doesn’t grant access.",
      "Имена для планов и фильтров. Добавление имени не даёт доступ.",
    ),
  );
  const chips = node("div", family, "", "participants");
  const avatar = familyAvatars(details.people);
  for (const name of details.people) {
    const chip = node("span", chips);
    chip.append(avatar(name));
    node("span", chip, name);
  }
  if (admin) {
    const add = node("form", family, "", "row");
    const name = input(add, t("Name", "Имя"));
    submit(add, t("Add", "Добавить"), async () => {
      if(session)await session.change("people",name.value.trim());
      else await request(api + "/people", { name: name.value.trim() });
      location.reload();
    });
  }
  node("h2", preferences, t("My preferences", "Мои настройки"));
  const prefs = node("form", preferences);
  const locale = select(
    prefs,
    t("Language", "Язык"),
    { en: "English", ru: "Русский" },
    lang,
  );
  const zone = select(
    prefs,
    t("Show time in", "Показывать время"),
    {
      auto:
        t("On this device", "Как на устройстве") +
        " · " +
        city(deviceCity(), lang),
      ...cityOptions(lang, me.prefs.zone),
    },
    me.prefs.zone || "auto",
  );
  node(
    "small",
    prefs,
    t(
      "When travelling, use device time to see your local time alongside the event city. Dates stay as planned.",
      "В поездках выберите «Как на устройстве». Рядом со временем в городе события появится местное. Даты планов сохранятся.",
    ),
  );
  const row = node("div", prefs, "", "row");
  const view = select(
    row,
    t("Default view", "Вид"),
    { 0: t("Year", "Плакат"), 1: t("Seasons", "Сезоны") },
    String(me.prefs.view || 0),
  );
  const day = select(
    row,
    t("Week starts", "Начало недели"),
    { 1: t("Monday", "Понедельник"), 0: t("Sunday", "Воскресенье") },
    String(me.prefs.firstDay ?? 1),
  );
  const status = node("small", prefs);
  status.setAttribute("role", "status");
  let saved = Array.from(prefs.querySelectorAll("select"), (el) => el.value);
  prefs.onsubmit = (e) => e.preventDefault();
  prefs.onchange = (event) => {
    const values = Array.from(
      prefs.querySelectorAll("select"),
      (el) => el.value,
    );
    const data = {
      lang: locale.value,
      zone: zone.value,
      view: +view.value,
      firstDay: +day.value,
    };
    saveFailed = false;
    status.setAttribute("role", "status");
    status.textContent = t("Saving…", "Сохраняем…");
    const task = saves.then(async () => {
      try {
        await request("/preferences", data);
        saved = values;
        refresh = true;
        localStorage.lang = data.lang;
        if (task === saves) status.textContent = t("Saved", "Сохранено");
      } catch {
        if (task !== saves) return;
        saveFailed = true;
        prefs.querySelectorAll("select").forEach((el, i) => {
          el.value = saved[i];
        });
        status.textContent = t(
          "Couldn’t save. Previous settings restored.",
          "Не удалось сохранить. Вернули прежние настройки.",
        );
        status.setAttribute("role", "alert");
      }
    });
    saves = task;
  };
  if (matchMedia("(max-width:700px)").matches && !matchMedia("(display-mode: standalone)").matches) {
    const install = node("details", preferences);
    node("summary", install, t("Add to Home Screen", "На экран «Домой»"));
    node("small", install, t("In Safari, tap Share → Add to Home Screen. In Chrome on Android, open ⋮ → Add to Home screen. You may need to confirm this device again.", "В Safari нажмите «Поделиться» → «На экран Домой». В Chrome на Android откройте ⋮ → «Добавить на главный экран». При первом запуске может понадобиться повторное подтверждение."));
  }
  const calendars = node("details", bottom);
  node("summary", calendars, t("Calendars", "Календари"));
  for (const fam of me.families)
    button(calendars, (fam.id === f.id ? "✓ " : "") + fam.name, () =>
      enter(fam.id),
    );
  button(calendars, t("＋ New family", "＋ Создать семью"), () => create(me));
  if (details.files) {
    const files = node("details", bottom);
    node("summary", files, t("Shared files", "Файлы семьи"));
    const list = node("div", files);
    async function loadFiles() {
      const entries = await request<{ name: string; id: string }[]>(
        api + "/files",
      );
      list.replaceChildren();
      if (!entries.length)
        node("small", list, t("No shared files yet", "Пока нет файлов"));
      for (const entry of entries) {
        const row = node("div", list, "", "row");
        const link = node("a", row, entry.name);
        link.href = "/api" + api + "/files/" + entry.id;
        link.download = entry.name;
        if (f.role !== "viewer")
          button(
            row,
            "×",
            async () => {
              if (confirm(t("Delete this file?", "Удалить файл?"))) {
                await request(api + "/files/" + entry.id, {}, "DELETE");
                await loadFiles();
              }
            },
            "danger",
          ).title = t("Delete", "Удалить");
      }
    }
    files.ontoggle = () => {
      if (files.open) loadFiles().catch(handle);
    };
    if (f.role !== "viewer") {
      const picker = input(
        files,
        t("Photo or PDF, up to 5 MB", "Фото или PDF до 5 МБ"),
        "file",
      );
      picker.accept = "image/jpeg,image/png,image/webp,application/pdf";
      button(files, t("Upload", "Загрузить"), async () => {
        const file = picker.files?.[0];
        if (!file || file.size > 5 * 1024 * 1024)
          throw Error(t("Select a file under 5 MB", "Выбери файл до 5 МБ"));
        const response = await fetch(
          "/api" + api + "/files?name=" + encodeURIComponent(file.name),
          { method: "POST", body: file },
        );
        if (!response.ok) throw Error(t("Upload failed", "Ошибка загрузки"));
        picker.value = "";
        await loadFiles();
      });
    }
  }
  security.manage(bottom,f,me,details,session);
  const tools = node("details", bottom);
  node("summary", tools, t("Data and API keys", "Данные и ключи API"));
  node("small", tools, "ID · " + f.id);
  if (owner) {
    const link = node("a", tools, t("Download data", "Скачать данные"));
    if(session){
      link.href="#";
      link.onclick=e=>{e.preventDefault();security.exportData(session).catch(handle)};
    }else link.href = "/api" + api + "/export";
    link.download = "hourzo.json";
    node(
      "small",
      tools,
      t(
        "The downloaded file includes readable plans and history. Keep it private.",
        "В файле будут планы и история без шифрования. Храните его в защищённом месте.",
      ),
    );
  }
  const scope = select(tools, t("Key permissions", "Права ключа"), {
    read: t("Read", "Чтение"),
    ...(f.role === "viewer"
      ? {}
      : { write: t("Read and write", "Чтение и запись") }),
  });
  const keyBox = node("div", tools);
  button(
    tools,
    t("Create key for 90 days", "Создать ключ на 90 дней"),
    async () => {
      const { key } = await request(api + "/key", { scope: scope.value });
      keyBox.replaceChildren();
      share(keyBox, key);
    },
  );
  button(tools, t("Revoke my keys", "Отозвать мои ключи"), async () => {
    await request(api + "/key", {}, "DELETE");
    keyBox.replaceChildren();
  });
  if (owner)
    button(
      tools,
      t("Delete family", "Удалить семью"),
      async () => {
        if (
          prompt(
            t(
              "All family plans will be lost. Type the calendar name to delete.",
              "Все планы семьи будут удалены. Введи имя календаря для удаления.",
            ),
          ) === f.name
        ) {
          await request(api, {}, "DELETE");
          location.assign("/");
        }
      },
      "danger",
    );
  button(
    tools,
    t("Delete my account", "Удалить мой аккаунт"),
    async () => {
      if (
        confirm(
          t(
            "Delete your account? Delete calendars you own first.",
            "Удалить аккаунт? Сначала удали свои календари.",
          ),
        )
      ) {
        await request("/account", {}, "DELETE");
        location.assign("/");
      }
    },
    "danger",
  );
  button(bottom, t("Sign out", "Выйти"), logout, "quiet");
}
async function init() {
  document.documentElement.lang = lang;
  document.documentElement.dataset.theme = localStorage.getItem("hourzo.theme") || "auto";
  const me = await request<Me>("/me");
  if (!me) return login();
  lang = me.prefs.lang || lang;
  document.documentElement.lang = lang;
  if (sessionStorage.invite) {
    screen(t("Invitation to Hourzo", "Приглашение в Hourzo"));
    node("p", root, me.email);
    node(
      "small",
      root,
      t(
        "Use the Google account this invitation was created for.",
        "Войди с той почтой Google, для которой создали ссылку.",
      ),
    );
    button(
      root,
      t("Switch account", "Сменить аккаунт"),
      async () => {
        await request("/auth/sign-out", {});
        localStorage.removeItem("family");
        location.assign("/");
      },
      "quiet",
    );
    button(
      root,
      t("Join family", "Присоединиться"),
      async () => {
        const f = await request("/join", { code: sessionStorage.invite });
        sessionStorage.removeItem("invite");
        enter(f.id);
      },
      "primary",
    );
    button(root, t("Cancel", "Отмена"), () => {
      sessionStorage.removeItem("invite");
      location.assign("/");
    });
    return;
  }
  addEventListener("pageshow", (e) => {
    if (e.persisted) location.reload();
  });
  const [pairFamily, qr] = (sessionStorage.getItem("hourzoPair") || "").split(".");
  if(pairFamily){
    if(!me.families.some(item=>item.id===pairFamily)){
      screen(t("Use your calendar account","Войдите в аккаунт календаря"));
      node("p",root,me.email);
      node("small",root,t("This account has no access. Sign in with the Google account you use for this calendar or accept your invitation first.","У этого аккаунта нет доступа. Выберите Google-аккаунт календаря или сначала примите приглашение."));
      button(root,t("Switch account","Сменить аккаунт"),logout,"primary");
      button(root,t("Cancel","Отмена"),()=>{sessionStorage.removeItem("hourzoPair");location.assign("/")});
      return;
    }
    localStorage.family=pairFamily;
  }
  const f =
    me.families.find((x) => x.id === localStorage.family) || me.families[0];
  if (!f) {
    create(me);
    button(
      root,
      t("Delete my account", "Удалить мой аккаунт"),
      async () => {
        if (confirm(t("Delete your account?", "Удалить аккаунт?"))) {
          await request("/account", {}, "DELETE");
          location.assign("/");
        }
      },
      "quiet",
    );
    return;
  }
  const api = "/families/" + f.id;
  const details = await request<Details>(api);
  if(!details.active&&f.role==="owner"&&f.name===setupName)return create(me,f);
  if(details.active){
    session=await security.unlock(f,me,details,qr);
    if(!session)return;
  }
  sessionStorage.removeItem("hourzoPair");
  if (query.has("settings")) {
    window.onkeydown = (e) => {
      if (e.key === "Escape" && !e.isComposing) closeSettings();
    };
    return settings(me, f, details);
  }
  restoreYear(me.id, f.id);
  const viewer = f.role === "viewer";
  Object.assign(globalThis, {
    planimo: {
      viewKey: "hourzo.mobile." + me.id + "." + f.id,
      api: "/api" + api + "/",
      transport:session?.transport,
      actor: me.name,
      uid: me.id,
      ideas:session?.ideas,
      snapshots:session?.snapshots,
      draft:session?.draft,
      people: details.people,
      prefs: me.prefs,
      viewer,
    },
  });
  const css = node("link", document.head);
  css.rel = "stylesheet";
  const [html] = await Promise.all([
    fetch("/" + lang + ".html").then((r) => r.text()),
    new Promise((resolve, reject) => {
      css.onload = resolve;
      css.onerror = reject;
      css.href = "/calendar.css";
    }),
  ]);
  document.body.className = viewer ? "viewer" : "";
  document.body.innerHTML = html;
  // Isolate the settings forms from the calendar's global form and grid styles.
  const host = node("div", document.body);
  const shadow = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  const sheet = document.querySelector<HTMLLinkElement>(
    'link[href="/app.css"]',
  )!.sheet!;
  style.textContent = Array.from(sheet.cssRules, (r) => r.cssText).join("\n");
  const dialog = document.createElement("dialog");
  settingsDialog = dialog;
  dialog.className = "settings-dialog";
  dialog.setAttribute("aria-label", t("Family settings", "Семья и настройки"));
  shadow.append(style, dialog);
  dialog.append(root);
  bindDialog(dialog, closeSettings);
  dialog.onclose = () => {
    if (!dialog.open) root.replaceChildren();
  };
  const account = () => {
    document.querySelector<HTMLElement>("#options")!.hidden = true;
    settings(me, f, details);
    dialog.showModal();
    dialog.scrollTop = 0;
  };
  document.querySelector<HTMLElement>("#account")!.onclick = account;
  const logo = document.querySelector("h1")!;
  logo.textContent = "Hourzo";

  const link = node("button", document.querySelector(".brand")!, "", "profile");
  link.title = t("Family settings", "Семья и настройки");
  link.setAttribute("aria-haspopup", "dialog");
  link.innerHTML =
    '<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M10 2h4l.7 2.7 1.6.7 2.4-1.4 2.8 2.8-1.4 2.4.7 1.6 2.2.6v3.2l-2.5.7-.7 1.5 1.2 2.1-2.6 2.6-2.3-1.3-1.5.6-.6 2.2h-4l-.6-2.2-1.5-.6-2.3 1.3L3 18.9l1.2-2.1-.7-1.5-2.5-.7v-3.2l2.2-.6.7-1.6-1.4-2.4L5.3 4l2.4 1.4 1.6-.7Z"/><circle cx="12" cy="12.5" r="3.6"/></svg>';
  link.setAttribute("aria-label", t("Family settings", "Семья и настройки"));
  link.onclick = account;
  if(f.role==="owner"||f.role==="admin")joinNotices(api,account,dialog);
  const more = document.querySelector<HTMLButtonElement>("#more")!;
  more.disabled = true;
  await import("/" + lang + ".js");
  more.disabled = false;
  if (session) {
    const wishes = session.wishes;
    const nav = document.querySelector("header nav")!;
    const label = t("Wishes", "Желания");
    const launch = node("button", nav as HTMLElement, label);
    launch.id = "wishes";
    const options = document.querySelector<HTMLElement>("#options")!;
    if (!viewer) {
      const planner = node("button", options, t("Personal planner", "Ежедневник"));
      planner.id = "planner";
      document.querySelector("#ideas")!.before(planner);
      planner.onclick = async () => {
        options.hidden = true;
        planner.disabled = true;
        try {
          const { openPlanner } = await import("./planner.js");
          await openPlanner(wishes, lang);
        } catch {
          alert(t("Cannot open your personal planner. Check device access.", "Не удалось открыть ежедневник. Проверьте доступ устройства к личным данным."));
        } finally { planner.disabled = false; }
      };
    }
    const shortcut = node("button", options, label);
    shortcut.id = "wishShortcut";
    document.querySelector("#ideas")!.before(shortcut);
    const module = import("./wishes.js");
    let leave: (() => void) | undefined;
    let pending = false;
    const route = () => new URL(location.href).searchParams.get("view") === "wishes";
    function setRoute(active: boolean, push = false) {
      const url = new URL(location.href);
      if (active) url.searchParams.set("view","wishes");
      else url.searchParams.delete("view");
      if (push) history.pushState(history.state, "", url);
      else history.replaceState(history.state, "", url);
    }
    const openWishes = async (eventId?: string, fromHistory = false) => {
      if (leave || pending) return;
      options.hidden = true;
      pending = true;
      try {
        const board = await module;
        if (!eventId && !fromHistory) setRoute(true, true);
        const onExit = () => {
          leave = undefined;
          if (!eventId && route()) setRoute(false);
          launch.removeAttribute("aria-current");
        };
        if (!eventId) launch.setAttribute("aria-current", "page");
        leave = board.openWishes(wishes, me.id, details.members, viewer, t,
          Number(document.querySelector<HTMLSelectElement>("#year")!.value),eventId,
          onExit);
      } catch {
        alert(t("Could not load wishes. Try again.", "Не удалось открыть желания. Попробуйте ещё раз."));
      } finally { pending = false; }
    };
    nav.querySelectorAll("button:not(#wishes)").forEach(button =>
      button.addEventListener("click", () => leave?.(), true));
    launch.onclick = shortcut.onclick = () => openWishes();
    window.addEventListener("popstate", () => route() ? openWishes(undefined, true) : leave?.());
    Object.assign(Reflect.get(globalThis, "planimo"), {openWishes});
    module.then(board => board.prepareWishes(wishes));
    if (route()) await openWishes(undefined, true);
  }
}
init().catch(handle);
export {};
