import { expect, test, type Page } from "@playwright/test";

const id = "123456789012345678";
const invitee = "123456789012345680";
const grants = [
  "roles.read",
  "roles.write",
  "temporary.read",
  "temporary.write",
  "moderation.read",
  "moderation.member",
  "automod.view",
  "automod.words",
  "announcement.publish",
  "announcement.embed",
  "announcement.history",
  "verification.view",
  "verification.search",
  "verification.nickname",
  "configure",
  "audit.read",
  "channels.read",
  "channels.manage",
];
const empty = { items: [], more: false };
async function install(
  page: Page,
  authorized = true,
  identity = "administrator",
) {
  const requests: { route: string; body: Record<string, unknown> }[] = [];
  let failOverview = false;
  await page.route("**/api/v1/management/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.split("/").slice(4).join("/");
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON();
      requests.push({ route: path, body });
      const data =
        path === "operations"
          ? {
              id: "mock-operation",
              status: body.action === "timeout" ? "pending" : "successful",
            }
          : path === "operations/confirm"
            ? { status: "successful" }
            : path === "registrations/prepare"
              ? { token: "mock-token", name: "TankiOne" }
              : undefined;
      await route.fulfill(data ? { json: data } : { status: 204 });
      return;
    }
    if (path === "session" && !authorized) {
      await route.fulfill({ status: 401, json: { error: "signedOut" } });
      return;
    }
    if (path === "overview" && failOverview) {
      failOverview = false;
      await route.fulfill({ status: 503, json: { error: "unavailable" } });
      return;
    }
    const fixtures: Record<string, unknown> = {
      session: {
        user: { id, displayName: "Staff Fixture" },
        guild: "Fixture Guild",
        language: "en",
        csrf: "fixture",
        grants,
        manageChannels: true,
        writeChannels: true,
        portalOwner: identity === "administrator",
        identity,
      },
      overview: {
        members: 12,
        cases: 2,
        temporary: 1,
        gateway: true,
        database: true,
        readiness: true,
        activity: [],
      },
      "overview/trends": { cases: null, registrations: null },
      developer: {
        gateway: true,
        database: true,
        api: true,
        readiness: true,
        uptimeSeconds: 42,
      },
      players: url.searchParams.has("q")
        ? {
            items: [
              {
                id,
                displayName: "Tanki Fellow",
                username: "fellow",
                nickname: "TankiOne",
              },
            ],
            more: false,
          }
        : empty,
      ["player/" + id]: {
        id,
        displayName: "Tanki Fellow",
        username: "fellow",
        roles: [],
        timeoutUntil: null,
        historyMore: url.searchParams.get("page") !== "1",
        cases: [
          {
            id,
            number: url.searchParams.get("page") === "1" ? "11" : "12",
            action: "warn",
          },
        ],
        registration: {
          name: "TankiOne",
          source: "self_reported",
          status: "verified",
        },
      },
      "announcement-destinations": [{ id, name: "esports" }],
      roles: {
        items: [
          {
            id,
            name: "Caster",
            color: "#a99bff",
            position: 2,
            permissions: [],
          },
          {
            id: "123456789012345679",
            name: "Analyst",
            color: "#bbeeff",
            position: 1,
            permissions: [],
          },
        ],
        more: false,
      },
      channels: { items: [{ id, name: "esports", position: 1 }], more: false },
      channel: {
        id,
        name: "esports",
        type: "GuildText",
        position: 1,
        canEdit: true,
        canPosition: true,
        topic: "Tournament updates",
        interval: 0,
        permissions: ["ViewChannel"],
        overwrites: [],
      },
      automod: { revision: 1, mode: "disabled", policy: { words: [] } },
      "automod/stats": { today: 0, week: 0, month: 0 },
      "staff-directory": {
        items: [
          { id: invitee, displayName: "Staff Fixture", roles: [], grants },
        ],
      },
      "staff-activity": { ...empty, cases: 2, announcements: 1, temporary: 0 },
      "staff-account": { account: null },
      "staff-roles": { items: [], capabilities: ["roles.read"] },
      "staff-member-policy": { items: [], grants: [] },
      staff: { ...empty, capabilities: ["roles.read"] },
      "verification-setup": {},
    };
    await route.fulfill({ json: fixtures[path] ?? empty });
  });
  await page.goto("/");
  return {
    requests,
    failNextOverview: () => {
      failOverview = true;
    },
  };
}
const nav = (page: Page, text: string) =>
  page.getByRole("navigation").getByRole("button", { name: text, exact: true });

