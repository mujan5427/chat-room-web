import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test";
const controlURL = "http://127.0.0.1:4100/__control";
async function control(request: APIRequestContext, data: unknown) {
  expect((await request.post(controlURL, { data })).ok()).toBe(true);
}
async function join(page: Page, nickname = "范范", identity = "member") {
  await page.goto("/");
  await page.getByLabel("暱稱", { exact: true }).fill(nickname);
  await page.getByLabel("身份別", { exact: true }).selectOption(identity);
  await page.getByRole("button", { name: "加入聊天室", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("已加入聊天室");
}
const composer = (page: Page) =>
  page.getByRole("textbox", { name: "訊息內容" });
const message = (messageId: string, createdAt: string) => ({
  messageId,
  roomId: "room-123",
  content: messageId,
  createdAt,
  sender: { nickname: "broadcast", identity: "host" },
});
test.beforeEach(async ({ request }) => {
  await control(request, { reset: true });
});

test("two independent contexts exchange broadcasts exactly once and refresh starts empty", async ({
  browser,
  page,
}) => {
  const context = await browser.newContext();
  const other = await context.newPage();
  try {
    await join(page, "host-user", "host");
    await join(other, "member-user");
    await composer(page).fill("host says hello");
    await composer(page).press("Enter");
    await expect(page.getByRole("article")).toHaveCount(1);
    await expect(other.getByRole("article")).toHaveCount(1);
    await expect(other.getByRole("article")).toContainText("host-user");
    await composer(other).fill("member replies");
    await composer(other).press("Enter");
    await expect(page.getByRole("article")).toHaveCount(2);
    await expect(other.getByRole("article")).toHaveCount(2);
    await expect(page.locator(".sender-name.host-name")).toHaveText(
      "host-user",
    );
    await expect(page.locator(".sender-name.member-name")).toHaveText(
      "member-user",
    );
    await page.reload();
    await expect(page.getByRole("article")).toHaveCount(0);
    await expect(composer(page)).toBeDisabled();
    await expect(page.getByLabel("暱稱", { exact: true })).toHaveValue("");
  } finally {
    await context.close();
  }
});

test("@input keyboard, composition, duplicate submit and edits during delayed ack", async ({
  page,
  request,
}) => {
  await join(page);
  await control(request, { faults: { send: "delay" } });
  const input = composer(page);
  await input.fill("中文選字");
  await input.focus();
  await input.dispatchEvent("compositionstart");
  await input.dispatchEvent("keydown", { key: "Enter", isComposing: true });
  await input.dispatchEvent("compositionend", { data: "中文選字" });
  await input.dispatchEvent("keydown", {
    key: "Enter",
    isComposing: false,
    keyCode: 229,
  });
  let stats = (await (await request.get(controlURL)).json()) as {
    requests: { event: string }[];
  };
  expect(stats.requests.filter((r) => r.event === "message:send")).toHaveLength(
    0,
  );
  await input.press("Shift+Enter");
  await expect(input).toHaveValue("中文選字\n");
  await input.press("Enter");
  await input.press("Enter");
  await expect(input).toBeFocused();
  await expect(input).toBeEnabled();
  await expect(
    page.getByRole("button", { name: "傳送中", exact: true }),
  ).toBeDisabled();
  await input.fill("等待中的新草稿");
  await expect
    .poll(
      async () =>
        ((await (await request.get(controlURL)).json()) as { pending: number })
          .pending,
    )
    .toBe(1);
  await control(request, { release: true });
  await expect(page.getByRole("article")).toHaveCount(1);
  await expect(input).toHaveValue("等待中的新草稿");
  await expect(input).toBeFocused();
  stats = (await (await request.get(controlURL)).json()) as {
    requests: { event: string }[];
  };
  expect(stats.requests.filter((r) => r.event === "message:send")).toHaveLength(
    1,
  );
  await control(request, { faults: { send: "success" } });
  await input.press("Enter");
  await expect(input).toHaveValue("");
  await expect(page.getByRole("article")).toHaveCount(2);
});

test("@input real timeout and server failure keep draft and focus for explicit retry", async ({
  page,
  request,
}) => {
  await join(page);
  await control(request, { faults: { send: "omit" } });
  const input = composer(page);
  await input.fill("keep this draft");
  await input.press("Enter");
  await expect(
    page.getByRole("region", { name: "多人聊天室" }).getByRole("alert"),
  ).toContainText("傳送逾時", { timeout: 15000 });
  await expect(input).toHaveValue("keep this draft");
  await expect(input).toBeFocused();
  await control(request, { faults: { send: "reject", error: "明確拒絕" } });
  await input.press("Enter");
  await expect(
    page.getByRole("region", { name: "多人聊天室" }).getByRole("alert"),
  ).toHaveText("明確拒絕");
  await expect(input).toBeFocused();
  await control(request, { faults: { send: "success" } });
  await input.press("Enter");
  await expect(input).toHaveValue("");
  await expect(page.getByRole("article")).toHaveCount(1);
});

test("join rejection, malformed reply and no optimistic message from successful ack", async ({
  page,
  request,
}) => {
  await control(request, { faults: { join: "reject", error: "拒絕加入" } });
  await page.goto("/");
  await page.getByLabel("暱稱", { exact: true }).fill("member");
  await page.getByRole("button", { name: "加入聊天室", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "多人聊天室" }).getByRole("alert"),
  ).toHaveText("拒絕加入");
  await expect(composer(page)).toBeDisabled();
  await control(request, { faults: { join: "malformed" } });
  await page.getByRole("button", { name: "加入聊天室", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "多人聊天室" }).getByRole("alert"),
  ).toContainText("無法確認加入結果");
  await control(request, { faults: { join: "success", broadcast: false } });
  await page.getByRole("button", { name: "加入聊天室", exact: true }).click();
  await expect(composer(page)).toBeEnabled();
  await composer(page).fill("ack-only");
  await composer(page).press("Enter");
  await expect(composer(page)).toHaveValue("");
  await expect(page.getByRole("article")).toHaveCount(0);
});

