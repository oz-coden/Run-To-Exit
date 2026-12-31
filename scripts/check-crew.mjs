import { chromium } from "@playwright/test";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const errors = [];
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e.message);
  });
  if (process.env.RENDERER === "canvas2d")
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "gpu", { get: () => undefined });
      for (const proto of [
        HTMLCanvasElement.prototype,
        OffscreenCanvas.prototype,
      ]) {
        const orig = proto.getContext;
        proto.getContext = function (t, ...args) {
          return t.includes("webgl")
            ? null
            : Reflect.apply(orig, this, [t, ...args]);
        };
      }
    });
  const at = (s) => page.locator(s);
  const click = (s) => at(s).click();
  const start = async (n) => {
    await click(`#app:not([inert]) #levels button:nth-child(${n - 2})`);
    await at("#app:not([inert]) #step").waitFor();
    assert.equal(await at(".lane").count(), n);
  };
  const steps = (n) =>
    page.evaluate((n) => {
      for (let i = 0; i < n; i++) document.querySelector("#step").click();
    }, n);
  const example = async (fail = false) => {
    await click("#help");
    await click(fail ? "#failCase" : "#solveCase");
  };
  await page.goto(pathToFileURL("crew-preview/Run-To-Exit-Crew.html").href);
  for (const n of [3, 4]) {
    await start(n);
    const last = n === 3 ? "C" : "D";
    await click("#" + last.toLowerCase() + " .person");
    await click('[data-dir="right"]');
    assert.equal(
      await at(`[data-key="${last}1"]`).getAttribute("aria-label"),
      last + "、ステップ1、右へ1歩",
    );
    await click("#a .person");
    await click("#detail");
    await at("#kind").selectOption("until");
    await at("#condition").selectOption("escaped");
    await at("#actorTarget").selectOption(last);
    await click("#form button");
    await click('[data-key="A1"]');
    await click("#detail");
    assert.equal(await at("#actorTarget").inputValue(), last);
    await page.keyboard.press("Escape");
    await example(true);
    await steps(2);
    assert.equal(await at("#phase").textContent(), "衝突で停止");
    await click("#again");
    await example();
    for (const [width, height] of [
      [320, 740],
      [390, 844],
      [844, 390],
      [1440, 1000],
    ]) {
      await page.setViewportSize({ width, height });
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(210);
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      );
      if (width <= 390)
        assert.ok(
          await page.evaluate(
            () =>
              document.querySelector("#devices button").getBoundingClientRect()
                .bottom <= innerHeight,
          ),
          "Device control outside viewport",
        );
      if (process.env.SNAPSHOTS)
        await page.screenshot({
          path: `crew-preview/${n}-${width}.png`,
          fullPage: true,
        });
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await steps(2);
    await click("#home");
    await at("#app:not([inert]) #levels").waitFor();
    await page.reload();
    await start(n);
    assert.equal(await at("#stepnum").textContent(), "02");
    await click("#rewind");
    assert.equal(await at("#stepnum").textContent(), "01");
    await click("#edit");
    await click("#" + last.toLowerCase() + " .person");
    await click("#wait");
    await click("#apply");
    await steps(12);
    assert.equal(await at("#phase").textContent(), "全員脱出！");
    await click("#home");
    console.log(n, "crew OK");
  }
  await at("#app:not([inert]) #levels").waitFor();
  await page.reload();
  await at("#app:not([inert]) #levels").waitFor();
  assert.equal(await at("#levels button.done").count(), 2);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
