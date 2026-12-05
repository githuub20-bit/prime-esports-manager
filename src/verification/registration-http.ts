import { createHash, createHmac, randomBytes } from "node:crypto";
import { urlencoded, type RequestHandler, type Response } from "express";
import type { Guild } from "discord.js";
import type { Language } from "../localization.js";
import {
  discordAuthorizationUrl,
  discordOAuthLifetimeMs,
  exchangeDiscordIdentity,
} from "./discord-oauth.js";
import { normalizeNickname } from "./registration-store.js";
import type { RegistrationService } from "./registration.js";

export const registrationPath = "/verification/discord/register";
export const registrationBody = urlencoded({
  extended: false,
  limit: "2kb",
  parameterLimit: 4,
});
const digest = (value: string) =>
  createHash("sha256").update(value).digest("base64url");
const random = () => randomBytes(32).toString("base64url");
const opaque = /^[A-Za-z0-9_-]{43}$/;
const labels = {
  en: {
    label: "eSports registration",
    enter:
      "Enter your own current Prime Tanki nickname. This nickname is self-reported. Contact staff if it changes.",
    nickname: "Game nickname",
    review: "Review registration",
    confirm: "Confirm registration",
    confirmDetail:
      "This will register the nickname shown below and use it as your Discord server nickname.",
    success:
      "Verification successful. Your registration is complete and you now have access to the eSports server. Contact staff if your game nickname changes.",
    expired:
      "This authorization has expired or was already used. Request a fresh link in Discord.",
    mismatch:
      "The Discord account you authorized is different from the account that requested the link.",
    invalid:
      "Enter 3–15 letters, numbers, underscores, hyphens or dots, starting with a letter or number.",
    taken:
      "That nickname is already registered. Contact eSports staff if you need help.",
    existing:
      "This Discord account already has a registration. Contact eSports staff to change your nickname or recover access.",
    pending: "Registration saved. Discord synchronization is pending.",
    restricted:
      "Registration exists. Access is restricted. Contact eSports staff.",
    unavailable:
      "Verification is temporarily unavailable. Try again later or contact eSports staff.",
    disabled: "Self-service registration is currently paused.",
  },
  ru: {
    label: "Регистрация eSports",
    enter:
      "Введите свой текущий ник в Prime Tanki. Вы указываете ник самостоятельно. При его изменении обратитесь к сотрудникам.",
    nickname: "Игровой ник",
    review: "Проверить данные",
    confirm: "Подтвердить регистрацию",
    confirmDetail:
      "Указанный ник будет зарегистрирован и установлен на сервере Discord.",
    success:
      "Регистрация завершена. Доступ к серверу eSports открыт. Если игровой ник изменится, обратитесь к сотрудникам.",
    expired:
      "Ссылка просрочена или уже использована. Запросите новую ссылку в Discord.",
    mismatch: "Вы авторизовали другой аккаунт Discord.",
    invalid:
      "Введите 3–15 латинских букв, цифр или знаков _, - и . Начните с буквы или цифры.",
    taken:
      "Этот ник уже зарегистрирован. При необходимости обратитесь к сотрудникам eSports.",
    existing:
      "Этот аккаунт Discord уже зарегистрирован. Для изменения ника или восстановления доступа обратитесь к сотрудникам.",
    pending: "Регистрация сохранена. Ожидается синхронизация с Discord.",
    restricted:
      "Регистрация существует. Доступ ограничен. Обратитесь к сотрудникам.",
    unavailable:
      "Регистрация временно недоступна. Попробуйте позже или обратитесь к сотрудникам.",
    disabled: "Самостоятельная регистрация временно приостановлена.",
  },
  az: {
    label: "eSports qeydiyyatı",
    enter:
      "Prime Tanki-dəki öz cari ləqəbinizi daxil edin. Ləqəbi özünüz bəyan edirsiniz. Dəyişərsə, heyətə müraciət edin.",
    nickname: "Oyun ləqəbi",
    review: "Qeydiyyatı yoxla",
    confirm: "Qeydiyyatı təsdiqlə",
    confirmDetail:
      "Aşağıdakı ləqəb qeydiyyata alınacaq və Discord serverində tətbiq ediləcək.",
    success:
      "Qeydiyyat tamamlandı və eSports serverinə giriş açıldı. Oyun ləqəbiniz dəyişərsə, heyətə müraciət edin.",
    expired:
      "Bu keçidin müddəti bitib və ya artıq istifadə olunub. Discord-da yeni keçid alın.",
    mismatch:
      "Təsdiqlədiyiniz Discord hesabı keçidi istəyən hesabdan fərqlidir.",
    invalid:
      "Hərf və ya rəqəmlə başlayan, latın hərflərindən, rəqəmlərdən və _, - və . işarələrindən ibarət 3–15 simvol daxil edin.",
    taken:
      "Bu ləqəb artıq qeydiyyatdadır. Kömək üçün eSports heyətinə müraciət edin.",
    existing:
      "Bu Discord hesabı artıq qeydiyyatdadır. Ləqəbi dəyişmək və ya girişi bərpa etmək üçün heyətə müraciət edin.",
    pending: "Qeydiyyat saxlanıldı. Discord ilə sinxronizasiya gözlənilir.",
    restricted:
      "Qeydiyyat mövcuddur. Giriş məhdudlaşdırılıb. Heyətə müraciət edin.",
    unavailable:
      "Qeydiyyat müvəqqəti əlçatan deyil. Daha sonra cəhd edin və ya heyətə müraciət edin.",
    disabled: "Özünəxidmət qeydiyyatı hazırda dayandırılıb.",
  },
} as const;
type Copy = (typeof labels)[Language];
type Outcome = keyof Copy;
const escape = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (character) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        character
      ]!,
  );
