import { expect, test } from "@playwright/test";
// Explicit opt-in only: this test sends uniquely labelled messages to the real backend.
test("real backend: two users join, exchange events and refresh without history", async ({
  browser,
  page,
}, testInfo) => {
  test.setTimeout(90000);
  const context = await browser.newContext();
  const other = await context.newPage();
  const content = `[AWA-131 system verification ${Date.now()}]`;
  const consoleErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  other.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  try {
    for (const [target, nickname] of [
      [page, "test-host"],
      [other, "test-member"],
    ] as const) {
      await target.goto("/");
      await target.getByLabel("暱稱", { exact: true }).fill(nickname);
      await target
        .getByLabel("身份別", { exact: true })
        .selectOption(nickname === "test-host" ? "host" : "member");
      await target
        .getByRole("button", { name: "加入聊天室", exact: true })
        .click();
      await expect(target.getByRole("status")).toHaveText("已加入聊天室", {
        timeout: 60000,
      });
    }
    await page.getByLabel("訊息內容", { exact: true }).fill(content);
    await page.getByLabel("訊息內容", { exact: true }).press("Enter");
    await expect(other.getByRole("log")).toContainText(content);
    const reply = `${content} reply`;
    await other.getByLabel("訊息內容", { exact: true }).fill(reply);
    await other.getByLabel("訊息內容", { exact: true }).press("Enter");
    await expect(page.getByRole("log")).toContainText(reply);
    await page.reload();
    await expect(page.getByRole("article")).toHaveCount(0);
  } finally {
    await testInfo.attach("real-backend-console", {
      body: JSON.stringify(consoleErrors, null, 2),
      contentType: "application/json",
    });
    await context.close();
  }
});
