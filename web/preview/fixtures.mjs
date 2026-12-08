import { Buffer } from "node:buffer";
import { randomUUID } from "node:crypto";

const player = {
  id: "123456789012345678",
  name: "TankiOne",
  displayName: "Tanki One",
  username: "tanki-one",
  nickname: "TankiOne",
};
const role = {
  id: "123456789012345679",
  name: "Tournament player",
  position: 10,
  color: "#FF874A",
};
const channel = {
  id: "123456789012345680",
  name: "tournament-news",
  type: "GuildText",
  position: 1,
  topic: "Local tournament announcements",
  interval: 0,
  canEdit: true,
  canPosition: true,
  permissions: ["ViewChannel", "ManageChannels", "ManageRoles"],
  overwrites: [],
};
const grants = [
  "configure",
  "audit.read",
  "roles.read",
  "roles.write",
  "temporary.read",
  "temporary.write",
  "moderation.read",
  "moderation.member",
  "moderation.channel",
  "channels.read",
  "channels.manage",
  "automod.view",
  "automod.words",
  "automod.language",
  "automod.rules",
  "automod.punishment",
  "automod.logs",
  "automod.mode",
  "automod.evidence",
  "automod.exemptions",
  "automod.history",
  "automod.review",
  "automod.simulate",
  "announcement.publish",
  "announcement.embed",
  "announcement.history",
  "announcement.edit",
  "announcement.delete",
  "announcement.templates",
  "announcement.settings",
  "verification.view",
  "verification.search",
  "verification.nickname",
  "verification.recover",
  "verification.reset",
  "verification.restrict",
  "verification.history",
  "verification.settings",
];

const list = (items = []) => ({ items, more: false });
const now = () => new Date().toISOString();
const passive = { enabled: true, action: "review", severity: 1 };
const defaultPolicy = {
  mode: "disabled",
  rules: {
    words: passive,
    language: passive,
    spam: passive,
    links: passive,
    mentions: passive,
  },
  words: [],
  language: {
    channels: {},
    minimum: 24,
    confidence: 0.8,
    gaming: ["gg", "wp"],
  },
  spam: {
    window: 12,
    messages: 8,
    identical: 4,
    similar: 5,
    repeat: 14,
    lines: 12,
    links: 4,
    emoji: 15,
    caps: 30,
  },
  links: {
    allow: [],
    block: [],
    invites: [],
    blockInvites: false,
    allowOnly: false,
    suspicious: false,
    destinations: [],
  },
  mentions: { users: 6, roles: 4, everyone: false, here: false },
  punishment: [],
  channels: { include: [], exclude: [] },
  exemptions: {
    global: { users: [], roles: [], channels: [], categories: [], terms: [] },
  },
  settings: {
    aggressive: false,
    aggressiveReview: true,
    evidenceDays: 0,
    reminderUserSeconds: 60,
    reminderChannelSeconds: 20,
    reminderUsers: {},
    reminderChannels: {},
    reminderDeleteSeconds: 0,
  },
};
const duration = (value) => {
  const [, amount, unit] = /^(\d+)([smhdw])$/.exec(value) ?? [];
  return (
    Number(amount) *
    ({ s: 1, m: 60, h: 3600, d: 86400, w: 604800 }[unit] ?? 0) *
    1000
  );
};