test("search reveals authorized members and Developer Console is available only to the developer", async ({
  page,
}) => {
  await install(page);
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await expect(nav(page, "Developer Console")).toHaveCount(0);
  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog", { name: "Search workspaces" });
  await palette.getByRole("searchbox").fill("fellow");
  await palette.getByRole("button", { name: /Tanki Fellow/ }).click();
  await expect(
    page.getByRole("heading", { name: "Player profile" }),
  ).toBeVisible();
  await page.unrouteAll();
  await install(page, true, "developer");
  await nav(page, "Developer Console").click();
  await expect(page.getByText("Management API", { exact: true })).toBeVisible();
  await expect(nav(page, "Staff Members")).toHaveCount(0);
});

test("command palette opens Role Studio and drag-and-drop stages an audited reorder", async ({
  page,
}) => {
  const { requests } = await install(page);
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog", { name: "Search workspaces" });
  await palette.getByRole("searchbox").fill("roles");
  await palette.getByRole("button", { name: "Roles", exact: true }).click();
  const studio = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Role hierarchy" }) })
    .last();
  await studio
    .getByRole("listitem")
    .filter({ hasText: "Caster" })
    .dragTo(studio.getByRole("listitem").filter({ hasText: "Analyst" }));
  await expect(
    studio.getByRole("spinbutton", { name: "Position" }),
  ).toHaveValue("1");
  expect(requests).toEqual([]);
  await studio
    .getByRole("textbox", { name: "Reason" })
    .fill("Place the caster below analysts");
  page.once("dialog", (dialog) => void dialog.accept());
  await studio.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .poll(() => requests[0])
    .toMatchObject({
      route: "role",
      body: { action: "position", target: id, position: 1, confirmed: true },
    });
});

