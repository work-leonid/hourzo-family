// Re-encode locally to remove location metadata and bound the size of each
// encrypted upload. Decode one original at a time on memory-limited phones.
async function jpeg(file) {
  if (
    !/^image\/(jpeg|png|webp|heic|heif|avif|gif)$/i.test(file.type) ||
    file.size > 40000000
  )
    throw Error("Unsupported image");
  const image = new Image();
  const reader = new FileReader();
  image.src = await new Promise((resolve, reject) => {
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
  await image.decode();
  const canvas = document.createElement("canvas");
  try {
    for (const [size, quality] of [
      [1920, 0.87],
      [1600, 0.8],
      [1280, 0.74],
      [960, 0.68],
      [720, 0.6],
    ]) {
      const ratio = Math.min(
        1,
        size / Math.max(image.naturalWidth, image.naturalHeight),
      );
      canvas.width = Math.max(1, Math.round(image.naturalWidth * ratio));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * ratio));
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", quality),
      );
      if (blob && blob.size < 440000)
        return new Uint8Array(await blob.arrayBuffer());
    }
    throw Error("Image too large");
  } finally {
    image.src = "";
    canvas.width = canvas.height = 0;
  }
}

export function taskGallery(
  sheet,
  task,
  photos,
  { add, button, roundAction, glyph, t, changed, flush },
) {
  const panel = add(sheet, "section", null, "taskGallery");
  const head = add(panel, "div", null, "galleryHead");
  const picker = add(panel, "input");
  picker.hidden = true;
  picker.type = "file";
  picker.multiple = true;
  picker.accept =
    "image/*,.pdf,.doc,.docx,.xls,.xlsx,.txt,.csv,.pptx,.zip";
  const attach = button(head, t("Добавить фото", "Add photos"), () =>
    picker.click(),
  );
  glyph(attach, "photo");
  if(photos.createFile) {
    const file=button(head,t("Файл","File"),()=>picker.click());
    glyph(file,"book");
  }
  const count = add(head, "span");
  let favorites = false,
    busy = false;
  const filter = roundAction(
    head,
    "star",
    t("Только избранное", "Favorites only"),
    () => {
      favorites = !favorites;
      draw();
    },
  );
  const grid = add(panel, "div", null, "photoGrid");
  const status = add(panel, "div", null, "photoStatus");
  const feedback = add(panel, "div", null, "photoStatus");
  grid.before(feedback);
  feedback.setAttribute("role", "status");
  const filesList=add(panel,"div",null,"taskFiles");
  const images = new Map();
  function documents(){
    filesList.replaceChildren();
    for(const file of task.files||[]){
      const line=add(filesList,"div");
      const open=button(line,file.name,async()=>{
        open.disabled=true;
        try {
          const blob=await photos.readFile(file);
          const link=add(line,"a",t("Открыть","Open"));
          link.href=URL.createObjectURL(blob);
          if(blob.type==="application/pdf"){
            link.target="_blank";
            link.rel="noopener noreferrer";
          } else link.download=file.name;
          link.click();
          setTimeout(()=>{URL.revokeObjectURL(link.href);link.remove()},60000);
        } catch {feedback.textContent=t("Файл недоступен","File unavailable")}
        finally {open.disabled=false}
      });
      glyph(open,"book");
      roundAction(line,"trash",t("Удалить файл","Remove file"),()=>{
        if(!confirm(t("Удалить файл?","Remove file?")))return;
        task.files=task.files.filter(f=>f!==file);
        documents();
        changed();
      });
    }
  }
  documents();
  const all = () => task.photos || [];
  const visible = () => all().filter((p) => !favorites || p.favorite);
  function progress() {
    const n = all().length;
    count.textContent = n || "";
    filter.hidden = !n;
    filter.setAttribute("aria-pressed", String(favorites));
    if (!n) {
      status.textContent = "";
      return;
    }
    const cached = all().filter((p) => images.get(p.id)?.cached).length;
    status.textContent = photos.enabled()
      ? t("Доступно офлайн", "Available offline") + " · " + cached + "/" + n
      : t(
          "Для просмотра без сети включите офлайн-доступ в настройках.",
          "Enable offline access in Settings to view photos offline.",
        );
  }
  async function load(p) {
    if (images.has(p.id)) return images.get(p.id);
    const result = await photos.read(p);
    images.set(p.id, result);
    progress();
    return result;
  }
  let generation = 0;
  async function draw() {
    const seq = ++generation;
    grid.replaceChildren();
    if (!all().length) favorites = false;
    progress();
    const tiles = visible().map((p) => {
      const tile = button(grid, "", () => show(p));
      const label =
        [p.size, p.price].filter(Boolean).join(" · ") || p.sku || "";
      tile.setAttribute(
        "aria-label",
        t("Фото ", "Photo ") +
          (all().indexOf(p) + 1) +
          (label ? " · " + label : ""),
      );
      if (p.favorite) glyph(tile, "star");
      const img = add(tile, "img");
      img.alt = "";
      img.loading = "lazy";
      if (label) add(tile, "span", label);
      return { tile, img, p };
    });
    if (!tiles.length && favorites)
      add(grid, "small", t("Нет избранных фото", "No favorite photos"));
    for (const { tile, img, p } of tiles) {
      if (seq !== generation || !sheet.isConnected) return;
      try {
        const result = await load(p);
        img.src = result.src;
        if (result.cached)
          tile.title = t("Доступно офлайн", "Available offline");
        else if (photos.enabled())
          add(tile, "small", t("Только онлайн", "Online only"));
      } catch {
        tile.title = t("Не удалось загрузить фото", "Could not load photo");
        glyph(tile, "photo");
      }
    }
  }
  async function importFiles(files) {
    if (!files.length || busy) return;
    busy = attach.disabled = grid.inert = true;
    panel.setAttribute("aria-busy", "true");
    favorites = false;
    let failed = 0;
    const back = sheet.querySelector(".documentBar button");
    if (back) back.disabled = true;
    try {
      for (const [i, file] of files.entries()) {
        if (!sheet.isConnected) break;
        feedback.textContent =
          t("Добавляю", "Adding") + " " + (i + 1) + "/" + files.length;
        try {
          if(!file.type.startsWith("image/") && /\.(pdf|docx?|xlsx?|txt|csv|pptx|zip)$/i.test(file.name)){
            const attachment=await photos.createFile(file);
            if(!sheet.isConnected)break;
            (task.files??=[]).push(attachment);
            documents();
            changed();
            continue;
          }
          const photo = await photos.create(await jpeg(file));
          if (!sheet.isConnected) break;
          (task.photos ??= []).push(photo);
          changed();
          draw();
        } catch {
          failed++;
        }
      }
      feedback.textContent = t("Сохраняю…", "Saving…");
      const saved = await flush();
      feedback.textContent = !saved
        ? t(
            "Не удалось сохранить. Повторите сохранение.",
            "Could not save. Retry saving.",
          )
        : failed
          ? t("Пропущено файлов: ", "Files skipped: ") +
            failed +
            t(
              ". Проверьте формат, размер (до 10 МБ для документов) и свободное место.",
              ". Check format, size (10 MB per document) and storage.",
            )
          : "";
    } finally {
      panel.removeAttribute("aria-busy");
      busy = attach.disabled = grid.inert = false;
      if (back) back.disabled = false;
    }
  }
  picker.onchange = () => {
    importFiles([...picker.files]);
    picker.value = "";
  };
  function receive(e) {
    if (e.target.closest(".photoViewer")) return;
    const files = [...(e.clipboardData || e.dataTransfer).files];
    if (!files.length) return;
    e.preventDefault();
    e.stopPropagation();
    panel.classList.remove("dragging");
    importFiles(files);
  }
  sheet.addEventListener("paste", receive, true);
  sheet.addEventListener("drop", receive, true);
  sheet.ondragover = (e) => {
    if (!e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    panel.classList.add("dragging");
  };
  sheet.ondragleave = (e) => {
    if (!sheet.contains(e.relatedTarget)) panel.classList.remove("dragging");
  };
  sheet.addEventListener(
    "keydown",
    (e) => {
      if (busy && e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    },
    true,
  );
  function show(initial) {
    const view = add(panel, "dialog", null, "photoViewer");
    view.setAttribute("aria-label", t("Фотографии", "Photos"));
    const bar = add(view, "div", null, "galleryHead");
    roundAction(bar, "previousWeek", t("К фотографиям", "Back to photos"), () =>
      view.close(),
    );
    const position = add(bar, "span");
    const star = roundAction(bar, "star", t("В избранное", "Favorite"), () => {
      current.favorite = !current.favorite;
      star.setAttribute("aria-pressed", String(!!current.favorite));
      changed();
    });
    roundAction(bar, "trash", t("Удалить фото", "Remove photo"), () => {
      if (
        !confirm(
          t("Удалить фотографию и её данные?", "Delete photo and its details?"),
        )
      )
        return;
      task.photos = all().filter((p) => p !== current);
      images.delete(current.id);
      changed();
      slides.splice(index, 1);
      stage.classList.toggle("singlePhoto", slides.length === 1);
      if (!slides.length) view.close();
      else display(Math.min(index, slides.length - 1));
    });
    const stage = add(view, "div", null, "photoStage");

    const viewport = add(stage, "div", null, "photoViewport");
    const img = add(viewport, "img");
    img.alt = task.title;
    const retry = button(stage, t("Загрузить повторно", "Retry download"), () =>
      display(index),
    );
    retry.className = "photoRetry";
    const slides = visible();
    stage.classList.toggle("singlePhoto", slides.length === 1);
    let index,
      current,
      scale = 1;
    const move = (delta) =>
      display((index + delta + slides.length) % slides.length);
    roundAction(
      stage,
      "previousWeek",
      t("Предыдущее фото", "Previous photo"),
      () => move(-1),
    );
    roundAction(stage, "nextWeek", t("Следующее фото", "Next photo"), () =>
      move(1),
    );
    function zoom(value, x = 0.5, y = 0.5) {
      scale = Math.max(1, Math.min(4, value));
      img.style.width = img.style.height = scale * 100 + "%";
      viewport.scrollLeft = (scale - 1) * viewport.clientWidth * x;
      viewport.scrollTop = (scale - 1) * viewport.clientHeight * y;
      stage.classList.toggle("zoomed", scale > 1);
    }
    img.draggable = false;
    img.onclick = (e) => {
      const r = viewport.getBoundingClientRect();
      zoom(
        scale === 1 ? 2.5 : 1,
        (e.clientX - r.left) / r.width,
        (e.clientY - r.top) / r.height,
      );
    };
    let start, pinch;
    const distance = ([a, b]) =>
      Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    viewport.addEventListener(
      "touchstart",
      (e) => {
        start = e.touches.length === 1 && scale === 1 ? e.touches[0] : null;
        if (e.touches.length === 2) pinch = distance(e.touches) / scale;
      },
      { passive: true },
    );
    viewport.addEventListener(
      "touchmove",
      (e) => {
        if (e.touches.length === 2 && pinch) {
          e.preventDefault();
          zoom(distance(e.touches) / pinch);
        }
      },
      { passive: false },
    );
    viewport.addEventListener(
      "touchend",
      (e) => {
        if (start) {
          const dx = e.changedTouches[0].clientX - start.clientX;
          if (
            Math.abs(dx) > 45 &&
            Math.abs(dx) > Math.abs(e.changedTouches[0].clientY - start.clientY)
          ) {
            e.preventDefault();
            move(dx < 0 ? 1 : -1);
          }
        }
        start = pinch = null;
      },
      { passive: false },
    );
    const fields = add(view, "div", null, "photoFields");
    const inputs = {};
    const updateLink = () => {
      const url = current.url?.trim();
      const valid = /^https?:\/\//i.test(url) && URL.canParse(url);
      link.hidden = !valid;
      if (valid) link.href = url;
      else link.removeAttribute("href");
      inputs.url.setAttribute("aria-invalid", String(!!url && !valid));
    };
    for (const [key, title] of [
      ["price", t("Цена", "Price")],
      ["size", t("Размер", "Size")],
      ["sku", t("Артикул", "Item code")],
      ["url", t("Ссылка", "Link")],
    ]) {
      const label = add(fields, "label", title);
      const input = (inputs[key] = add(label, "input"));
      input.placeholder = key === "url" ? "https://…" : "—";
      if (key === "url") input.type = "url";
      input.maxLength = key === "url" ? 2048 : 80;
      input.oninput = () => {
        current[key] = input.value;
        if (key === "url") updateLink();
        changed();
      };
    }
    const link = add(fields, "a", t("Открыть", "Open"));
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    async function display(i) {
      current = slides[(index = i)];
      position.textContent = i + 1 + " / " + slides.length;
      star.setAttribute("aria-pressed", String(!!current.favorite));
      for (const [key, input] of Object.entries(inputs))
        input.value = current[key] || "";
      updateLink();
      zoom(1);
      img.removeAttribute("src");
      img.hidden = retry.hidden = true;
      const requested = current;
      try {
        const { src } = await load(requested);
        if (current !== requested) return;
        img.src = src;
        img.hidden = false;
      } catch {
        if (current === requested) retry.hidden = false;
      }
    }
    view.onkeydown = (e) => {
      e.stopPropagation();
      if (e.target.tagName === "INPUT") {
        if (e.key === "Enter") e.target.blur();
        return;
      }
      if (e.key === "ArrowLeft") move(-1);
      if (e.key === "ArrowRight") move(1);
      if (e.key === "+" || e.key === "=" || e.key === "-")
        zoom(scale + (e.key === "-" ? -0.5 : 0.5));
    };
    view.onclose = () => {
      view.remove();
      draw();
    };
    view.showModal();
    display(slides.indexOf(initial));
  }
  draw();
}

export const galleryStyles = `
.taskGallery{padding:0;border:none;max-height:none;overflow:visible}
.galleryHead{display:flex;align-items:center;gap:8px;min-height:42px}
.galleryHead>span{color:var(--muted);font:450 14px/20px var(--ui);margin-right:auto}
.galleryHead button,.planner .photoViewer button{display:flex;align-items:center;justify-content:center;gap:7px;width:auto;min-height:40px;padding:0;color:var(--ink);font:500 15px/22px var(--ui);border-radius:10px}
.galleryHead button:first-child{color:var(--accent)}
.galleryHead .roundAction,.planner .photoViewer .roundAction{width:40px;height:40px}
.taskGallery .glyph{width:20px;height:20px;flex:none}
.taskGallery .star[aria-pressed=true] .glyph{fill:var(--accent);color:var(--accent)}
.taskGallery.dragging{outline:2px dashed var(--accent);border-radius:10px}
.photoGrid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}
.photoGrid:not(:empty){margin:6px 0 10px}
.photoGrid button{padding:0;display:grid;place-items:center;position:relative;overflow:hidden;aspect-ratio:4/5;border-radius:10px;background:var(--hover);width:100%}
.photoGrid img{position:absolute;width:100%;height:100%;object-fit:cover}
.photoGrid img:not([src]){display:none}
.photoGrid button span{position:absolute;inset:auto 5px 5px;padding:3px 5px;background:#111c;color:white;border-radius:6px;font:500 12px/16px var(--ui);white-space:nowrap;text-overflow:ellipsis;overflow:hidden}
.photoGrid .glyph.star{position:absolute;top:7px;right:7px;fill:white;color:white;filter:drop-shadow(0 1px 3px #0007);z-index:1;width:16px;height:16px}
.photoGrid small{grid-column:1/-1}
.photoGrid button small{position:absolute;top:4px;left:4px;padding:3px;background:var(--paper);border-radius:4px}
.photoStatus,.photoGrid small{font:400 13px/18px var(--ui);color:var(--muted)}
.photoStatus:not(:empty){padding-bottom:9px}
.taskGallery+.documentContent{margin-top:8px}
.planner dialog.photoViewer[open]{display:flex;flex-direction:column;position:fixed;inset:0;margin:auto;box-sizing:border-box;width:min(760px,96vw);height:min(950px,96dvh);max-height:none;max-width:none;background:var(--paper);color:var(--ink);font:16px/22px var(--ui);padding:8px 16px 16px;border:none;border-radius:20px;overflow:auto}
.planner .photoViewer::backdrop{background:#090e0c99}
.photoViewer .galleryHead{margin:0 -6px 6px}
.photoStage{position:relative;flex:1;min-height:140px;background:var(--hover);border-radius:12px;overflow:hidden}
.photoViewport{position:absolute;inset:0;overflow:auto;overscroll-behavior:contain;scrollbar-width:none;touch-action:pan-y}
.zoomed .photoViewport{touch-action:pan-x pan-y}
.photoViewport img{object-fit:contain;display:block;cursor:zoom-in;max-width:none;max-height:none;-webkit-user-select:none;user-select:none}
.zoomed img{cursor:zoom-out}
.planner .photoStage .roundAction{position:absolute;top:50%;transform:translateY(-50%);background:#15191699;color:white;left:9px}
.planner .photoStage.singlePhoto .roundAction{display:none}
.planner .photoStage .nextWeek.roundAction{left:auto;right:9px}
.planner .photoStage .photoRetry{position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);font-size:14px}
.photoFields{display:grid;grid-template-columns:1fr 1fr 1.35fr;gap:10px;margin-top:14px;align-items:end}
.taskFiles>div{display:flex;align-items:center;justify-content:space-between;gap:8px}
.taskFiles button:first-child{display:flex;align-items:center;gap:8px;min-width:0;overflow-wrap:anywhere;text-align:left;color:var(--accent);padding:8px 0}
.taskFiles button.trash{flex:none;padding:8px}
.galleryHead{flex-wrap:wrap}
.photoFields label{color:var(--muted);font:450 13px/18px var(--ui)}
.photoFields label:last-of-type:has(+a[hidden]){grid-column:1/-1}
.photoFields label:last-of-type{grid-column:1/3}
.planner .photoFields label input{display:block;margin:4px 0 0;width:100%;min-height:42px;padding:8px 10px;background:var(--hover);color:var(--ink);font:400 16px/22px var(--ui);border:none;border-radius:10px}
.photoFields input[aria-invalid=true]{outline:1px solid #bf553e}
.photoFields a{padding:10px 0;text-align:center;color:var(--accent);font-weight:550}
@media(max-width:700px){
 .planner dialog.photoViewer[open]{width:100vw;height:100dvh;padding:calc(6px + env(safe-area-inset-top)) 12px calc(12px + env(safe-area-inset-bottom));border-radius:0}
}
@media(hover:hover){.photoViewer .roundAction:hover,.galleryHead button.roundAction:hover{background:var(--hover)}.photoGrid button:hover{opacity:.88}}
`;
