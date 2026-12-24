import { pairQR } from "./pair-qr.js";
import { trusted } from "./trusted.js";
import { pairingCode } from "../../packages/private/device.js";

function download(data, name) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([data], { type: "application/json" }),
  );
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}
export function securityUI({
  node,
  button,
  t,
  request,
  screen,
  root,
  logout,
  handle,
  enter,
}) {
  const fileInput = (parent, label, run) => {
    const input = node("input", node("label", parent, label));
    input.type = "file";
    input.accept = ".json";
    input.onchange = async () => {
      const file = input.files[0];
      if (!file) return;
      input.disabled = true;
      try {
        if (file.size > 8192) throw Error();
        await run(await file.text());
      } catch {
        input.disabled = false;
        input.value = "";
        handle(
          Error(
            t(
              "Check the recovery file and connection, then try again.",
              "Проверьте файл восстановления и соединение. Попробуйте ещё раз.",
            ),
          ),
        );
      }
    };
  };
  function backup(parent, session, apply) {
    button(
      parent,
      t("Save recovery file", "Сохранить файл восстановления"),
      async () => {
        const backup = await session.prepare();
        download(
          backup,
          "Hourzo-recovery-" + session.device.family.slice(0, 8) + ".json",
        );
        const area = node("div", parent);
        node(
          "small",
          area,
          t(
            "Keep it somewhere safe, separate from your phone. Select the saved file to verify it on this device. It stays here.",
            "Сохраните файл отдельно от телефона. Выберите его для проверки на этом устройстве. Файл останется у вас.",
          ),
        );
        fileInput(
          area,
          t("Verify saved file", "Проверить сохранённый файл"),
          async (text) => {
            if (
              (await session.file(text)).info.id !==
              (await session.file(backup)).info.id
            )
              throw Error();
            await apply(text);
          },
        );
      },
    );
  }
  async function setup(parent, f, me, done, existing = true) {
    const session = await trusted(f, me);
    node(
      "small",
      parent,
      t(
        "Only approved devices can read plans. Keep a recovery file in case you lose every device. Hourzo cannot reset it.",
        "Планы читают только одобренные устройства. На случай потери всех устройств сохраните файл восстановления. Hourzo не сможет выдать его заново.",
      ),
    );
    async function enable(file, mac) {
      const raw = await request("/families/" + f.id + "/export");
      if (!existing) {
        raw.people = f.people;
        raw.family = f.name;
      }
      await session.activate(raw, file, mac);
      done();
    }
    backup(parent, session, (file) => enable(file));
    if (existing) {
      const mac = node("details", parent);
      node(
        "summary",
        mac,
        t("Set up with Codex on Mac", "Настроить через Codex на Mac"),
      );
      node(
        "small",
        mac,
        t(
          "Run this in the project on your own Mac. Paste only its public pairing data, never a recovery file.",
          "Выполните команду в проекте на своём Mac. Вставьте только публичные данные подключения. Никогда не вставляйте файл восстановления.",
        ),
      );
      node("code", mac, "node packages/cli/connect.mjs " + f.id + " " + me.id);
      const field = node("input", mac);
      field.placeholder = t("Public pairing data", "Данные подключения");
      field.autocomplete = "off";
      button(
        mac,
        t("Connect Mac and encrypt", "Подключить Mac и зашифровать"),
        async () => {
          const text = field.value.trim();
          const data = JSON.parse(text.startsWith("{") ? text : atob(text));
          if (
            data.family !== f.id ||
            data.uid !== me.id ||
            data.codex.kind !== "codex" ||
            data.recovery.kind !== "recovery"
          )
            throw Error(t("Wrong calendar", "Другой календарь"));
          const codes = await Promise.all(
            [data.codex, data.recovery].map((d) => pairingCode(f.id, d)),
          );
          if (
            !confirm(
              t(
                "Only continue if both codes match your Mac. Codex will be able to read and edit plans.",
                "Сверьте оба кода с вашим Mac. Codex получит доступ к чтению и изменению планов.",
              ) +
                "\n" +
                codes.join("\n"),
            )
          )
            return;
          await request("/families/" + f.id + "/mac", { digest: data.digest });
          await enable(null, data);
        },
      );
    }
  }
  async function unlock(f, me, details, qr, warm) {
    const session = warm?.session ?? await trusted(f, me);
    try {
      const doc = await (warm?.document ?? session.load());
      f.name = doc.name;
      details.people = doc.people;
      return session;
    } catch (e) {
      if (e.status !== 403) throw e;
    }
    const owner = f.role === "owner";
    const host = details.members.find((m) => m.role === "owner")?.name;
    screen(
      qr
        ? t("Check the code", "Сверьте код")
        : owner
          ? t("Connect this browser", "Подключите браузер")
          : t("One last step", "Остался один шаг"),
    );
    root.classList.add("pairing");
    if (owner && !qr)
      node(
        "p",
        root,
        t(
          "Each browser needs its own approval, even on the same computer.",
          "Даже на одном компьютере каждый браузер нужно подключить отдельно.",
        ),
        "pair-note",
      );
    const steps = node("ol", root, "", "pair-steps");
    if (qr) {
      node(
        "li",
        steps,
        t(
          "Compare the code below with the one on the screen that showed the QR code.",
          "Сравните код ниже с кодом на экране, где вы открыли QR.",
        ),
      );
      node(
        "li",
        steps,
        t(
          "If they match, confirm on that screen. If the QR expired, enter this code there manually.",
          "Если коды совпадают, подтвердите подключение на том экране. Если QR устарел, введите там этот код вручную.",
        ),
      );
    } else if (owner) {
      node(
        "li",
        steps,
        t(
          "Open Hourzo in a browser where you can already see your plans.",
          "Откройте Hourzo в браузере, где уже видны ваши планы.",
        ),
      );
      const step = node("li", steps, t("There, go to ", "Там выберите "));
      node(
        "b",
        step,
        t("Settings → Connect a device", "Настройки → Подключить устройство"),
      );
      step.append(t(" and enter this code.", " и введите этот код."));
    } else {
      node(
        "li",
        steps,
        host
          ? t(
              "Show this code to the calendar owner, " + host + ".",
              "Покажите код владельцу календаря (" + host + ").",
            )
          : t(
              "Show this code to the calendar owner.",
              "Покажите код владельцу календаря.",
            ),
      );
      node(
        "li",
        steps,
        t(
          "Ask them to enter it in Hourzo under ",
          "Попросите ввести его в Hourzo в разделе ",
        ),
      );
      node(
        "b",
        steps.lastElementChild,
        t("Settings → Connect a device", "Настройки → Подключить устройство"),
      );
    }
    const box = node("div", root, "", "pair-box");
    const code = node("strong", box, "", "pair-code");
    const timer = node("span", box, "", "pair-time");
    const copyLabel = t("Copy code", "Скопировать код");
    const copy = button(
      box,
      copyLabel,
      async () => {
        try {
          await navigator.clipboard.writeText(code.textContent);
          copy.textContent = t("Copied ✓", "Скопировано ✓");
          setTimeout(() => (copy.textContent = copyLabel), 2200);
        } catch {
          const range = document.createRange();
          range.selectNodeContents(code);
          const selection = window.getSelection();
          selection.removeAllRanges();
          selection.addRange(range);
          copy.textContent = t(
            "Copy the selected code",
            "Скопируйте выделенный код",
          );
        }
      },
      "primary",
    );
    const status = node("div", root, "", "pair-status");
    status.setAttribute("role", "status");
    const waiting = t(
      "Leave this page open. Your calendar will open automatically after approval.",
      "Оставьте страницу открытой. После подтверждения календарь откроется сам.",
    );
    let until = 0,
      busy = false,
      last = 0;
    const renew = button(
      box,
      t("Request again", "Запросить ещё раз"),
      start,
      "primary",
    );
    function tick(event) {
      if (!box.isConnected) {
        clearInterval(interval);
        document.removeEventListener("visibilitychange", tick);
        return;
      }
      const seconds = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      if (seconds) {
        timer.textContent =
          t("Time left ", "Осталось ") +
          Math.floor(seconds / 60) +
          ":" +
          String(seconds % 60).padStart(2, "0");
      } else if (until && renew.hidden) {
        timer.textContent = t("Request expired", "Время истекло");
        status.textContent = t(
          "Request again to give yourself another 15 minutes.",
          "Повторите запрос, чтобы снова получить 15 минут на подтверждение.",
        );
        root.classList.remove("pair-active");
        code.hidden = copy.hidden = true;
        renew.hidden = false;
      }
      if (
        until &&
        !busy &&
        !document.hidden &&
        (event?.type === "visibilitychange" ||
          (Date.now() - last >= 5000 && Date.now() < until + 10000))
      )
        check();
    }
    async function check() {
      busy = true;
      last = Date.now();
      try {
        await session.load();
        clearInterval(interval);
        location.reload();
      } catch (e) {
        if (until > Date.now()) {
          const message =
            e.status === 403
              ? waiting
              : t(
                  "Connection interrupted. Retrying…",
                  "Связь прервалась. Пробуем снова…",
                );
          if (status.textContent !== message) status.textContent = message;
        }
      } finally {
        busy = false;
      }
    }
    async function start() {
      until = 0;
      renew.hidden = copy.hidden = code.hidden = true;
      timer.textContent = t("Requesting code…", "Получаем код…");
      const sent = Date.now();
      try {
        code.textContent = await session.request(qr);
        until = sent + 900000;
        last = Date.now();
        status.textContent = waiting;
        root.classList.add("pair-active");
        code.hidden = copy.hidden = false;
        tick();
      } catch {
        until = 0;
        timer.textContent = t(
          "Couldn’t request a code",
          "Не удалось получить код",
        );
        status.textContent = t(
          "Check your connection and try again.",
          "Проверьте соединение и повторите запрос.",
        );
        renew.hidden = false;
      }
    }
    const interval = setInterval(tick, 1000);
    document.addEventListener("visibilitychange", tick);
    await start();
    function promptForCodex(parent, text, label) {
      const message = node("p", parent, text, "pair-prompt");
      const action = button(
        parent,
        label,
        async () => {
          try {
            await navigator.clipboard.writeText(message.textContent);
            action.textContent = t("Copied ✓", "Скопировано ✓");
            setTimeout(() => (action.textContent = label), 2200);
          } catch {
            const range = document.createRange();
            range.selectNodeContents(message);
            const selection = window.getSelection();
            selection.removeAllRanges();
            selection.addRange(range);
            action.textContent = t(
              "Copy the selected text",
              "Скопируйте выделенный текст",
            );
          }
        },
        "pair-copy",
      );
    }
    if (owner && !qr) {
      const helper = node("details", root, "", "pair-help pair-codex");
      node(
        "summary",
        helper,
        t("Started in Codex on your Mac?", "Начали в Codex на Mac?"),
      );
      node(
        "small",
        helper,
        t(
          "If your calendar opens in the Codex browser, paste this request into your Hourzo chat there.",
          "Если календарь открывается в браузере Codex, вставьте этот запрос в чат проекта Hourzo на Mac.",
        ),
      );
      promptForCodex(
        helper,
        t(
          "Connect my browser to Hourzo using code " +
            session.code +
            " in the trusted Codex browser. Check that the request is for my own account. Keep the emergency key in Keychain.",
          "Подключи мой браузер к Hourzo по коду " +
            session.code +
            " через доверенный браузер Codex. Проверь, что запрос от моего аккаунта. Оставь аварийный ключ в Связке ключей.",
        ),
        t("Copy request for Codex", "Скопировать запрос для Codex"),
      );
    }
    const kit = node("details", root, "", "pair-help");
    node(
      "summary",
      kit,
      owner
        ? t("Lost access to all browsers?", "Нет доступа ни к одному браузеру?")
        : t("Owner unavailable?", "Владелец не на связи?"),
    );
    node(
      "small",
      kit,
      t(
        "A family member set up as a recovery contact can also enter your code. Only share it with someone you trust.",
        "Код также может ввести член семьи, которому заранее доверили восстановление доступа. Показывайте его только тому, кому доверяете.",
      ),
    );
    if (!owner && f.role !== "viewer")
      node(
        "small",
        kit,
        t(
          "If your plans are already visible in another browser, you can enter the code there yourself.",
          "Если в другом браузере ваши планы уже видны, введите код там самостоятельно.",
        ),
      );
    if (owner) {
      fileInput(
        kit,
        t("Use recovery file", "Выбрать файл восстановления"),
        async (text) => {
          await session.restore(text);
          location.reload();
        },
      );
      const mac = node("details", kit);
      node(
        "summary",
        mac,
        t("Recover from Mac Keychain", "Восстановить из Связки ключей Mac"),
      );
      node(
        "small",
        mac,
        t(
          "Paste this into Codex on the Mac where you saved the key. Select the file above, then delete it from Downloads after signing in.",
          "Вставьте запрос в Codex на Mac, где сохранён ключ. Выберите полученный файл выше. После входа удалите его из «Загрузок».",
        ),
      );
      promptForCodex(
        mac,
        t(
          "Export the Hourzo emergency key for calendar " +
            f.id +
            " from this Mac’s Keychain into a private file in Downloads. Tell me only the file name. Never show the key in chat.",
          "Выгрузи аварийный ключ Hourzo для календаря " +
            f.id +
            " из Связки ключей этого Mac в файл в «Загрузках» с доступом только для меня. Сообщи только имя файла. Не показывай ключ в чате.",
        ),
        t("Copy recovery request", "Скопировать запрос на восстановление"),
      );
    }
    const footer = node("div", root, "", "pair-footer");
    node("small", footer, me.email);
    button(footer, t("Sign out", "Выйти"), logout, "quiet");
    for (const other of me.families)
      if (other.id !== f.id) button(root, other.name, () => enter(other.id));
  }
  function deviceNames() {
    return {
      browser: t("Browser", "Браузер"),
      phone: t("Phone", "Телефон"),
      codex: "Codex",
      recovery: t("Emergency key", "Аварийный ключ"),
    };
  }
  function pairing(parent, f, session) {
    if (f.role !== "viewer") {
      const panel = node("details", parent, "", "pair-input");
      node("summary", panel, t("Connect a device", "Подключить устройство"));
      pairQR({ panel, session, f, node, button, t, request });
      node(
        "small",
        panel,
        t(
          "Enter the code shown on the new device. Confirm only if you recognise the person and device.",
          "Введите код с экрана нового устройства. Подтверждайте подключение, только если знаете, кто его запросил.",
        ),
      );
      const row = node("div", panel, "", "row");
      const hint = node("small", panel);
      hint.setAttribute("role", "alert");
      const kind = deviceNames();
      const code = node("input", row);
      code.placeholder = t("Code on new device", "Код с нового устройства");
      code.autocomplete = "off";
      code.maxLength = 24;
      code.spellcheck = false;
      code.setAttribute("aria-label", code.placeholder);

      const connect = button(
        row,
        t("Connect", "Подключить"),
        async () => {
          hint.textContent = "";
          const pending = await session.call({ op: "requests" });
          for (const d of pending) {
            if (
              (await pairingCode(f.id, d)) !==
              code.value
                .toUpperCase()
                .replace(/[–—\s-]/g, "")
                .replace(/^(.{4})(.{4})(.{4})$/, "$1-$2-$3")
            )
              continue;
            const fresh = await request("/families/" + f.id);
            const member = fresh.members.find((m) => m.userId === d.uid);
            if (!member)
              throw Error(t("Reopen settings", "Откройте настройки заново"));
            if (
              confirm(
                member.name +
                  " · " +
                  kind[d.kind] +
                  "\n" +
                  t(
                    "Give this device access to all plans and history?",
                    "Разрешить этому устройству читать все планы и историю?",
                  ),
              )
            ) {
              await session.change("approve", d);
              location.reload();
            }
            return;
          }
          hint.textContent = t(
            "Check the code. If it expired, request it again on the new device.",
            "Проверьте код. Если время истекло, повторите запрос на новом устройстве.",
          );
        },
        "primary",
      );
      code.onkeydown = (e) => {
        if (e.key === "Enter") connect.click();
      };
    }
  }
  async function manage(parent, f, me, details, session) {
    const section = node("details", parent, "", "security");
    node("summary", section, t("Security", "Безопасность"));
    const owner = f.role === "owner";
    const area = node("div", section);
    section.ontoggle = async () => {
      if (!section.open) return;
      area.replaceChildren();
      try {
        if (!session) {
          if (owner) await setup(area, f, me, () => location.reload());
          else
            node(
              "small",
              area,
              t(
                "Ask your calendar owner to turn on end-to-end encryption.",
                "Включить сквозное шифрование может владелец календаря.",
              ),
            );
          return;
        }
        const doc = await session.load();
        node(
          "h2",
          area,
          t("End-to-end encryption is on", "Сквозное шифрование включено"),
        );
        const logins = node("details", area);
        node(
          "summary",
          logins,
          t("Recent sign-ins · my account", "Последние входы · мой аккаунт"),
        );
        logins.ontoggle = async () => {
          if (!logins.open || logins.childElementCount > 1) return;
          try {
            const rows = await request("/me?section=logins");
            for (const row of rows)
              node(
                "small",
                logins,
                new Date(row.at).toLocaleString() +
                  (row.current ? t(" · This session", " · Текущий сеанс") : ""),
              );
            node(
              "small",
              logins,
              t(
                "Only retained sessions are listed.",
                "Здесь видны только сохранённые сеансы.",
              ),
            );
          } catch {
            node("small", logins, t("Unavailable", "Недоступно"));
          }
        };
        const names = new Map(details.members.map((m) => [m.userId, m.name]));
        const kind = deviceNames();
        if (f.role !== "viewer") {
          button(area, t("Connect a device", "Подключить устройство"), () => {
            const panel = root.querySelector(".pair-input");
            panel.open = true;
            panel.querySelector("input").focus();
          });
        }
        for (const d of doc.devices) {
          const here = d.id === session.device.info.id;
          const row = node("div", area, "", "row member");
          node(
            "span",
            row,
            (names.get(d.uid) || "—") +
              " · " +
              kind[d.kind] +
              (here ? t(" · This device", " · Это устройство") : ""),
          );
          if (
            !here &&
            d.kind !== "recovery" &&
            (owner || (d.uid === me.id && f.role !== "viewer"))
          ) {
            button(
              row,
              t("Disconnect", "Отключить"),
              async () => {
                if (
                  confirm(t("Remove device access?", "Отключить устройство?"))
                ) {
                  await session.change("remove", d.id);
                  location.reload();
                }
              },
              "quiet",
            );
          }
        }
        if (!owner && f.role !== "viewer") {
          const files = node("details", area);
          node("summary", files, t("My recovery file", "Мой файл восстановления"));
          node("small", files, t(
            "Use this file for your private wishes after a new device is approved. Verifying a new file replaces the old one.",
            "После подключения устройства этот файл вернёт ваши личные желания. Проверка нового файла заменит старый.",
          ));
          backup(files, session, async file => {
            await session.wishes.replaceRecovery(file, false);
            location.reload();
          });
        }
        if (owner) {
          node("h2", area, t("Family recovery", "Помощь близких"));
          node(
            "small",
            area,
            t(
              "A trusted editor can approve a new device for a family member after checking their code.",
              "Доверенный редактор сможет подтвердить новое устройство члена семьи по коду.",
            ),
          );
          for (const m of details.members.filter(
            (m) => m.userId !== me.id && m.role !== "viewer",
          )) {
            const row = node("div", area, "", "row");
            node("span", row, m.name);
            button(
              row,
              doc.guardians.includes(m.userId)
                ? t("Remove trust", "Отменить доверие")
                : t("Trust", "Доверять"),
              async () => {
                await session.change("guardian", m.userId);
                location.reload();
              },
              "quiet",
            );
          }
          if (doc.devices.some((d) => d.uid === me.id && d.kind === "codex")) {
            const renew = node("details", area);
            node(
              "summary",
              renew,
              t("Renew Codex access", "Продлить доступ Codex"),
            );
            node(
              "code",
              renew,
              "node packages/cli/connect.mjs " + f.id + " " + me.id + " renew",
            );
            const input = node("input", renew);
            input.placeholder = t("Public pairing data", "Данные подключения");
            input.autocomplete = "off";
            button(
              renew,
              t("Renew for 90 days", "Продлить на 90 дней"),
              async () => {
                const data = JSON.parse(atob(input.value.trim()));
                if (
                  data.family !== f.id ||
                  data.uid !== me.id ||
                  !doc.devices.some(
                    (d) =>
                      d.uid === me.id &&
                      d.kind === "codex" &&
                      d.id === data.codex.id,
                  )
                )
                  throw Error(t("Unknown Mac", "Неизвестный Mac"));
                await request("/families/" + f.id + "/mac", {
                  digest: data.digest,
                });
                location.reload();
              },
            );
          }
          const files = node("details", area);
          node(
            "summary",
            files,
            t("Replace emergency key", "Заменить аварийный ключ"),
          );
          node(
            "small",
            files,
            t(
              "One file restores your calendar and your own private wishes. Verification replaces the old key for both.",
              "Один файл восстанавливает календарь и ваши личные желания. После проверки новый ключ заменит старый для обоих.",
            ),
          );
          backup(files, session, async (file) => {
            await session.wishes.replaceRecovery(file, true);
            location.reload();
          });
        }
      } catch (e) {
        handle(e);
      }
    };
  }
  async function exportData(session) {
    const { devices, guardians, ...data } = await session.load();
    download(JSON.stringify({ version: 2, ...data }), "hourzo.json");
  }
  return { pairing, unlock, manage, setup, exportData };
}
