import qrcode from "qrcode-generator";
import { pairingCode } from "../../packages/private/device.js";

// A random reference links the two screens. It grants no calendar permissions.
function draw(canvas, url) {
  const qr = qrcode(0, "M");
  qr.addData(url);
  qr.make();
  const n = qr.getModuleCount(),
    scale = 8;
  canvas.width = canvas.height = (n + 8) * scale;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#123a31";
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++)
      if (qr.isDark(y, x))
        ctx.fillRect((x + 4) * scale, (y + 4) * scale, scale, scale);
}

export function pairQR({ panel, session, f, node, button, t, request }) {
  const area = node("div", panel, "", "qr-area");
  let timer, active;
  function stop() {
    active = null;
    clearTimeout(timer);
    area.replaceChildren();
    launch.hidden = false;
  }
  const launch = button(
    panel,
    t("Connect phone with QR", "Подключить телефон по QR"),
    () => {
      stop();
      launch.hidden = true;
      const qr = crypto.randomUUID().replaceAll("-", "");
      active = qr;
      const expires = Date.now() + 300000;
      const canvas = node("canvas", area);
      canvas.setAttribute(
        "aria-label",
        t("Scan with your phone", "Отсканируйте телефоном"),
      );
      draw(canvas, location.origin + "/#pair=" + f.id + "." + qr);
      const info = node("div", area);
      node(
        "strong",
        info,
        t("Scan with your phone’s camera", "Наведите камеру телефона на QR"),
      );
      node(
        "small",
        info,
        t(
          "Open the link and sign in with your calendar account. Compare the codes on both screens before confirming.",
          "Откройте ссылку и войдите в аккаунт календаря. Перед подтверждением сверьте коды на обоих экранах.",
        ),
      );
      const status = node(
        "small",
        info,
        t("Waiting for phone · 5 min", "Ждём телефон · 5 мин"),
      );
      status.setAttribute("role", "status");
      button(info, t("Cancel", "Отмена"), stop, "quiet");
      let matched = false;
      const current = () =>
        active === qr &&
        panel.isConnected &&
        panel.open &&
        Date.now() < expires;
      async function poll() {
        if (active !== qr) return;
        if (!current()) {
          stop();
          return;
        }
        if (!matched && !document.hidden) {
          try {
            const devices = await session.call({ op: "requests", qr });
            if (!current()) {
              if (active === qr) stop();
              return;
            }
            const device = devices[0];
            if (device) {
              const code = await pairingCode(f.id, device);
              const fresh = await request("/families/" + f.id);
              const member = fresh.members.find((m) => m.userId === device.uid);
              if (!current() || !member) {
                if (active === qr) stop();
                return;
              }
              matched = true;
              area.replaceChildren();
              const check = node("div", area, "", "qr-check");
              node("strong", check, member.name);
              node("div", check, code, "pair-code");
              node(
                "small",
                check,
                t(
                  "Only confirm if the phone shows the same code. It will have access to all plans and history.",
                  "Подтверждайте, только если на телефоне тот же код. Ему станут доступны все планы и история.",
                ),
              );
              const actions = node("div", check, "", "row");
              button(actions, t("Cancel", "Отмена"), stop, "quiet");
              button(
                actions,
                t("Codes match · Connect", "Коды совпадают · Подключить"),
                async () => {
                  if (!current()) return stop();
                  clearTimeout(timer);
                  actions.querySelector(".quiet").disabled = true;
                  try {
                    await session.change("approve", device);
                    location.reload();
                  } catch (e) {
                    stop();
                    throw e;
                  }
                },
                "primary",
              );
            } else
              status.textContent =
                t("Waiting for phone · ", "Ждём телефон · ") +
                Math.ceil((expires - Date.now()) / 60000) +
                t(" min", " мин");
          } catch {
            status.textContent = t("Retrying…", "Повторяем запрос…");
          }
        }
        if (active === qr) timer = setTimeout(poll, 3000);
      }
      timer = setTimeout(poll, 2400);
    },
    "qr-start",
  );
  panel.addEventListener("toggle", () => {
    if (!panel.open) stop();
  });
}