const hidden = (name: string, value: string) =>
  '<input type="hidden" name="' + name + '" value="' + escape(value) + '">';

function render(
  res: Response,
  language: Language,
  status: number,
  key: Outcome,
  extra = "",
) {
  const copy = labels[language];
  res.set({
    "Cache-Control": "no-store",
    "Referrer-Policy": "strict-origin",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy":
      "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  });
  res.status(status).type("html")
    .send(`<!doctype html><html lang="${language}"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${copy.label} | Prime Tanki eSports</title><style>body{background:#101820;color:#f2f5fb;font:16px/1.6 system-ui;padding:6vh 1rem}main{max-width:36rem;margin:auto;padding:2rem;background:#1b2835;border-top:4px solid #209961;border-radius:.75rem}button,input{font:inherit;padding:.55rem;margin:.5rem 0;border-radius:.3rem}button{background:#117347;color:white;border:0;cursor:pointer}strong{color:#85dfa9}label{display:block}</style>
  <main><strong>Prime Tanki eSports</strong><h1>${copy.label}</h1><p>${copy[key]}</p>${extra}</main></html>`);
}

function form(copy: Copy, ticket: string, nickname?: string) {
  const input = nickname
    ? hidden("nickname", nickname) +
      "<p><strong>" +
      escape(nickname) +
      "</strong></p>"
    : '<label for="nickname">' +
      copy.nickname +
      '</label><input id="nickname" name="nickname" autocomplete="off" minlength="3" maxlength="15" pattern="[A-Za-z0-9][A-Za-z0-9_.\\-]{2,14}" required>';
  return (
    '<form method="post" action="' +
    registrationPath +
    '">' +
    hidden("ticket", ticket) +
    hidden("stage", nickname ? "register" : "preview") +
    input +
    "<div><button>" +
    (nickname ? copy.confirm : copy.review) +
    "</button></div></form>"
  );
}

export function createRegistrationHttp(options: {
  clientId: string;
  guildId: string;
  redirectUri: string;
  secret: string;
  getGuild(): Guild | undefined;
  getLanguage(user: string): Promise<Language | undefined>;
  service: RegistrationService;
  request?: typeof fetch;
}) {
  const { service } = options;
  const repo = service.repo;
  const verifier = (state: string) =>
    createHmac("sha256", options.secret)
      .update("verification:" + state)
      .digest("base64url");
  const locale = async (user: string) =>
    (await options.getLanguage(user).catch(() => undefined)) ?? "en";
  const callback: RequestHandler = async ({ query }, res) => {
    let language: Language = "en";
    try {
      const { state, code, iss, error } = query;
      if (typeof state !== "string" || !opaque.test(state))
        return render(res, language, 400, "expired");
      const key = digest(state);
      const session = await repo.claimOAuth(key);
      if (!session) return render(res, language, 400, "expired");
      language = await locale(session.userId);
      if (
        error ||
        iss !== "https://discord.com" ||
        typeof code !== "string" ||
        !code ||
        code.length > 1024
      )
        return render(res, language, 400, "unavailable");
      const id = await exchangeDiscordIdentity(
        options.clientId,
        options.redirectUri,
        code,
        verifier(state),
        options.request,
      );
      if (!id) return render(res, language, 502, "unavailable");
      if (id !== session.userId) return render(res, language, 403, "mismatch");
      const prior = await repo.get(id);
      if (prior && prior.status !== "reset") {
        await repo.duplicate(id, prior.nickname);
        return render(
          res,
          language,
          200,
          prior.status === "restricted"
            ? "restricted"
            : prior.status === "pending"
              ? "pending"
              : "existing",
          "<p><strong>" + escape(prior.nickname) + "</strong></p>",
        );
      }
      if (!(await repo.enabled()))
        return render(res, language, 503, "disabled");
      const ticket = random();
      if (
        !(await repo.proofTicket(
          key,
          digest(ticket),
          new Date(Date.now() + discordOAuthLifetimeMs),
        ))
      )
        return render(res, language, 400, "expired");
      return render(
        res,
        language,
        200,
        "enter",
        form(labels[language], ticket),
      );
    } catch {
      return render(res, language, 503, "unavailable");
    }
  };
  const submit: RequestHandler = async (req, res) => {
    let language: Language = "en";
    try {
      if (req.get("origin") !== new URL(options.redirectUri).origin)
        return render(res, language, 403, "expired");
      const { ticket, nickname, stage } = req.body ?? {};
      if (typeof ticket !== "string" || !opaque.test(ticket))
        return render(res, language, 400, "expired");
      const key = digest(ticket);
      const session = await repo.form(key);
      if (!session) return render(res, language, 400, "expired");
      language = await locale(session.userId);
      if (typeof nickname !== "string" || !normalizeNickname(nickname))
        return render(
          res,
          language,
          400,
          "invalid",
          form(labels[language], ticket),
        );
      if (stage === "preview")
        return render(
          res,
          language,
          200,
          "confirmDetail",
          form(labels[language], ticket, nickname),
        );
      if (stage !== "register") return render(res, language, 400, "expired");
      const guild = options.getGuild();
      if (!guild) return render(res, language, 503, "unavailable");
      const result = await service.submit(guild, key, session.userId, nickname);
      return render(
        res,
        language,
        ["success", "pending", "existing"].includes(result)
          ? 200
          : result === "taken"
            ? 409
            : 400,
        result,
        result === "success" || result === "pending"
          ? "<p><strong>" + escape(nickname) + "</strong></p>"
          : "",
      );
    } catch {
      return render(res, language, 503, "unavailable");
    }
  };
  return {
    callback,
    submit,
    async begin(guildId: string, userId: string) {
      if (guildId !== options.guildId || !(await repo.enabled())) return;
      const state = random();
      const created = await repo.begin(
        userId,
        digest(state),
        new Date(Date.now() + discordOAuthLifetimeMs),
      );
      if (created)
        return discordAuthorizationUrl(
          options.clientId,
          options.redirectUri,
          state,
          verifier(state),
        );
    },
  };
}
