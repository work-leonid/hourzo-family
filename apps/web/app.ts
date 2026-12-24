import { familyAvatars } from "../../shared/avatars.js";
import { installClearance } from "./clearance.js";
import {securityUI} from "./security.js";
import { offlineIdentity, offlineEnabled, rememberOffline, forgetOffline, prepareShell } from "./offline.js";
import { restoreOffline, warmSession } from "./trusted.js";
import { pushClient, signOutAlerts } from "./push-client.js";
import { node, select, calendarPreferences, mountSettings, settingsChoices } from "./calendar-settings.ts";
type Role = "owner" | "admin" | "member" | "viewer";
type Family = { name: string; id: string; role: Role };
type Prefs = {
  lang?: "ru" | "en";
  view?: number;
  zone?: string;
  firstDay?: number;
  currency?: string;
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
const startOnDay = !location.search && (!location.hash || /^#completed=[a-f0-9]{32}$/.test(location.hash));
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
  const signedOut = res.ok && (path === "/auth/sign-out" ||
    (path === "/account" && method === "DELETE"));
  if (signedOut || res.status === 401 ||
      (res.status === 403 && path.startsWith("/families/"))) forgetOffline();
  if (signedOut) await signOutAlerts().catch(() => {});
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
function restoreYear(userId: string, familyId: string, selected?: number) {
  const key = "hourzo.year." + userId + "." + familyId;
  const url = new URL(location.href);
  const year = selected ? String(selected) : url.searchParams.get("year");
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
        const callback = new URL("/", location.origin);
        const year = query.get("year");
        if (validYear(year)) callback.searchParams.set("year", year);
        const launch = query.get("open");
        if (launch === "task" || launch === "inbox") callback.searchParams.set("open", launch);
        const { url } = await request("/auth/sign-in/social", {
          provider: service.toLowerCase(),
          callbackURL: callback.href,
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
  if (offlineIdentity()?.family !== id) forgetOffline();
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
  const { zone, view, day, currency } = calendarPreferences(prefs, me.prefs, lang, t);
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
      currency: currency.value,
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
          el.dispatchEvent(new Event("refresh-choice"));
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
  const active = session;
  if (active && "serviceWorker" in navigator && "locks" in navigator && "caches" in window) {
    const box = node("details", preferences);
    node("summary", box, t("Offline access", "Доступ без интернета"));
    node("small", box, t(
      "Anyone using this browser can open the calendar, tasks and notes for 7 days after your last online visit. Use only on your own device.",
      "Любой, кто пользуется этим браузером, сможет открыть календарь, задачи и заметки в течение 7 дней после последнего входа онлайн. Включайте только на личном устройстве.",
    ));
    const label = () => offlineEnabled(active.device) ? t("Disable offline access","Отключить доступ") : t("Enable offline access","Включить доступ");
    const toggle = button(box, label(), async () => {
      if (offlineEnabled(active.device)) forgetOffline();
      else {
        try {
          await prepareShell();
          await rememberOffline(active,me,f,details);
          await active.resume();
          if (!offlineEnabled(active.device)) throw Error();
        } catch {
          forgetOffline();
          state.textContent=t("Could not save. Check your connection.","Не удалось сохранить. Проверьте подключение.");
          return;
        }
      }
      state.textContent="";
      toggle.textContent=label();
    });
    const state=node("small",box);
    state.setAttribute("role","status");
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
  let offline: Awaited<ReturnType<typeof restoreOffline>> | undefined;
  let me: Me;
  try {
    me = await request<Me>("/me");
  } catch (error) {
    const identity = offlineIdentity();
    if (!(error instanceof TypeError) || !identity || sessionStorage.invite || sessionStorage.hourzoPair)
      throw Error(t("Connect to the internet to sign in.","Для входа подключитесь к интернету."));
    offline = await restoreOffline(identity);
    me = offline.me;
  }
  if (!me) { forgetOffline(); return login(); }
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
  const identity = offlineIdentity();
  if (identity && (identity.uid!==me.id || identity.family!==f?.id)) forgetOffline();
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
  // Fetch public assets while checking membership and unlocking the calendar.
  if (!query.has("settings") && (lang === "ru" || lang === "en")) {
    const script = node("link", document.head);
    script.rel = "modulepreload";
    script.href = "/" + lang + ".js";
    const style = node("link", document.head);
    style.rel = "preload";
    style.as = "style";
    style.href = "/calendar.css";
  }
  const warming = startOnDay && !offline && !qr
    ? warmSession(f,me).catch(() => undefined) : undefined;
  const detailsRequest = offline?.details ?? request<Details>(api);
  const fragment = !offline && query.has("settings") ? null :
    fetch("/" + lang + ".html").then(r => r.text()).catch(() => null);
  const details: Details = await detailsRequest;
  if(!details.active&&f.role==="owner"&&f.name===setupName)return create(me,f);
  const warm = details.active ? await warming : undefined;
  if(details.active){
    session=offline?.session ?? await security.unlock(f,me,details,qr,warm);
    if (!offline && session && offlineEnabled(session.device)) {
      await rememberOffline(session,me,f,details).catch(()=>{});
      prepareShell().catch(()=>{});
    }
    if(!session)return;
  }
  sessionStorage.removeItem("hourzoPair");
  if (!offline && query.has("settings")) {
    settingsChoices(root, document.body, t);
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
      needsWorkspace: !!session,
      transport:session?.transport,
      reminders: session ? pushClient(session,lang) : undefined,
      calendarYear: session?.calendarYear,
      rememberYear: (year: number) => restoreYear(me.id, f.id, year),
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
    fragment,
    new Promise((resolve, reject) => {
      css.onload = resolve;
      css.onerror = reject;
      css.href = "/calendar.css";
    }),
  ]);
  if (html === null) throw Error("Calendar unavailable");
  document.body.className = viewer ? "viewer" : "";
  document.body.innerHTML = html;
  const {dialog, account} = mountSettings(root, t, () => settings(me, f, details), closeSettings);
  settingsDialog = dialog;
  if(f.role==="owner"||f.role==="admin")joinNotices(api,account,dialog);
  const more = document.querySelector<HTMLButtonElement>("#more")!;
  more.disabled = true;
  await import("/" + lang + ".js");
  if (session) {
    const sync = node("div", document.body, "", "plannerSync");
    sync.setAttribute("role","status");
    let message = "";
    let otherYears: number[] = [];
    let resolveConflict: (()=>Promise<void>) | undefined;
    function showSync() {
      sync.textContent = message || (navigator.onLine ? "" : t("Offline","Без интернета"));
      if (otherYears.length) {
        sync.append(" " + t("Unsynced calendar changes. Open year", "Не все правки календаря сохранены. Откройте год"));
        for (const year of otherYears)
          button(sync, String(year), () => location.assign("/?year="+year));
      }
      const resolve = resolveConflict;
      if (resolve && navigator.onLine) button(sync,t("Use server version","Открыть серверную версию"),async()=>{
        if (!confirm(t("Discard this device’s unsynced changes to tasks and notes and reload?","Удалить несинхронизированные правки задач и заметок на этом устройстве и перезагрузить страницу?"))) return;
        try {
          await resolve();
          location.reload();
        } catch {
          alert(t("Could not switch. Reload and check your edits.","Не удалось переключиться. Обновите страницу и проверьте правки."));
        }
      });
    }
    addEventListener("hourzo-planner-sync", event => {
      const {state,useServer} = (event as CustomEvent).detail;
      resolveConflict = useServer;
      message = state==="conflict" ? t("Tasks and notes conflict. Local edits kept. Copy them before switching to the server version.","Конфликт при сохранении задач и заметок. Сохранена местная версия. Скопируйте правки перед переходом к серверной версии.") :
        state==="pending" ? t("Changes saved on this device. Waiting to sync.","Изменения сохранены на устройстве. Ждём синхронизации.") :
        state==="backup" ? t("Offline copy unavailable","Не удалось обновить копию на устройстве") : "";
      showSync();
    });
    addEventListener("offline",showSync);
    addEventListener("online",showSync);
    showSync();
    session.resumeCalendar?.((years: number[]) => {
      otherYears = years;
      showSync();
    });
    const ready = warm?.session === session ? warm?.planner : null;
    const initialPlanner = session.resume
      ? await session.resume(ready).catch((error: {status?:number}) => {
          if (error.status === 401 || error.status === 403) throw error;
          return null;
        })
      : await ready;
    const { workspaceNav } = await import("./workspace-nav.js");
    await workspaceNav({ startOnDay, store: session.wishes, initialPlanner, uid: me.id, members: details.members, viewer, lang });
  }
  more.disabled = false;
}
init().catch(handle);
export {};
