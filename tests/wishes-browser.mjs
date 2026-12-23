import assert from "node:assert/strict";
export async function checkWishes(p) {
  const board = p.locator("section.board"),
    editor = p.locator("dialog.editor");
  const wait = () => board.locator(":scope > footer .primary").waitFor();
  const open = async () => {
    await p.click("#wishes");
    await editor.locator("textarea").waitFor();
  };
  async function checkTabs() {
    const appearance = el => {
      const style = getComputedStyle(el);
      return [style.backgroundColor, style.color, style.boxShadow, style.borderRadius,
        style.fontSize, style.fontWeight, style.padding, el.clientHeight];
    };
    assert.deepEqual(await board.locator(":scope > nav [aria-pressed=true]").evaluate(appearance),
      await p.locator("#wishes").evaluate(appearance));
  }
  const sent=[];
  const watch=req=>{if(req.url().endsWith("/wish-icon"))sent.push(req)};
  p.on("request",watch);
  await open();
  assert.equal(new URL(p.url()).searchParams.get("view"), "wishes");
  assert.ok(await editor.locator("textarea").evaluate(el=>el.getRootNode().activeElement === el));
  assert.equal(await board.locator(".empty").count(), 0);
  await editor.locator(".picture img[src]").waitFor();
  await p.screenshot({path:"test-results/wish-section.png"});
  for (const [idx, title] of [
    "Visit the Maldives",
    "Get my driver's license",
    "Найти работу",
    "Buy a car",
  ].entries()) {
    if (idx === 1) {
      await board.locator(".cell").waitFor();
      assert.ok(await board.locator(".canvas").evaluate(el => {
        const card = el.querySelector(".cell");
        return card.clientHeight === el.clientHeight && card.clientWidth === el.clientWidth;
      }));
      await p.screenshot({path:"test-results/wish-single.png"});
      await board.getByRole("button", {name:"Private", exact:true}).click();
      assert.equal(await editor.isVisible(), false);
      await board.getByRole("button", {name:"All", exact:true}).click();
    }
    if (idx === 2) {
      const quick = board.locator(".quick-wish input");
      assert.ok((await quick.boundingBox()).width > 120);
      const scope = board.locator(".quick-wish select");
      const shared = board.getByRole("button", {name:"Shared", exact:true});
      const privateTab = board.getByRole("button", {name:"Private", exact:true});
      await checkTabs();
      const yearTabs = await p.locator("body > header nav").first().boundingBox();
      const filters = await board.locator(":scope > nav").boundingBox();
      assert.ok(filters.y >= yearTabs.y + yearTabs.height);
      await shared.click();
      assert.equal(await scope.inputValue(),"family");
      await scope.selectOption("private");
      assert.equal(await privateTab.getAttribute("aria-pressed"),"true");
      await scope.selectOption("family");
      assert.equal(await shared.getAttribute("aria-pressed"),"true");
      await privateTab.click();
      assert.equal(await scope.inputValue(),"private");
      await shared.click();
      await board.getByRole("button",{name:"All",exact:true}).click();
      assert.equal(await scope.inputValue(),"private");
      await quick.fill(title);
      await board.getByRole("button", {name:"Shared", exact:true}).click();
      assert.equal(await quick.inputValue(), title);
      assert.equal(await board.locator(".quick-wish select").inputValue(), "private");
      await quick.press("Enter");
      await board.getByRole("button", {name:title, exact:true}).waitFor();
      assert.equal(await quick.inputValue(), "");
      assert.equal(await editor.isVisible(), false);
      continue;
    }
    if (idx) await board.locator(":scope > footer .primary").click();
    await editor.locator("textarea").fill(title);
    assert.equal(
      await editor.locator(".picture .scene").getAttribute("data-icon"),
      ["coral-atoll", "steering-wheel", "briefcase", "car"][idx],
    );
    if (idx !== 2) await editor.locator(".privacy").getByText("Family").click();
    if (!idx) {
      await editor.locator('.scene img[src^="data:image/"]').waitFor();
      await board.screenshot({path:"test-results/live-card.png"});
      await p.setViewportSize({width:390,height:844});
      await p.screenshot({path:"test-results/live-card-mobile.png"});
      await p.setViewportSize({width:1400,height:900});
      await editor.locator("textarea").press("Enter");
    } else await editor.locator("button[type=submit]").click();
    await board.locator(".cell").nth(idx).waitFor();
  }
  assert.equal(sent.length,0);p.off("request",watch);
  const go = () =>
    board
      .getByRole("button", { name: "Visit the Maldives", exact: true })
      .click();
  const bounds = await board.locator(".canvas").boundingBox();
  await go();
  assert.deepEqual(await board.locator(".canvas").boundingBox(), bounds);
  const trash = editor.getByRole("button", {name:"Delete wish", exact:true});
  assert.ok(await trash.isHidden());
  await editor.getByRole("button",{name:"More actions"}).click();
  assert.equal(await trash.locator("svg").count(),1);
  p.once("dialog", confirm => confirm.dismiss());
  await trash.click();
  const audience = editor.getByLabel("Visible to");
  assert.ok(await editor.locator("h3").isHidden());
  assert.ok(await editor.locator("button[type=submit]").isHidden());
  await audience.getByRole("button",{name:"Only me"}).click();
  await editor.locator("button[type=submit]").waitFor();
  assert.ok(await trash.isHidden());
  await editor.locator(".share-warning").waitFor();
  await editor.screenshot({path:"test-results/wish-visibility.png"});
  assert.equal(await editor.locator(".picture svg").count(),0);
  assert.equal(await editor.locator(".picture .sparks i").count(),8);
  assert.equal(await editor.locator(".picture").innerText(), "");
  assert.equal(await board.locator(".cell").filter({hasText:"Alex"}).count(), 0);
  await audience.getByRole("button",{name:"Family"}).click();
  assert.ok(await editor.locator(".share-warning").isHidden());
  assert.equal(await board.locator(".tick").count(), 0);
  assert.equal(await board.locator(".cell .sparks").count(), 4);
  await editor.getByRole("button",{name:"Mark fulfilled"}).click();
  await editor.getByRole("button",{name:"Cancel"}).click();
  await editor.getByRole("button",{name:"Mark fulfilled"}).waitFor();
  await editor.locator(".picture").click();
  const alternate = editor.locator('.icons button[aria-pressed="false"]').first();
  const alternateKey = await alternate.getAttribute("aria-label");
  await alternate.click();
  await editor.locator(".close").click();
  await board.locator(".cell").filter({hasText:"Visit the Maldives"}).locator('[data-icon="'+alternateKey+'"]').waitFor();
  await go();
  assert.equal(await editor.locator(".picture .scene").getAttribute("data-icon"),alternateKey);
  await editor.locator(".picture").click();
  await editor.locator('.icons [aria-label="coral-atoll"]').click();
  await editor.locator(".close").click();
  await board.locator('.cell [data-icon="coral-atoll"]').waitFor();
  await go();
  const maldives = board.locator(".face").filter({hasText:"Visit the Maldives"});
  const tone = await maldives.evaluate(el => el.style.getPropertyValue("--tone"));
  assert.ok(tone);
  assert.equal(await editor.locator(".preview").evaluate(el => el.style.getPropertyValue("--tone")),tone);
  await editor.screenshot({path:"test-results/wish-edit.png"});
  await editor.locator(".picture").click();
  await editor.locator(".icons button").first().waitFor();
  await p.keyboard.press("Escape");
  assert.ok(await editor.locator(".picture").evaluate(el => el.getRootNode().activeElement===el));
  await editor.getByRole("button",{name:"Plan",exact:true}).click();
  await editor.getByRole("button",{name:"Link existing"}).click();
  await editor.getByPlaceholder("Search events").waitFor();
  await editor.getByRole("button",{name:"New event"}).click();
  await editor.locator("input[type=date]").first().fill("2027-10-10");
  await editor.locator("input[type=date]").last().fill("2027-10-18");
  await editor.locator("button[type=submit]").click();
  await board.getByText(/Oct 10.*18/).waitFor();
  const cell = board.locator(".cell").last();
  assert.equal(await board.locator(".grip").count(),0);
  const start = await cell.boundingBox(), target = await board.locator(".cell").first().boundingBox();
  const move = async (a,b) => {
    await p.mouse.move(a.x+a.width/2,a.y+a.height/2);
    await p.mouse.down();
    await p.mouse.move(b.x+b.width/2,b.y+b.height/2,{steps:10});
    await p.mouse.up();
  };
  await move(start,target);
  assert.deepEqual(await cell.boundingBox(),target);
  assert.ok(!await editor.isVisible());
  await board.getByRole("button",{name:"Private", exact:true}).click();
  await board.getByRole("button",{name:"All", exact:true}).click();
  assert.deepEqual(await cell.boundingBox(),target);
  await cell.locator(".open").click();
  await editor.getByRole("button",{name:"More actions"}).click();
  const swapTarget = await board.locator(".cell").first().locator("strong").innerText();
  await editor.getByLabel("Swap places with…").selectOption({label:swapTarget});
  await editor.waitFor({state:"hidden"});
  assert.deepEqual(await cell.boundingBox(),start);
  assert.ok(await cell.evaluate(el => getComputedStyle(el).userSelect === "none"));
  assert.equal(await p.evaluate(() => String(window.getSelection())), "");
  async function checkDock(height) {
    const dock = await board.locator(".quick-wish").boundingBox();
    const canvas = await board.locator(".canvas").boundingBox();
    assert.ok(dock.y >= canvas.y + canvas.height - 1);
    assert.ok(dock.y + dock.height <= height && dock.y + dock.height >= height - 30);
    assert.ok(Math.abs(dock.x + dock.width / 2 - p.viewportSize().width / 2) < 2);
  }
  await checkDock(p.viewportSize().height);
  await p.screenshot({ path: "test-results/wishes.png" });
  const mobile = await p.evaluate(() =>
    Object.entries(localStorage).filter(([k]) =>
      k.startsWith("hourzo.mobile."),
    ),
  );
  await p.setViewportSize({ width: 390, height: 844 });
  await p.waitForTimeout(300);
  await checkTabs();
  await checkDock(844);
  await p.screenshot({ path: "test-results/wishes-mobile.png" });
  const entry = board.locator(".quick-wish input");
  await entry.fill("Visit Japan");
  await p.evaluate(() => {
    Object.defineProperty(visualViewport, "height", {value:490, configurable:true});
    visualViewport.dispatchEvent(new Event("resize"));
  });
  await checkDock(490);
  assert.equal(await entry.inputValue(), "Visit Japan");
  await p.evaluate(() => {
    delete visualViewport.height;
    visualViewport.dispatchEvent(new Event("resize"));
  });
  await entry.fill("");
  await entry.blur();
  await checkDock(844);
  assert.ok(await board.evaluate((el) => el.scrollHeight <= el.clientHeight));
  await go();
  const save = editor.locator("button[type=submit]");
  assert.ok(await save.isHidden());
  await editor.screenshot({path:"test-results/wish-edit-mobile.png"});
  await p.setViewportSize({width:320,height:568});
  await p.emulateMedia({reducedMotion:"reduce",colorScheme:"dark"});
  assert.ok(await editor.locator(".picture .sparks i").evaluateAll(dots =>
    dots.every(dot => getComputedStyle(dot).animationName === "none")));
  assert.ok(await editor.locator("footer").evaluate(el => el.scrollWidth <= el.clientWidth));
  await editor.screenshot({path:"test-results/wish-edit-narrow.png"});
  await p.emulateMedia({reducedMotion:null,colorScheme:null});
  await p.setViewportSize({width:390,height:844});
  await editor.locator("textarea").fill("Trip to the Maldives");
  assert.ok(await save.isHidden());
  await editor.getByText("Saved",{exact:true}).waitFor();
  await editor.locator(".close").click();
  await board.getByRole("button",{name:"Trip to the Maldives",exact:true}).click();
  await editor.locator("textarea").fill("Visit the Maldives");
  await editor.locator(".close").click();
  await board.getByRole("button",{name:"Visit the Maldives",exact:true}).waitFor();
  await board.getByRole("button",{name:"Найти работу", exact:true}).click();
  await editor.locator("button.row").click();
  await editor.getByRole("button",{name:"New event"}).click();
  assert.equal(await editor.getByPlaceholder("Event name").inputValue(),"");
  await editor.screenshot({path:"test-results/wish-private-event.png"});
  await editor.getByRole("button",{name:"Link existing"}).click();
  await editor.getByPlaceholder("Search events").fill("Maldives");
  await editor.locator(".results .row").first().waitFor();
  assert.equal(await editor.locator("input[type=date]:visible").count(), 0);
  await editor.screenshot({path:"test-results/wish-link.png"});
  await editor.locator(".results button.row").first().click();
  await board.getByRole("button",{name:"Найти работу",exact:true}).filter({hasText:/Oct 10.*18/}).click();
  await editor.locator("button.row").click();
  await editor.getByRole("button",{name:"Unlink",exact:true}).click();
  await board.getByRole("button",{name:"Найти работу",exact:true}).filter({hasNotText:/Oct 10/}).click();
  await editor.locator("button.row").click();
  await editor.locator(".wish-back").click();
  await editor.getByRole("button",{name:"Plan",exact:true}).click();
  await editor.getByPlaceholder("Event name").fill("Appointment");
  await editor.locator("input[type=date]").first().fill("2027-05-10");
  assert.equal(await editor.locator("input[type=date]").last().inputValue(),"2027-05-10");
  await editor.getByRole("button",{name:"Add to family calendar"}).click();
  await board.getByRole("button",{name:"Найти работу",exact:true}).filter({hasText:/May 10/}).waitFor();
  await board.getByRole("button",{name:"Private",exact:true}).click();
  await board.getByRole("button",{name:"Найти работу", exact:true}).click();
  await editor.getByRole("button",{name:"Mark fulfilled"}).click();
  await editor.getByLabel("Date fulfilled").fill("2025-11-04");
  await editor.locator("input[type=file]").setInputFiles({name:"memory.png",mimeType:"image/png",buffer:await p.screenshot()});
  await editor.locator(".memory-fields img").waitFor();
  await editor.getByRole("button",{name:"Yes, it did!"}).click();
  const memory = board.locator(".cell:has(time)");
  await memory.waitFor();
  await memory.locator("img.memory-photo").waitFor();
  assert.equal(await memory.locator("time").getAttribute("datetime"),"2025-11-04");
  await board.locator(".celebration").waitFor({state:"detached"});
  await p.screenshot({path:"test-results/wish-gallery.png"});
  await board.locator(".replay").click();
  await editor.locator(".story-stage .memory-photo").waitFor();
  await editor.screenshot({path:"test-results/wish-story.png"});
  await editor.locator(".close").click();
  await memory.click();
  assert.equal(await editor.locator(".memory-fields input[type=date]").inputValue(),"2025-11-04");
  await editor.getByLabel("Date fulfilled").fill("2025-11-05");
  await memory.locator('time[datetime="2025-11-05"]').waitFor();
  await memory.locator("img.memory-photo").waitFor();
  await memory.click();
  await editor.getByRole("button",{name:"Return to board"}).click();
  await editor.getByRole("button",{name:"Cancel"}).click();
  assert.equal(await editor.locator("textarea").inputValue(),"Найти работу");
  await editor.getByRole("button",{name:"Return to board"}).click();
  await editor.getByRole("button",{name:"Restore"}).click();
  await editor.waitFor({state:"hidden"});
  await board.locator(".cell:not(:has(time))").filter({hasText:"Найти работу"}).waitFor();
  assert.equal(await memory.count(), 0);
  await board.getByRole("button",{name:"All",exact:true}).click();
  const car = board.getByRole("button",{name:"Buy a car",exact:true});
  for (let i=0;i<2;i++) {
    await car.click();
    await editor.getByRole("button",{name:"Mark fulfilled"}).click();
    await editor.getByRole("button",{name:"Yes, it did!"}).click();
    const fulfilled = board.getByRole("button",{name:/Fulfilled/});
    await fulfilled.waitFor();
    assert.equal(await board.locator(".cell").count(),3);
    if (!i) {
      await p.screenshot({path:"test-results/wish-fulfilled.png"});
      for (const [title, size] of [["Найти работу","Large"],["Get my driver's license","Small"],["Visit the Maldives","Medium"]]) {
        const tile = board.locator(".cell").filter({hasText:title});
        await tile.locator(".open").click();
        await editor.getByRole("button",{name:"More actions"}).click();
        await editor.getByRole("button",{name:size,exact:true}).click();
        await editor.waitFor({state:"hidden"});
        await board.locator(".cell").nth(2).waitFor();
      }
      const sizes = await board.locator(".cell").evaluateAll(cells =>
        cells.map(el => [el.querySelector("strong").textContent, el.clientWidth, el.clientHeight]));
      assert.ok(sizes.every(([,w,h]) => w >= 140 && h >= 140));
      assert.deepEqual(sizes.sort((a,b) => b[1]*b[2] - a[1]*a[2]).map(row => row[0]),
        ["Найти работу","Visit the Maldives","Get my driver's license"]);
      await p.screenshot({path:"test-results/trio-mobile.png"});
      await p.setViewportSize({width:1670,height:960});
      await p.waitForTimeout(250);
      await p.screenshot({path:"test-results/trio-desktop.png"});
      const divider = board.locator(".divider.y");
      const bounds = await divider.boundingBox();
      const leftTile = board.locator(".cell").filter({hasText:"Найти работу"});
      const bottomTile = board.locator(".cell").filter({hasText:"Get my driver's license"});
      const leftBox = await leftTile.boundingBox(), bottomBox = await bottomTile.boundingBox();
      const mx = bounds.x+bounds.width/2, my = bounds.y+bounds.height/2;
      await p.mouse.move(mx,my);
      await p.mouse.down();
      await p.mouse.move(mx+40,my+80,{steps:8});
      await p.mouse.up();
      await p.mouse.move(0,0);
      assert.deepEqual(await leftTile.boundingBox(),leftBox);
      const smaller = await bottomTile.boundingBox();
      assert.equal(smaller.width,bottomBox.width);
      assert.equal(smaller.height,bottomBox.height-80);
      assert.equal(await board.locator(".split-menu:popover-open").count(),0);
      await p.screenshot({path:"test-results/split-desktop.png"});
      await board.getByRole("button",{name:"Private", exact:true}).click();
      await board.getByRole("button",{name:"All", exact:true}).click();
      assert.deepEqual(await bottomTile.boundingBox(),smaller);
      await divider.press("ArrowUp");
      assert.equal((await bottomTile.boundingBox()).height,smaller.height+12);
      await divider.click();
      await board.getByRole("button",{name:"Auto",exact:true}).click();
      assert.deepEqual(await bottomTile.boundingBox(),bottomBox);

      await board.getByRole("button",{name:"Private", exact:true}).click();
      await p.waitForTimeout(250);
      await p.screenshot({path:"test-results/wish-mixed.png"});
      await fulfilled.click();
      assert.equal(await memory.locator("strong").innerText(),"Buy a car");
      await memory.click();
      await editor.getByRole("button",{name:"Return to board"}).click();
      await editor.getByRole("button",{name:"Restore"}).click();
      await car.waitFor();
    }
  }
  const job = board.locator(".cell").filter({hasText:"Найти работу"});
  await job.locator(".open").click();
  await editor.getByRole("button",{name:"Mark fulfilled"}).click();
  await editor.getByLabel("Date fulfilled").fill("2024-06-01");
  await editor.getByRole("button",{name:"Yes, it did!"}).click();
  await board.getByRole("button",{name:/Fulfilled.*2/}).click();
  await board.locator(".replay").click();
  const slide = editor.locator(".story-stage strong");
  assert.equal(await slide.innerText(),"Найти работу");
  await p.keyboard.press("ArrowRight");
  assert.equal(await slide.innerText(),"Buy a car");
  await editor.getByLabel("Previous wish").click();
  assert.equal(await slide.innerText(),"Найти работу");
  await editor.locator(".close").click();
  await job.locator(".open").click();
  await editor.getByRole("button",{name:"Return to board"}).click();
  await editor.getByRole("button",{name:"Restore"}).click();
  await board.locator(".cell:not(:has(time))").filter({hasText:"Найти работу"}).waitFor();
  await p.goBack();
  await board.waitFor({state:"detached"});
  await p.setViewportSize({ width: 1400, height: 900 });
  await p.evaluate((old) => {
    for (const k of Object.keys(localStorage))
      if (k.startsWith("hourzo.mobile.")) localStorage.removeItem(k);
    for (const [k, v] of old) localStorage.setItem(k, v);
  }, mobile);
  await p.goForward();
  await wait();
  await p.reload();
  await wait();
  assert.equal(await board.locator(".cell").count(), 3);
  await board.getByRole("button",{name:"Найти работу",exact:true}).waitFor();
  await board.getByRole("button", { name: "Shared", exact: true }).click();
  assert.equal(await board.locator(".cell").count(), 2);
  await p.locator("header nav button").first().click();
  await p
    .locator("#board .bar")
    .filter({ hasText: "Visit the Maldives" })
    .first()
    .click();
  const visit = p.locator('[data-planner-root] form[slot="event"]');
  await visit.waitFor();
  assert.equal(await visit.locator(".planTitle input").inputValue(), "Visit the Maldives");
  await p.click("#eventWishes");
  await editor
    .getByRole("button", { name: "Visit the Maldives", exact: true })
    .waitFor();
  await editor.locator(".close").click();
  await p.locator("dialog.board > header .close").click();
  await p.keyboard.press("Escape");
}