test("signed-out users see the Discord sign-in and mobile staff can switch languages and theme", async ({
  page,
}) => {
  await install(page, false);
  await expect(
    page.getByRole("link", { name: "Sign in with Discord" }),
  ).toBeVisible();
  await page.unrouteAll();
  await page.setViewportSize({ width: 390, height: 844 });
  const fixture = await install(page);
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await page.getByRole("button", { name: "Toggle navigation" }).click();
  await nav(page, "Players").click();
  await expect(page.getByRole("heading", { name: "Players" })).toBeVisible();
  await page.locator(".account-menu summary").click();
  await page.getByLabel("Language", { exact: true }).selectOption("ru");
  await expect(page.locator("html")).toHaveAttribute("lang", "ru");
  await page.locator("#language").selectOption("az");
  await expect(page.locator("html")).toHaveAttribute("lang", "az");
  await page.getByRole("button", { name: "Açıq mövzu" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.getByRole("button", { name: "Tünd mövzu" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(fixture.requests.map((entry) => entry.body.language)).toEqual([
    "ru",
    "az",
  ]);
});

test("player search, moderation confirmation, and role assignment use the corresponding workflows", async ({
  page,
}) => {
  const { requests } = await install(page);
  await nav(page, "Players").click();
  await page
    .getByRole("textbox", { name: /Discord username/ })
    .fill("TankiOne");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await page.getByRole("button", { name: "Tanki Fellow" }).click();
  await expect(page.getByText(/Player-reported nickname/)).toBeVisible();
  const profile = page
    .locator("section")
    .filter({
      has: page.getByRole("heading", { name: "Player profile" }),
    })
    .last();
  await profile.locator("summary").filter({ hasText: "Moderation" }).click();
  await expect(profile.getByText(/#12/)).toBeVisible();
  await profile.getByRole("button", { name: "Next", exact: true }).click();
  await expect(profile.getByText(/#11/)).toBeVisible();
  await nav(page, "Moderation").click();
  await page
    .getByRole("combobox", { name: "Action", exact: true })
    .selectOption("timeout");
  await page.getByLabel("Target ID", { exact: true }).fill(id);
  await page.getByLabel("Duration", { exact: true }).fill("5");
  await page.getByLabel("Reason", { exact: true }).fill("Isolated test");
  await page.getByRole("button", { name: "Review action" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Confirm", exact: true })
    .click();
  await expect(page.getByText("Action completed.")).toBeVisible();
  await nav(page, "Roles").click();
  const operation = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "New action" }) })
    .last();
  await operation.getByLabel("Target ID", { exact: true }).fill(id);
  await operation.getByLabel("Role ID", { exact: true }).fill(id);
  await operation
    .getByLabel("Reason", { exact: true })
    .fill("Isolated role test");
  await operation.getByRole("button", { name: "Review action" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Confirm", exact: true })
    .click();
  await expect(page.getByText("Action completed.")).toBeVisible();
  await nav(page, "Temporary roles").click();
  const temporary = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "New action" }) })
    .last();
  await temporary
    .getByRole("textbox", { name: "Target ID", exact: true })
    .fill(id);
  await temporary
    .getByRole("textbox", { name: "Role ID", exact: true })
    .fill(id);
  await temporary
    .getByRole("spinbutton", { name: "Duration", exact: true })
    .fill("5");
  await temporary
    .getByRole("textbox", { name: "Reason", exact: true })
    .fill("Fixture temporary role");
  await temporary.getByRole("button", { name: "Review action" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Confirm", exact: true })
    .click();
  await expect(temporary.getByText("Action completed.")).toBeVisible();
  expect(requests.at(-1)?.body).toMatchObject({
    action: "temp",
    target: id,
    roleId: id,
  });
  expect(requests.map((entry) => entry.route)).toEqual([
    "operations",
    "operations/confirm",
    "operations",
    "operations",
  ]);
});

test("edits an embed and a visual Auto Moderation dictionary using fixture requests", async ({
  page,
}) => {
  const { requests } = await install(page);
  page.on("dialog", (dialog) => dialog.accept());
  await nav(page, "Announcements").click();
  await page
    .getByRole("combobox", { name: "Mode", exact: true })
    .selectOption("embed");
  await page.getByLabel("Title", { exact: true }).fill("Finals");
  await page.getByRole("button", { name: "Add field" }).click();
  const field = page.getByRole("group", { name: "Embed field 1" });
  await field.getByLabel("Name", { exact: true }).fill("Schedule");
  await field.getByLabel("Value", { exact: true }).fill("**Friday**");
  await expect(
    page.locator(".announcement-preview").getByText("Friday", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("combobox", { name: "Channel", exact: true })
    .selectOption(id);
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByText("Action completed.")).toBeVisible();
  await nav(page, "Auto Moderation").click();
  await page.getByRole("button", { name: "Add entry" }).click();
  await page.getByLabel("Term", { exact: true }).fill("fixture-word");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .poll(() => requests.map((entry) => entry.route))
    .toEqual(["announcements", "automod/policy"]);
});

test("staff onboarding, staff inspection, and dashboard retry stay within isolated fixtures", async ({
  page,
}) => {
  const fixture = await install(page);
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await expect(page.getByText("Discord members")).toBeVisible();
  fixture.failNextOverview();
  await page.getByRole("button", { name: "Refresh" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "Service unavailable",
  );
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByText("Discord members")).toBeVisible();
  await expect(nav(page, "Registrations")).toHaveCount(0);
  await nav(page, "Staff Members").click();
  await page
    .getByRole("button", { name: "Staff Fixture", exact: true })
    .click();
  await expect(
    page.getByText(/Capability · .*Inspect Discord roles/),
  ).toBeVisible();
  const account = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Invite staff member" }) })
    .last();
  await account.getByRole("button", { name: "Next" }).click();
  await account.getByRole("switch", { name: "Dashboard access" }).check();
  await account.getByRole("button", { name: "Next" }).click();
  page.once("dialog", (dialog) => void dialog.accept());
  await account.getByRole("button", { name: "Invite staff member" }).click();
  await expect
    .poll(() => fixture.requests.at(-1))
    .toMatchObject({
      route: "staff-account",
      body: {
        id: invitee,
        status: "invited",
        title: "Staff",
        web: true,
        bot: false,
        confirmed: true,
      },
    });
});

test("channel details and confirmed topic edits use the channel management endpoint", async ({
  page,
}) => {
  const { requests } = await install(page);
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.getByRole("button", { name: "Toggle navigation" }).click();
  await nav(page, "Channels").click();
  await page.getByRole("button", { name: "esports", exact: true }).click();
  await expect(page.getByText("ViewChannel", { exact: true })).toBeVisible();
  await page
    .getByRole("textbox", { name: "Topic", exact: true })
    .fill("Cup schedule");
  await page
    .getByRole("textbox", { name: "Reason", exact: true })
    .fill("Update schedule for the fixture");
  const confirmation = page
    .waitForEvent("dialog")
    .then((dialog) => dialog.accept());
  await page.getByRole("button", { name: /Edit channel/i }).click();
  await confirmation;
  await expect(page.getByText("Action completed.")).toBeVisible();
  expect(requests).toEqual([
    {
      route: "channel",
      body: {
        id: expect.any(String),
        action: "edit",
        target: id,
        name: "esports",
        topic: "Cup schedule",
        interval: 0,
        reason: "Update schedule for the fixture",
        confirmed: true,
      },
    },
  ]);
});
