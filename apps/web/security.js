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
  async function unlock(f, me, details) {
    const session = await trusted(f, me);
    try {
      const doc = await session.load();
      f.name = doc.name;
      details.people = doc.people;
      return session;
    } catch (e) {
      if (e.status !== 403) throw e;
    }
    screen(t("Connect this device", "Подключите устройство"));
    node("small", root, me.email);
    node(
      "p",
      root,
      t(
        "On a trusted device, open Settings → Security and enter this code. You can also ask the family owner or a recovery contact.",
        "На доверенном устройстве откройте «Настройки → Безопасность» и введите этот код. Ещё можно попросить владельца или доверенного близкого.",
      ),
    );
    const code = node("strong", root, await session.request(), "pair-code");
    node(
      "small",
      root,
      t(
        "Valid for 15 minutes. This page opens automatically after approval.",
        "Код действует 15 минут. После подтверждения календарь откроется сам.",
      ),
    );
    const poll = setInterval(async () => {
      if (!code.isConnected) return clearInterval(poll);
      if (document.hidden) return;
      try {
        await session.load();
        clearInterval(poll);
        location.reload();
      } catch {}
    }, 5000);
    button(root, t("Check access", "Проверить доступ"), async () => {
      try {
        await session.load();
        location.reload();
      } catch {
        throw Error(t("Waiting for approval", "Ожидаем подтверждения"));
      }
    });
    if (f.role === "owner") {
      const kit = node("details", root);
      node(
        "summary",
        kit,
        t("Use recovery file", "У меня есть файл восстановления"),
      );
      node(
        "small",
        kit,
        t(
          "If you set up Codex on Mac, export the emergency key in the project and delete the file after use.",
          "Если подключали Codex на Mac, выгрузите ключ командой в проекте и удалите файл после восстановления.",
        ),
      );
      node("code", kit, "node packages/cli/recover.mjs " + f.id);
      fileInput(kit, t("Select file", "Выбрать файл"), async (text) => {
        await session.restore(text);
        location.reload();
      });
    }
    for (const other of me.families)
      if (other.id !== f.id) button(root, other.name, () => enter(other.id));
    button(root, t("Sign out", "Выйти"), logout, "quiet");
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
        const names = new Map(details.members.map((m) => [m.userId, m.name]));
        const kind = {
          browser: t("Browser", "Браузер"),
          phone: t("Phone", "Телефон"),
          codex: "Codex",
          recovery: t("Emergency key", "Аварийный ключ"),
        };
        if (f.role !== "viewer") {
          const row = node("div", area, "", "row");
          const code = node("input", row);
          code.placeholder = t("Code on new device", "Код с нового устройства");
          code.autocomplete = "off";
          button(
            row,
            t("Connect", "Подключить"),
            async () => {
              const pending = await session.call({ op: "requests" });
              for (const d of pending) {
                if (
                  (await pairingCode(f.id, d)) !==
                  code.value.trim().toUpperCase()
                )
                  continue;
                if (!names.has(d.uid))
                  throw Error(
                    t("Reopen settings", "Откройте настройки заново"),
                  );
                if (
                  confirm(
                    names.get(d.uid) +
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
              throw Error(
                t(
                  "Check the code or request a new one.",
                  "Проверьте код или запросите новый.",
                ),
              );
            },
            "primary",
          );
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
              "The old key will stop working after verification.",
              "После проверки старый ключ перестанет работать.",
            ),
          );
          backup(files, session, async (file) => {
            await session.change("replace", (await session.file(file)).info);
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
  return { unlock, manage, setup, exportData };
}