export async function checkFamilyWishes(owner, member) {
  for (const user of [member, owner]) {
    const page = await user.context().newPage();
    page.setDefaultTimeout(10000);
    try {
      await page.goto(new URL("/?year=2027&view=wishes",user.url()).href);
      const tile = page.locator("section.board .cell").filter({hasText:"Visit the Maldives"});
      const editor = page.locator("dialog.editor");
      await tile.locator(".open").click();
      if (user === member) {
        assert.equal(await page.getByText("Найти работу",{exact:true}).count(),0);
        for (const [i,label] of ["Support","Me too","Offer help"].entries()) {
          await editor.getByRole("button",{name:label,exact:true}).click();
          if (i===2) {
            await editor.getByPlaceholder("How can you help?").fill("I can book tickets");
            await editor.screenshot({path:"test-results/family-wish-member.png"});
            await editor.getByRole("button",{name:"Offer to family"}).click();
          }
          await editor.waitFor({state:"hidden"});
          await tile.getByText(new RegExp("Responses · "+(i+1))).waitFor();
          if (i<2) await tile.locator(".open").click();
        }
      } else {
        await editor.getByText(/I can book tickets/).waitFor();
        assert.equal(await editor.locator(".response-summary").count(),3);
        await editor.screenshot({path:"test-results/family-wish-owner.png"});
      }
    } finally {
      await page.close();
    }
  }
}