export function previewApi(origin) {
  const category = {
    ...channel,
    id: "123456789012345682",
    name: "Tournament operations",
    type: "GuildCategory",
    position: 0,
    overwrites: [],
  };
  const channels = new Map([
    [category.id, category],
    [channel.id, { ...channel, parent: category.id, overwrites: [] }],
    [
      "123456789012345683",
      {
        ...channel,
        id: "123456789012345683",
        name: "Team briefing",
        type: "GuildVoice",
        position: 2,
        parent: category.id,
        overwrites: [],
      },
    ],
  ]);
  const communityId = "123456789012345690";
  channels.set(communityId, {
    ...category,
    id: communityId,
    name: "Community",
    position: 3,
  });
  for (const [index, name, type] of [
    [0, "match-results", "GuildForum"],
    [1, "server-announcements", "GuildAnnouncement"],
    [2, "team-voice", "GuildVoice"],
  ]) {
    const id = String(123456789012345691n + BigInt(index));
    channels.set(id, {
      ...channel,
      id,
      name,
      type,
      position: index + 4,
      parent: communityId,
      topic: "",
      overwrites: [],
    });
  }
  const roles = new Map([
    [role.id, { ...role, permissions: ["ViewChannel", "SendMessages"] }],
    [
      "123456789012345695",
      {
        id: "123456789012345695",
        name: "Tournament referee",
        position: 16,
        color: "#a99bff",
        hoist: true,
        permissions: ["ViewChannel", "ReadMessageHistory"],
      },
    ],
    [
      "123456789012345696",
      {
        id: "123456789012345696",
        name: "Broadcast team",
        position: 12,
        color: "#6bd7d3",
        permissions: ["ViewChannel", "Speak"],
      },
    ],
    [
      "123456789012345697",
      {
        id: "123456789012345697",
        name: "Community member",
        position: 3,
        color: "#929ab5",
        permissions: ["ViewChannel", "SendMessages"],
      },
    ],
  ]);
  const publications = new Map();
  const templates = new Map();
  const cases = [];
  const audit = [];
  const assignments = [];
  const registrationHistory = [];
  const registration = {
    id: player.id,
    name: player.nickname,
    source: "self_reported",
    status: "verified",
  };
  const staff = {
    id: "123456789012345681",
    displayName: "Demo owner",
    roles: [role],
    grants,
  };
  const sample = {
    id: randomUUID(),
    number: 1,
    action: "warn",
    actorId: staff.id,
    targetId: player.id,
    status: "successful",
    date: now(),
    source: "web",
    reason: "Demonstration case",
  };
  cases.push(sample);
  audit.push(sample);
  registrationHistory.push({
    id: randomUUID(),
    userId: player.id,
    action: "created",
    name: player.nickname,
    date: now(),
  });
  const session = {
    user: staff,
    guild: "Prime Tanki · DEMO DATA",
    language: "en",
    csrf: randomUUID(),
    manageChannels: true,
    writeChannels: true,
    grants,
  };
  const automod = {
    revision: 1,
    mode: "disabled",
    policy: globalThis.structuredClone(defaultPolicy),
  };
  const memberRoles = new Set([role.id]);
  const registrationSettings = { enabled: true };
  const verificationSetup = {
    verifyChannel: channel.id,
    verifyLogs: channel.id,
    entranceChannel: channel.id,
    rulesChannel: channel.id,
    verified: role.id,
    copy: {
      en: {
        welcome: "Welcome to the demo server.",
        rules: "Read the tournament rules before joining a match.",
        instructions: "Use your game nickname when you register.",
      },
    },
  };
  const rolePolicies = {
    items: [{ roleId: role.id, assignable: true, protectedRole: false }],
  };
  const staffPolicies = {
    items: [],
    capabilities: grants.filter(
      (grant) =>
        !["configure", "roles.write", "channels.manage"].includes(grant),
    ),
  };
  const identities = {
    moderator: {
      id: "123456789012345684",
      displayName: "Demo moderator",
      roles: [role],
      grants: [
        "roles.read",
        "channels.read",
        "moderation.read",
        "moderation.member",
        "automod.view",
        "audit.read",
      ],
    },
    commentator: {
      id: "123456789012345685",
      displayName: "Demo commentator",
      roles: [],
      grants: ["channels.read", "announcement.history"],
    },
    official: {
      id: "123456789012345698",
      displayName: "Tournament Official",
      roles: [],
      grants: ["moderation.read"],
    },
    staff: {
      id: "123456789012345699",
      displayName: "Staff",
      roles: [],
      grants: [],
    },
    guest: {
      id: "123456789012345700",
      displayName: "Unauthorized member",
      roles: [],
      grants: [],
    },
    suspended: {
      id: "123456789012345701",
      displayName: "Suspended staff",
      roles: [],
      grants: [],
    },
  };
  const individual = new Map();
  function effective(person) {
    const account = demoAccounts.get(person.id);
    const active = new Set(
      account?.roleId
        ? (demoRoles.get(account.roleId)?.grants ?? [])
        : person.grants,
    );
    for (const [cap, allowed] of individual.get(person.id) ?? []) {
      if (allowed) active.add(cap);
      else active.delete(cap);
    }
    return [...active];
  }
  const settings = {
    guild: session.guild,
    locale: "en",
    status: { gateway: false, database: false },
    playerDmActions: ["warn", "timeout"],
    logging: { categories: ["command-logs"], policies: [], destinations: [] },
    announcement: { destinations: [channel.id], log: channel.id },
  };
  let signedIn = true;
  let demoIdentity = "owner";
  const demoAccounts = new Map(
    Object.entries(identities)
      .filter(([name]) => name !== "guest")
      .map(([name, person]) => [
        person.id,
        {
          title: person.displayName,
          status: name === "suspended" ? "suspended" : "active",
          web: true,
          bot: false,
          expiresAt: null,
          note: "",
          roleId: null,
        },
      ]),
  );
  const demoRoles = new Map([
    [
      "00000000-0000-4000-8000-000000000001",
      {
        id: "00000000-0000-4000-8000-000000000001",
        name: "Tournament Official",
        description: "Tournament operations",
        color: "#a99bff",
        grants: ["moderation.read"],
      },
    ],
  ]);
  const developer = { ...staff, displayName: "Demo developer" };
  let lastRegistration;
  let timeoutUntil = null;

  return async (request, response, url, path) => {
    function json(status, data) {
      response.writeHead(status, {
        "content-type": "application/json",
        "cache-control": "no-store",
      });
      response.end(status === 204 ? undefined : JSON.stringify(data));
    }
    const param = (key) => url.searchParams.get(key);
    if (
      /^(?:registrations?|registration-history|registration-settings|verification-setup)(?:\/|$)/.test(
        path,
      )
    )
      return json(404, { error: "missing" });
    const historyPage = Math.max(0, Number(param("page")) || 0);
    const history = (rows) => rows.slice(historyPage * 5, historyPage * 5 + 5);
    const matching = (items) =>
      list(
        Number(param("page")) > 0
          ? []
          : items.filter(
              (item) =>
                !param("q") ||
                Object.values(item).some((value) =>
                  String(value)
                    .toLowerCase()
                    .includes(param("q").toLowerCase()),
                ),
            ),
      );
    const destinationList = () =>
      [...channels.values()].filter(
        (row) =>
          row.type === "GuildText" &&
          settings.announcement.destinations.includes(row.id),
      );
    if (request.method === "GET") {
      if (path === "auth/login") {
        signedIn = true;
        response.writeHead(303, { location: "/" }).end();
        return;
      }
      if (!signedIn) return json(401, { error: "signedOut" });
      const owner = demoIdentity === "owner";
      const technical = demoIdentity === "developer";
      if (path === "developer")
        return technical
          ? json(200, {
              gateway: false,
              database: false,
              api: true,
              readiness: false,
              demo: true,
            })
          : json(403, { error: "denied" });
      if (
        !owner &&
        [
          "staff",
          "staff-directory",
          "staff-activity",
          "staff-member-policy",
          "staff-account",
          "staff-roles",
          "role-policies",
        ].includes(path)
      )
        return json(403, { error: "denied" });
      if (path === "audit" && ["csv", "csv-range"].includes(param("format"))) {
        response.writeHead(200, {
          "content-type": "text/csv",
          "content-disposition": 'attachment; filename="demo-audit.csv"',
        });
        response.end(
          [
            "action,date",
            ...audit.map(({ action, date }) => `${action},${date}`),
          ].join("\r\n"),
        );
        return;
      }
      const routes = {
        session: {
          ...session,
          demoIdentity,
          portalOwner: owner,
          identity: owner ? "administrator" : technical ? "developer" : "staff",
          title: owner
            ? "eSports Administrator"
            : technical
              ? "Platform Developer"
              : "Staff",
          writeChannels: owner,
          user: owner
            ? staff
            : technical
              ? developer
              : identities[demoIdentity],
          grants: owner
            ? grants
            : technical
              ? ["roles.read", "channels.read", "audit.read", "moderation.read"]
              : effective(identities[demoIdentity]),
        },
        overview: {
          members: 4,
          totalRegistrations: 1,
          verifiedRegistrations: 1,
          recentWarnings: cases.filter((row) => row.action === "warn").length,
          recentAnnouncements: publications.size,
          incidents: 0,
          cases: cases.length,
          temporary: assignments.length,
          gateway: false,
          database: false,
          readiness: false,
          activity: audit.slice(0, 5),
        },
        "overview/trends": { cases: [], registrations: [] },
        players: matching([player]),
        ["player/" + player.id]: {
          ...player,
          registration,
          roles: [...roles.values()].filter((entry) =>
            memberRoles.has(entry.id),
          ),
          timeoutUntil,
          cases: history(cases),
          temporary: history(assignments),
          audit: history(audit.filter((row) => row.targetId === player.id)),
          registrations: history(registrationHistory),
          historyMore: [cases, assignments, audit, registrationHistory].some(
            (rows) => rows.length > (historyPage + 1) * 5,
          ),
        },
        select: matching(
          {
            member: [
              player,
              ...Object.values(identities).map((person) => ({
                ...person,
                name: person.displayName,
              })),
            ],
            role: [...roles.values()],
            channel: [...channels.values()],
          }[param("kind")] ?? [],
        ).items,
        roles: matching(
          [...roles.values()].sort((a, b) => b.position - a.position),
        ),
        "role-policies": rolePolicies,
        cases: matching(cases),
        case: cases.find((row) => row.id === param("id")),
        temporary: matching(assignments),
        channels: matching(
          [...channels.values()].sort((a, b) => a.position - b.position),
        ),
        channel: channels.has(param("id"))
          ? {
              ...channels.get(param("id")),
              ...(channels.get(param("id")).type === "GuildVoice"
                ? {
                    bitrate: channels.get(param("id")).bitrate ?? 64000,
                    maximumBitrate: 96000,
                    userLimit: channels.get(param("id")).userLimit ?? 0,
                  }
                : {}),
              ...(["GuildText", "GuildForum", "GuildAnnouncement"].includes(
                channels.get(param("id")).type,
              )
                ? { nsfw: channels.get(param("id")).nsfw ?? false }
                : {}),
              ...(param("subject")
                ? { effective: channels.get(param("id")).permissions }
                : {}),
            }
          : undefined,
        registrations: matching([registration]),
        "registration-history": list(registrationHistory),
        "registration-settings": registrationSettings,
        "verification-setup": {
          ...verificationSetup,
          preview: [
            {
              slot: "entrance",
              embed: {
                title: "Prime Tanki",
                fields: ["welcome", "rules"].map((name) => ({
                  name,
                  value:
                    (verificationSetup.copy[session.language] ??
                      verificationSetup.copy.en)[name] ?? "",
                })),
              },
            },
            {
              slot: "verification",
              embed: {
                title: "Prime Tanki",
                fields: [
                  {
                    name: "instructions",
                    value:
                      (
                        verificationSetup.copy[session.language] ??
                        verificationSetup.copy.en
                      ).instructions ?? "",
                  },
                ],
              },
            },
          ],
        },
        announcements: list([...publications.values()]),
        "announcement-destinations": destinationList(),
        announcement: publications.get(param("id")),
        "announcement-templates": list([...templates.values()]),
        "announcement-template": templates.get(param("id")),
        automod,
        "automod/stats": { today: 0, week: 0, month: 0 },
        "automod/incidents": list(),
        audit: matching(audit),
        "audit-event": audit.find((row) => row.id === param("id")),
        "staff-directory": matching([
          staff,
          ...Object.values(identities).map((person) => ({
            ...person,
            grants: effective(person),
            account: demoAccounts.get(person.id) ?? null,
          })),
        ]),
        "staff-member-policy": Object.values(identities)
          .filter((person) => person.id === param("id"))
          .map((person) => ({
            items: [...(individual.get(person.id) ?? [])].map(
              ([capability, allowed]) => ({ capability, allowed }),
            ),
            grants: effective(person),
          }))[0],
        "staff-activity": {
          ...list(audit.filter((event) => event.actorId === param("target"))),
          cases: cases.filter((entry) => entry.actorId === param("target"))
            .length,
          announcements: [...publications.values()].filter(
            (entry) => entry.actorId === param("target"),
          ).length,
          temporary: assignments.filter(
            (entry) => entry.actorId === param("target"),
          ).length,
        },
        staff: staffPolicies,
        "staff-account": { account: demoAccounts.get(param("id")) ?? null },
        "staff-roles": {
          items: [...demoRoles.values()],
          capabilities: staffPolicies.capabilities,
        },
        settings,
      };
      const data = Object.hasOwn(routes, path) ? routes[path] : undefined;
      return data === undefined
        ? json(404, { error: "missing" })
        : json(200, data);
    }
    if (
      request.method !== "POST" ||
      request.headers.origin !== origin ||
      request.headers["x-prime-csrf"] !== session.csrf ||
      !signedIn
    ) {
      return json(403, { error: "denied" });
    }
    const chunks = [];
    let length = 0;
    for await (const chunk of request) {
      length += chunk.length;
      if (length > 384 * 1024) return json(413, { error: "invalid" });
      chunks.push(chunk);
    }
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    if (demoIdentity !== "owner") {
      const open = ["language", "auth/logout", "demo-identity"].includes(path);
      const moderation =
        !!identities[demoIdentity] &&
        effective(identities[demoIdentity]).includes("moderation.member") &&
        (path === "operations/confirm" ||
          (path === "operations" &&
            ["warn", "timeout", "untimeout", "ban", "unban", "kick"].includes(
              body.action,
            )));
      if (!open && !moderation) return json(403, { error: "denied" });
    }
    const entry = {
      id: randomUUID(),
      action: path,
      actorId: staff.id,
      targetId: player.id,
      status: "successful",
      date: now(),
      source: "web",
    };
    let result;
    switch (path) {
      case "demo-identity":
        if (
          !["owner", "developer"].includes(body.identity) &&
          !Object.hasOwn(identities, body.identity)
        )
          return json(400, { error: "invalid" });
        if (Object.hasOwn(identities, body.identity)) {
          const account = demoAccounts.get(identities[body.identity].id);
          if (account?.status === "suspended")
            return json(403, { error: "staffSuspended" });
          if (account?.expiresAt && Date.parse(account.expiresAt) <= Date.now())
            return json(403, { error: "staffExpired" });
          if (!account?.web || account.status === "revoked")
            return json(403, { error: "forbidden" });
        }
        demoIdentity = body.identity;
        return json(204);
      case "auth/logout":
        signedIn = false;
        break;
      case "language":
        if (!["en", "ru", "az"].includes(body.language))
          return json(400, { error: "invalid" });
        session.language = body.language;
        break;
      case "operations":
        if (["temp", "extend", "shorten", "cancel"].includes(body.action)) {
          const existing = assignments.find(
            (row) => row.id === body.assignmentId,
          );
          if (body.action === "temp") {
            assignments.unshift({
              ...entry,
              action: body.action,
              status: "active",
              targetId: body.target,
              roleId: body.roleId,
              date: new Date(
                Date.now() + duration(body.duration),
              ).toISOString(),
            });
          } else if (existing && body.action === "cancel")
            existing.status = "cancelled";
          else if (existing)
            existing.date = new Date(
              Date.parse(existing.date) +
                duration(body.duration) * (body.action === "extend" ? 1 : -1),
            ).toISOString();
        } else if (body.action === "add") memberRoles.add(body.roleId);
        else if (body.action === "remove") memberRoles.delete(body.roleId);
        else if (
          [
            "warn",
            "timeout",
            "untimeout",
            "kick",
            "ban",
            "unban",
            "purge",
            "slowmode",
            "lock",
            "unlock",
          ].includes(body.action)
        ) {
          if (body.action === "timeout")
            timeoutUntil = new Date(
              Date.now() + duration(body.duration),
            ).toISOString();
          if (body.action === "untimeout") timeoutUntil = null;
          cases.unshift({
            ...entry,
            number: cases.length + 1,
            action: body.action,
            reason: body.reason,
            targetId: body.target,
          });
        }
        result = { id: entry.id, status: "successful" };
        break;
      case "operations/confirm":
        result = { status: "successful" };
        break;
      case "channel": {
        const current = channels.get(body.target);
        if (body.action === "create") {
          const id = String(123456789012346000n + BigInt(audit.length));
          channels.set(id, {
            ...channel,
            ...body,
            id,
            type: {
              text: "GuildText",
              voice: "GuildVoice",
              category: "GuildCategory",
              forum: "GuildForum",
              announcement: "GuildAnnouncement",
            }[body.type],
            topic: "",
            overwrites: [],
          });
        } else if (!current) return json(404, { error: "missing" });
        else if (body.action === "delete") channels.delete(body.target);
        else if (body.action === "edit") {
          for (const key of [
            "name",
            "topic",
            "interval",
            "nsfw",
            "bitrate",
            "userLimit",
          ])
            if (Object.hasOwn(body, key)) current[key] = body[key];
        } else if (body.action === "position") {
          const other = [...channels.values()].find(
            (row) =>
              row.id !== current.id &&
              row.parent === current.parent &&
              row.position === body.position,
          );
          if (other) other.position = current.position;
          current.position = body.position;
        } else if (body.action === "move") current.parent = body.parent;
        else if (body.action === "clone") {
          const id = String(123456789012346000n + BigInt(audit.length));
          channels.set(id, {
            ...current,
            id,
            overwrites: globalThis.structuredClone(current.overwrites),
          });
        } else if (body.action === "sync") {
          const parent = channels.get(current.parent);
          if (!parent) return json(409, { error: "conflict" });
          current.overwrites = globalThis.structuredClone(parent.overwrites);
        } else if (body.action === "overwrite") {
          const old = current.overwrites.find((row) => row.id === body.role);
          const allow = (old?.allow ?? []).filter(
            (permission) => permission !== body.permission,
          );
          const deny = (old?.deny ?? []).filter(
            (permission) => permission !== body.permission,
          );
          if (body.decision === "allow") allow.push(body.permission);
          if (body.decision === "deny") deny.push(body.permission);
          current.overwrites = current.overwrites.filter(
            (row) => row.id !== body.role,
          );
          if (allow.length || deny.length)
            current.overwrites.push({ id: body.role, allow, deny });
        }
        break;
      }
      case "role": {
        const current = roles.get(body.target);
        if (body.action === "create" || body.action === "clone") {
          if (body.action === "clone" && !current)
            return json(404, { error: "missing" });
          const id = String(123456789012347000n + BigInt(audit.length));
          const details = current ?? {
            name: body.name,
            color: body.color,
            hoist: body.hoist,
            mentionable: body.mentionable,
            permissions: body.permissions ?? [],
          };
          roles.set(id, { ...details, id, position: 1 });
          result = { id };
        } else if (!current) return json(404, { error: "missing" });
        else if (body.action === "delete") roles.delete(current.id);
        else if (body.action === "position") {
          const other = [...roles.values()].find(
            (row) => row.id !== current.id && row.position === body.position,
          );
          if (other) other.position = current.position;
          current.position = body.position;
        } else if (body.action === "edit")
          Object.assign(current, {
            name: body.name,
            color: body.color,
            hoist: body.hoist,
            mentionable: body.mentionable,
            permissions: body.permissions ?? current.permissions,
          });
        break;
      }
      case "registrations/prepare":
        lastRegistration = {
          token: randomUUID(),
          name: registration.name,
          next: body.name ?? body.nickname,
          action: body.action,
        };
        result = lastRegistration;
        break;
      case "registrations/confirm":
        if (!lastRegistration || body.token !== lastRegistration.token)
          return json(409, { error: "conflict" });
        if (lastRegistration.next) registration.name = lastRegistration.next;
        registrationHistory.unshift({
          ...entry,
          action: lastRegistration.action,
          name: registration.name,
        });
        lastRegistration = undefined;
        break;
      case "registration-settings":
        registrationSettings.enabled = body.enabled;
        break;
      case "verification-setup":
        if (
          body.action === "channel" &&
          [
            "verifyChannel",
            "verifyLogs",
            "entranceChannel",
            "rulesChannel",
          ].includes(body.field)
        )
          verificationSetup[body.field] = body.id;
        else if (body.action === "role") verificationSetup.verified = body.id;
        else if (
          body.action === "text" &&
          ["en", "ru", "az"].includes(body.language)
        ) {
          const { welcome, rules, instructions } = body;
          verificationSetup.copy[body.language] = {
            welcome,
            rules,
            instructions,
          };
        } else if (body.action !== "publish")
          return json(400, { error: "invalid" });
        break;
      case "announcements":
      case "announcement-template": {
        const records = path === "announcements" ? publications : templates;
        if (body.action === "delete") {
          const id = body.publication ?? body.id;
          if (path === "announcements") {
            const published = records.get(id);
            if (!published) return json(404, { error: "missing" });
            published.status = "deleted";
          } else records.delete(id);
        } else {
          const id = body.publication ?? body.id ?? entry.id;
          const existing = records.get(id);
          records.set(id, {
            ...entry,
            ...existing,
            ...body,
            id,
            name:
              body.name ||
              body.draft?.embed?.title ||
              body.draft?.title ||
              "Demo announcement",
            revision: randomUUID(),
            status: path === "announcements" ? "published" : entry.status,
          });
          result = { id };
        }
        break;
      }
      case "automod/policy":
        if (body.revision !== automod.revision)
          return json(409, { error: "conflict" });
        if (
          !Object.hasOwn(defaultPolicy, body.section) ||
          body.section === "mode"
        )
          return json(400, { error: "invalid" });
        automod.policy[body.section] = body.value;
        automod.revision++;
        break;
      case "automod/mode":
        automod.mode = body.mode;
        automod.policy.mode = body.mode;
        automod.revision++;
        break;
      case "automod/simulate": {
        const input = String(body.text ?? "").toLowerCase();
        const count = automod.policy.words.filter(
          ({ term }) =>
            typeof term === "string" &&
            term.length &&
            input.includes(term.toLowerCase()),
        ).length;
        result = {
          count,
          action: count ? automod.policy.rules.words.action : null,
        };
        break;
      }
      case "role-policies":
        rolePolicies.items = [
          {
            roleId: body.roleId,
            assignable: body.assignable,
            protectedRole: body.protectedRole,
          },
        ];
        break;
      case "staff":
        staffPolicies.items = [
          {
            id: body.roleId,
            action: body.capability,
            status: body.allowed ? "allowed" : "denied",
          },
        ];
        break;
      case "settings":
        if (body.action === "announcement-channels")
          settings.announcement.destinations = body.channels;
        if (body.action === "announcement-log")
          settings.announcement.log = body.channel;
        if (body.action === "logging") {
          settings.logging.policies = [body];
          settings.logging.destinations = body.channel
            ? [{ category: body.category, channelId: body.channel }]
            : [];
        }
        break;
      case "staff-member-policy": {
        if (
          !Object.values(identities).some((person) => person.id === body.id) ||
          !staffPolicies.capabilities.includes(body.capability)
        )
          return json(400, { error: "invalid" });
        const decisions = individual.get(body.id) ?? new Map();
        if (body.allowed === null) decisions.delete(body.capability);
        else decisions.set(body.capability, body.allowed === true);
        individual.set(body.id, decisions);
        break;
      }
      case "staff-account":
        if (!Object.values(identities).some((person) => person.id === body.id))
          return json(403, { error: "denied" });
        demoAccounts.set(body.id, body);
        break;
      case "staff-roles":
        if (body.action === "delete") {
          if (
            [...demoAccounts.values()].some(
              (record) => record.roleId === body.id,
            )
          )
            return json(409, { error: "conflict" });
          demoRoles.delete(body.id);
        } else {
          const id = body.id ?? randomUUID();
          demoRoles.set(id, {
            id,
            name: body.name,
            description: body.description,
            color: body.color,
            grants: body.grants,
          });
        }
        break;
      default:
        return json(404, { error: "missing" });
    }
    if (
      ![
        "auth/logout",
        "language",
        "automod/simulate",
        "registrations/prepare",
      ].includes(path)
    )
      audit.unshift(entry);
    return result ? json(200, result) : json(204);
  };
}