test("disconnect preserves loaded messages and draft, rejoins before enabling send, never replays", async ({
  page,
  request,
}) => {
  await join(page, "saved-profile", "host");
  await composer(page).fill("already loaded");
  await composer(page).press("Enter");
  await expect(page.getByRole("article")).toHaveCount(1);
  await composer(page).fill("unsent draft");
  await control(request, { faults: { offline: true, join: "delay" } });
  await expect(composer(page)).toBeDisabled();
  await expect(composer(page)).toHaveValue("unsent draft");
  await control(request, {
    messages: [message("offline-only", "2026-11-26T00:00:00Z")],
    faults: { offline: false },
  });
  await expect(page.getByRole("status")).toHaveText("正在加入聊天室");
  await expect(composer(page)).toBeDisabled();
  await expect
    .poll(
      async () =>
        ((await (await request.get(controlURL)).json()) as { pending: number })
          .pending,
    )
    .toBe(1);
  await control(request, { release: true });
  await expect(composer(page)).toBeEnabled();
  await expect(page.getByRole("article")).toHaveCount(1);
  await expect(composer(page)).toHaveValue("unsent draft");
  const stats = (await (await request.get(controlURL)).json()) as {
    requests: { event: string; payload: unknown; transport: string }[];
  };
  expect(stats.requests.filter((r) => r.event === "message:send")).toHaveLength(
    1,
  );
  expect(stats.requests.filter((r) => r.event === "room:join")).toHaveLength(2);
  expect(stats.requests.at(-1)).toMatchObject({
    payload: { nickname: "saved-profile", identity: "host" },
    transport: "websocket",
  });
});

test("duplicate, out-of-order and malformed broadcasts are validated in the browser", async ({
  page,
  request,
}) => {
  await join(page);
  const a = message("a", "2026-11-26T00:00:00Z");
  await control(request, {
    messages: [
      message("z", "2026-11-26T00:01:00Z"),
      message("b", a.createdAt),
      a,
      a,
      { bad: true },
    ],
  });
  await expect(page.locator(".message-content")).toHaveText(["a", "b", "z"]);
  await expect(
    page.getByRole("region", { name: "多人聊天室" }).getByRole("alert"),
  ).toContainText("無法辨識");
});

for (const viewport of [
  { width: 390, height: 667 },
  { width: 820, height: 667 },
]) {
  test(`@layout @input accessible retry with long error and 140px textarea at ${viewport.width}`, async ({
    page,
    request,
  }) => {
    await page.setViewportSize(viewport);
    await join(page);
    const input = composer(page);
    await input.evaluate((node) => {
      (node as HTMLTextAreaElement).style.height = "140px";
    });
    expect(
      await input.evaluate((node) => node.getBoundingClientRect().height),
    ).toBe(140);
    await control(request, {
      faults: {
        send: "reject",
        error: "後端暫時拒絕，請保留內容並重試。".repeat(20),
      },
    });
    await input.fill("retry me\nsecond line");
    await input.press("Enter");
    await expect(
      page.getByRole("region", { name: "多人聊天室" }).getByRole("alert"),
    ).toContainText("後端暫時拒絕");
    await input.scrollIntoViewIfNeeded();
    await expect(input).toBeInViewport();
    await expect(input).toHaveValue("retry me\nsecond line");
    const send = page.getByRole("button", { name: "送出訊息", exact: true });
    await send.scrollIntoViewIfNeeded();
    await expect(send).toBeInViewport();
    // Real hit testing during click detects overflow clipping and interception.
    await control(request, { faults: { send: "success" } });
    await input.fill("edited retry");
    await send.click();
    await expect(input).toHaveValue("");
    await expect(page.getByRole("article")).toContainText("edited retry");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  });
}
