"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Button } from "../components/ui/button";
import { failure, request } from "./management-client";
import { translate, type Language } from "./messages";

type Field = { name: string; value: string; inline?: boolean };
type Link = { label: string; url: string; emoji?: string };
type Draft = {
  type: "text" | "embed";
  panelKind?: "links" | "directory";
  content: string;
  title?: string;
  titleUrl?: string;
  description?: string;
  color?: string;
  author?: string;
  authorUrl?: string;
  authorIcon?: string;
  footer?: string;
  footerIcon?: string;
  timestamp?: boolean;
  thumbnail?: string;
  image?: string;
  uploadedImage?: string;
  fields?: Field[];
  links?: Link[];
};
type Named = { id: string; name: string };
type Publication = {
  id: string;
  channelId: string;
  revision: string;
  status: string;
  draft: Draft;
};
const copy = {
  studio: ["Announcement Studio", "Студия объявлений", "Elan studiyası"],
  author: ["Author", "Автор", "Müəllif"],
  footer: ["Footer", "Подвал", "Alt yazı"],
  timestamp: ["Timestamp", "Метка времени", "Vaxt nişanı"],
  thumbnail: ["Thumbnail URL", "URL миниатюры", "Kiçik şəkil URL-i"],
  image: ["Main image URL", "URL изображения", "Əsas şəkil URL-i"],
  upload: [
    "Upload PNG, JPEG or WebP (256 KiB max)",
    "Загрузить PNG, JPEG или WebP (до 256 КиБ)",
    "PNG, JPEG və ya WebP yüklə (maks. 256 KiB)",
  ],
  authorUrl: ["Author URL", "URL автора", "Müəllif URL-i"],
  authorIcon: [
    "Author icon URL",
    "URL значка автора",
    "Müəllif nişanının URL-i",
  ],
  footerIcon: [
    "Footer icon URL",
    "URL значка подвала",
    "Alt yazı nişanının URL-i",
  ],
  titleUrl: ["Title URL", "URL заголовка", "Başlıq URL-i"],
  field: ["Embed field", "Поле блока", "Blok sahəsi"],
  button: ["Link button", "Кнопка-ссылка", "Keçid düyməsi"],
  value: ["Value", "Значение", "Dəyər"],
  inline: ["Inline", "В строке", "Sətirdaxili"],
  emoji: ["Emoji", "Эмодзи", "Emoji"],
  url: ["URL", "URL", "URL"],
  up: ["Move up", "Поднять", "Yuxarı çək"],
  down: ["Move down", "Опустить", "Aşağı çək"],
  remove: ["Remove", "Удалить", "Sil"],
  addField: ["Add field", "Добавить поле", "Sahə əlavə et"],
  addButton: [
    "Add link button",
    "Добавить кнопку-ссылку",
    "Keçid düyməsi əlavə et",
  ],
  templates: ["Template library", "Библиотека шаблонов", "Şablon kitabxanası"],
  load: ["Load", "Загрузить", "Yüklə"],
  next: ["Next templates", "Следующие шаблоны", "Növbəti şablonlar"],
  prev: ["Previous templates", "Предыдущие шаблоны", "Əvvəlki şablonlar"],
  saveDraft: [
    "Save draft on this device",
    "Сохранить черновик на устройстве",
    "Qaralamanı bu cihazda saxla",
  ],
  loadDraft: [
    "Load local draft",
    "Открыть локальный черновик",
    "Yerli qaralamanı aç",
  ],
  saveTemplate: ["Save template", "Сохранить шаблон", "Şablonu saxla"],
  newTemplate: [
    "Save as new template",
    "Сохранить как новый шаблон",
    "Yeni şablon kimi saxla",
  ],
  removeTemplate: ["Delete template", "Удалить шаблон", "Şablonu sil"],
  info: ["Information panel", "Информационная панель", "Məlumat paneli"],
  links: [
    "Bilingual links panel",
    "Двуязычная панель ссылок",
    "İkidilli keçid paneli",
  ],
  directory: [
    "Bilingual channel directory",
    "Двуязычный каталог каналов",
    "İkidilli kanal kataloqu",
  ],
  edit: [
    "Edit selected message",
    "Изменить выбранное сообщение",
    "Seçilmiş mesajı redaktə et",
  ],
  duplicate: [
    "Duplicate selected message",
    "Копировать выбранное сообщение",
    "Seçilmiş mesajı kopyala",
  ],
  delete: [
    "Delete selected message",
    "Удалить выбранное сообщение",
    "Seçilmiş mesajı sil",
  ],
  stopEdit: [
    "Exit message editing",
    "Выйти из редактирования",
    "Redaktədən çıx",
  ],
  history: [
    "Published message",
    "Опубликованное сообщение",
    "Dərc olunmuş mesaj",
  ],
  confirm: [
    "Confirm this change?",
    "Подтвердить изменение?",
    "Dəyişikliyi təsdiqləyirsiniz?",
  ],
} as const;

function safeUrl(value?: string) {
  if (!value || !/^https:\/\//i.test(value)) return undefined;
  try {
    const url = new URL(value);
    return url.username || url.password ? undefined : url.href;
  } catch {
    return undefined;
  }
}

function markdown(value?: string): ReactNode {
  return value
    ?.split(
      /(`[^`\n]+`|\*\*[^*\n]+\*\*|\*[^*\n]+\*|~~[^~\n]+~~|\[[^\]\n]+\]\(https:\/\/[^\s)]+\))/g,
    )
    .map((part, index) => {
      if (part.startsWith("`") && part.endsWith("`"))
        return <code key={index}>{part.slice(1, -1)}</code>;
      if (part.startsWith("**") && part.endsWith("**"))
        return <strong key={index}>{part.slice(2, -2)}</strong>;
      if (part.startsWith("*") && part.endsWith("*"))
        return <em key={index}>{part.slice(1, -1)}</em>;
      if (part.startsWith("~~") && part.endsWith("~~"))
        return <del key={index}>{part.slice(2, -2)}</del>;
      const link = /^\[([^\]]+)\]\((.+)\)$/.exec(part);
      return link ? (
        <a key={index} href={safeUrl(link[2])} target="_blank" rel="noreferrer">
          {link[1]}
        </a>
      ) : (
        part
      );
    });
}

function ordered<T>(items: readonly T[], from: number, to: number) {
  if (from === to || !items[from] || !items[to]) return items.slice();
  const result = items.slice();
  result.splice(to, 0, result.splice(from, 1)[0]);
  return result;
}

function Rows<T>({
  items,
  name,
  change,
  render,
  words,
}: {
  items: T[];
  name: string;
  change: (items: T[]) => void;
  render: (item: T, update: (item: T) => void) => ReactNode;
  words: (key: keyof typeof copy) => string;
}) {
  const [dragged, setDragged] = useState<number>();
  return (
    <div className="studio-rows">
      {items.map((item, index) => (
        <fieldset
          key={index}
          onDragOver={(event) => {
            if (dragged !== undefined) event.preventDefault();
          }}
          onDrop={(event) => {
            event.preventDefault();
            if (dragged !== undefined) change(ordered(items, dragged, index));
            setDragged(undefined);
          }}
        >
          <legend
            draggable
            onDragStart={() => setDragged(index)}
            onDragEnd={() => setDragged(undefined)}
          >
            {name} {index + 1}
          </legend>
          {render(item, (value) =>
            change(
              items.map((old, position) => (position === index ? value : old)),
            ),
          )}
          <div className="toolbar">
            <Button
              type="button"
              disabled={!index}
              onClick={() => change(ordered(items, index, index - 1))}
            >
              {words("up")}
            </Button>
            <Button
              type="button"
              disabled={index === items.length - 1}
              onClick={() => change(ordered(items, index, index + 1))}
            >
              {words("down")}
            </Button>
            <Button
              type="button"
              onClick={() =>
                change(items.filter((_, position) => position !== index))
              }
            >
              {words("remove")}
            </Button>
          </div>
        </fieldset>
      ))}
    </div>
  );
}

function Image({ url }: { url?: string }) {
  return url ? <img alt="" referrerPolicy="no-referrer" src={url} /> : null;
}

function Preview({ draft, language }: { draft: Draft; language: Language }) {
  const { fields = [], links = [] } = draft;
  const image = draft.uploadedImage
    ? "data:image/png;base64," + draft.uploadedImage
    : safeUrl(draft.image);
  return (
    <section className="announcement-preview">
      <h3>{translate(language, "preview")}</h3>
      <div>{markdown(draft.content)}</div>
      {(draft.type === "embed" || image) && (
        <div
          className="studio-embed"
          style={{ borderInlineStartColor: "#" + (draft.color ?? "c7ed75") }}
        >
          <div className="studio-thumbnail">
            <Image url={safeUrl(draft.thumbnail)} />
          </div>
          {draft.author && (
            <div className="studio-byline">
              <Image url={safeUrl(draft.authorIcon)} />
              <a
                href={safeUrl(draft.authorUrl)}
                target="_blank"
                rel="noreferrer"
              >
                {draft.author}
              </a>
            </div>
          )}
          {draft.title && (
            <strong>
              <a
                href={safeUrl(draft.titleUrl)}
                target="_blank"
                rel="noreferrer"
              >
                {draft.title}
              </a>
            </strong>
          )}
          <div>{markdown(draft.description)}</div>
          <div className="studio-fields">
            {fields.map((field, index) => (
              <div key={index} data-inline={!!field.inline}>
                <strong>{markdown(field.name)}</strong>
                <div>{markdown(field.value)}</div>
              </div>
            ))}
          </div>
          <Image url={image} />
          {(draft.footer || draft.timestamp) && (
            <div className="studio-byline">
              <Image url={safeUrl(draft.footerIcon)} />
              {draft.footer}
              {draft.footer && draft.timestamp && " · "}
              {draft.timestamp &&
                new Intl.DateTimeFormat(language, {
                  dateStyle: "medium",
                  timeStyle: "short",
                }).format(new Date())}
            </div>
          )}
        </div>
      )}
      <div className="toolbar studio-links">
        {links.map((link, index) => (
          <a
            key={index}
            className="control"
            href={safeUrl(link.url)}
            target="_blank"
            rel="noreferrer"
          >
            {link.emoji} {link.label} ↗
          </a>
        ))}
      </div>
    </section>
  );
}

export function AnnouncementStudio({
  language,
  session,
  data,
  refresh,
}: {
  language: Language;
  session: {
    csrf: string;
    guild: string;
    guildId?: string;
    user: { id: string };
    grants: string[];
  };
  data: Named[];
  refresh: () => void;
}) {
  const lang = { en: 0, ru: 1, az: 2 }[language];
  const words = (key: keyof typeof copy) => copy[key][lang];
  const t = (key: Parameters<typeof translate>[1]) => translate(language, key);
  const has = (key: string) => session.grants.includes("announcement." + key);
  const canSend = has("publish") || has("embed");
  const canEdit = canSend || has("edit") || has("templates");
  const [draft, setDraft] = useState<Draft>({
    type: has("publish") ? "text" : "embed",
    content: "",
  });
  const [channels, setChannels] = useState<Named[]>([]);
  const [templates, setTemplates] = useState<{
    items: Named[];
    more: boolean;
  }>();
  const [templatePage, setTemplatePage] = useState(0);
  const [revision, setRevision] = useState(0);
  const [channel, setChannel] = useState("");
  const [selected, select] = useState("");
  const [publication, setPublication] = useState<Publication>();
  const [templateId, setTemplateId] = useState("");
  const [name, setName] = useState("");
  const [editingTemplate, setEditingTemplate] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ code?: string; text?: string }>();
  const [sendKey, setSendKey] = useState<string>();
  const storageKey =
    "prime-announcement:" +
    (session.guildId ?? session.guild) +
    ":" +
    session.user.id;
  useEffect(() => {
    if (!canSend) return;
    const controller = new AbortController();
    request<Named[]>("announcement-destinations", controller.signal)
      .then(setChannels)
      .catch((error: Error) => {
        if (!controller.signal.aborted) setNotice({ code: error.message });
      });
    return () => controller.abort();
  }, [canSend]);
  const canTemplate = has("templates");
  useEffect(() => {
    if (!canTemplate) return;
    const controller = new AbortController();
    request<{ items: Named[]; more: boolean }>(
      "announcement-templates?page=" + templatePage,
      controller.signal,
    )
      .then(setTemplates)
      .catch((error: Error) => {
        if (!controller.signal.aborted) setNotice({ code: error.message });
      });
    return () => controller.abort();
  }, [canTemplate, templatePage, revision]);
  function update(patch: Partial<Draft>) {
    setDraft((value) => ({ ...value, ...patch }));
  }
  const textInput = (
    key: keyof Draft,
    title: string,
    maxLength: number,
    type = "text",
  ) => (
    <label>
      {title}
      <input
        type={type}
        maxLength={maxLength}
        value={String(draft[key] ?? "")}
        onChange={(event) => update({ [key]: event.target.value || undefined })}
      />
    </label>
  );
  const clean = () =>
    draft.type === "text"
      ? {
          type: draft.type,
          content: draft.content,
          image: draft.image,
          uploadedImage: draft.uploadedImage,
        }
      : draft;
  async function work(callback: () => Promise<void> | void) {
    if (busy) return;
    setBusy(true);
    setNotice(undefined);
    try {
      await callback();
    } catch (error) {
      setNotice({ code: (error as Error).message });
    } finally {
      setBusy(false);
    }
  }
  function pickPublication(action: "edit" | "delete" | "duplicate") {
    void work(async () => {
      const row = await request<Publication>("announcement?id=" + selected);
      if (action === "delete") {
        if (!window.confirm(words("confirm"))) return;
        await request("announcements", undefined, session.csrf, {
          id: crypto.randomUUID(),
          action,
          publication: row.id,
          revision: row.revision,
          confirmed: true,
        });
        if (publication?.id === row.id) setPublication(undefined);
        refresh();
        return;
      }
      setPublication(action === "edit" ? row : undefined);
      setDraft(row.draft);
      setChannel(row.channelId);
    });
  }
  async function upload(file: File) {
    if (
      file.size > 256 * 1024 ||
      !["image/png", "image/jpeg", "image/webp"].includes(file.type)
    )
      throw new Error("invalid");
    const bitmap = await createImageBitmap(file).catch(() => {
      throw new Error("invalid");
    });
    const valid =
      bitmap.width > 0 &&
      bitmap.height > 0 &&
      bitmap.width <= 4096 &&
      bitmap.height <= 4096;
    bitmap.close();
    if (!valid) throw new Error("invalid");
    const bytes = new Uint8Array(await file.arrayBuffer());
    let raw = "";
    for (const byte of bytes) raw += String.fromCharCode(byte);
    update({ uploadedImage: btoa(raw), image: undefined });
  }
  return (
    <section className="surface action-form">
      <h2>{words("studio")}</h2>
      {(data.length > 0 || has("edit") || has("delete")) && (
        <div className="toolbar studio-tools">
          <label>
            {words("history")}
            {data.length ? (
              <select
                value={selected}
                onChange={(event) => select(event.target.value)}
              >
                <option value="">—</option>
                {data.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.name}
                  </option>
                ))}
              </select>
            ) : (
              <input
                value={selected}
                onChange={(event) => select(event.target.value)}
              />
            )}
          </label>
          {has("edit") && (
            <Button
              disabled={!selected || busy}
              onClick={() => pickPublication("edit")}
            >
              {words("edit")}
            </Button>
          )}
          {canSend && has("history") && (
            <Button
              disabled={!selected || busy}
              onClick={() => pickPublication("duplicate")}
            >
              {words("duplicate")}
            </Button>
          )}
          {has("delete") && (
            <Button
              disabled={!selected || busy}
              onClick={() => pickPublication("delete")}
            >
              {words("delete")}
            </Button>
          )}
        </div>
      )}
      {canEdit && (
        <>
          <div className="toolbar studio-tools">
            <Button
              disabled={busy}
              onClick={() =>
                void work(() => {
                  localStorage.setItem(storageKey, JSON.stringify(draft));
                  setNotice({ text: t("completed") });
                })
              }
            >
              {words("saveDraft")}
            </Button>
            <Button
              disabled={busy}
              onClick={() =>
                void work(() => {
                  const saved = localStorage.getItem(storageKey);
                  if (!saved) throw new Error("missing");
                  setDraft(JSON.parse(saved) as Draft);
                })
              }
            >
              {words("loadDraft")}
            </Button>
            {(["info", "links", "directory"] as const).map((kind) => (
              <Button
                key={kind}
                disabled={busy}
                onClick={() =>
                  setDraft({
                    type: "embed",
                    content: "",
                    title: words(kind),
                    ...(kind === "info"
                      ? {}
                      : {
                          panelKind: kind,
                          fields: [
                            { name: "EN", value: "", inline: true },
                            { name: "RU", value: "", inline: true },
                          ],
                        }),
                  })
                }
              >
                {words(kind)}
              </Button>
            ))}
          </div>
          {canTemplate && (
            <div className="toolbar studio-tools">
              <label>
                {words("templates")}
                <select
                  value={templateId}
                  onChange={(event) => setTemplateId(event.target.value)}
                >
                  <option value="">—</option>
                  {templates?.items.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.name}
                    </option>
                  ))}
                </select>
              </label>
              <Button
                disabled={!templateId || busy}
                onClick={() =>
                  void work(async () => {
                    const row = await request<Named & { draft: Draft }>(
                      "announcement-template?id=" + templateId,
                    );
                    setDraft(row.draft);
                    setName(row.name);
                    setEditingTemplate(row.id);
                  })
                }
              >
                {words("load")}
              </Button>
              <Button
                disabled={!templatePage || busy}
                onClick={() => {
                  setTemplatePage(templatePage - 1);
                  setTemplateId("");
                }}
              >
                {words("prev")}
              </Button>
              <Button
                disabled={!templates?.more || busy}
                onClick={() => {
                  setTemplatePage(templatePage + 1);
                  setTemplateId("");
                }}
              >
                {words("next")}
              </Button>
              <label>
                {t("name")}
                <input
                  maxLength={80}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                />
              </label>
              {(editingTemplate ? [true, false] : [false]).map((overwrite) => (
                <Button
                  key={String(overwrite)}
                  disabled={!name.trim() || busy}
                  onClick={() =>
                    void work(async () => {
                      const row = await request<{ id: string }>(
                        "announcement-template",
                        undefined,
                        session.csrf,
                        {
                          action: "save",
                          name,
                          draft: clean(),
                          ...(overwrite ? { id: editingTemplate } : {}),
                        },
                      );
                      setEditingTemplate(row.id);
                      setRevision((value) => value + 1);
                    })
                  }
                >
                  {words(overwrite ? "saveTemplate" : "newTemplate")}
                </Button>
              ))}
              <Button
                disabled={!templateId || busy}
                onClick={() =>
                  void work(async () => {
                    if (!window.confirm(words("confirm"))) return;
                    await request(
                      "announcement-template",
                      undefined,
                      session.csrf,
                      { action: "delete", id: templateId, confirmed: true },
                    );
                    if (editingTemplate === templateId) setEditingTemplate("");
                    setTemplateId("");
                    setRevision((value) => value + 1);
                  })
                }
              >
                {words("removeTemplate")}
              </Button>
            </div>
          )}
          <div className="studio-layout">
            <div className="studio-editor">
              <label>
                {t("mode")}
                <select
                  value={draft.type}
                  onChange={(event) =>
                    update({ type: event.target.value as Draft["type"] })
                  }
                >
                  <option value="text">{t("text")}</option>
                  <option value="embed">{t("embed")}</option>
                </select>
              </label>
              <label>
                {t("content")}
                <textarea
                  maxLength={2000}
                  value={draft.content}
                  onChange={(event) => update({ content: event.target.value })}
                />
              </label>
              {draft.type === "embed" && (
                <>
                  {textInput("title", t("title"), 256)}
                  {textInput("titleUrl", words("titleUrl"), 2048, "url")}
                  <label>
                    {t("description")}
                    <textarea
                      maxLength={4096}
                      value={draft.description ?? ""}
                      onChange={(event) =>
                        update({ description: event.target.value || undefined })
                      }
                    />
                  </label>
                  <label>
                    {t("color")}
                    <input
                      type="color"
                      value={"#" + (draft.color ?? "c7ed75")}
                      onChange={(event) =>
                        update({ color: event.target.value.slice(1) })
                      }
                    />
                  </label>
                  {textInput("author", words("author"), 256)}
                  {textInput("authorUrl", words("authorUrl"), 2048, "url")}
                  {textInput("authorIcon", words("authorIcon"), 2048, "url")}
                  {textInput("footer", words("footer"), 2048)}
                  {textInput("footerIcon", words("footerIcon"), 2048, "url")}
                  {textInput("thumbnail", words("thumbnail"), 2048, "url")}
                  <label className="checkbox">
                    <input
                      type="checkbox"
                      checked={!!draft.timestamp}
                      onChange={(event) =>
                        update({ timestamp: event.target.checked })
                      }
                    />
                    {words("timestamp")}
                  </label>
                </>
              )}
              <label>
                {words("image")}
                <input
                  type="url"
                  maxLength={2048}
                  value={draft.image ?? ""}
                  onChange={(event) =>
                    update({
                      image: event.target.value || undefined,
                      uploadedImage: undefined,
                    })
                  }
                />
              </label>
              <label>
                {words("upload")}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void work(() => upload(file));
                  }}
                />
              </label>
              {draft.uploadedImage && (
                <Button onClick={() => update({ uploadedImage: undefined })}>
                  {words("remove")}
                </Button>
              )}
              {draft.type === "embed" && (
                <>
                  <Rows
                    items={draft.fields ?? []}
                    name={words("field")}
                    change={(fields) => update({ fields })}
                    words={words}
                    render={(field, save) => (
                      <>
                        <label>
                          {t("name")}
                          <input
                            maxLength={256}
                            value={field.name}
                            onChange={(event) =>
                              save({ ...field, name: event.target.value })
                            }
                          />
                        </label>
                        <label>
                          {words("value")}
                          <textarea
                            maxLength={1024}
                            value={field.value}
                            onChange={(event) =>
                              save({ ...field, value: event.target.value })
                            }
                          />
                        </label>
                        <label className="checkbox">
                          <input
                            type="checkbox"
                            checked={!!field.inline}
                            onChange={(event) =>
                              save({ ...field, inline: event.target.checked })
                            }
                          />
                          {words("inline")}
                        </label>
                      </>
                    )}
                  />
                  <Button
                    disabled={(draft.fields?.length ?? 0) >= 25}
                    onClick={() =>
                      update({
                        fields: [
                          ...(draft.fields ?? []),
                          { name: "", value: "" },
                        ],
                      })
                    }
                  >
                    {words("addField")}
                  </Button>
                  <Rows
                    items={draft.links ?? []}
                    name={words("button")}
                    change={(links) => update({ links })}
                    words={words}
                    render={(link, save) => (
                      <>
                        <label>
                          {t("name")}
                          <input
                            maxLength={80}
                            value={link.label}
                            onChange={(event) =>
                              save({ ...link, label: event.target.value })
                            }
                          />
                        </label>
                        <label>
                          {words("url")}
                          <input
                            type="url"
                            maxLength={512}
                            value={link.url}
                            onChange={(event) =>
                              save({ ...link, url: event.target.value })
                            }
                          />
                        </label>
                        <label>
                          {words("emoji")}
                          <input
                            maxLength={100}
                            value={link.emoji ?? ""}
                            onChange={(event) =>
                              save({
                                ...link,
                                emoji: event.target.value || undefined,
                              })
                            }
                          />
                        </label>
                      </>
                    )}
                  />
                  <Button
                    disabled={(draft.links?.length ?? 0) >= 5}
                    onClick={() =>
                      update({
                        links: [...(draft.links ?? []), { label: "", url: "" }],
                      })
                    }
                  >
                    {words("addButton")}
                  </Button>
                </>
              )}
            </div>
            <Preview draft={clean()} language={language} />
          </div>
          {publication && (
            <Button onClick={() => setPublication(undefined)}>
              {words("stopEdit")}
            </Button>
          )}
          {!publication && canSend && (
            <label>
              {t("channel")}
              <select
                value={channel}
                onChange={(event) => setChannel(event.target.value)}
              >
                <option value="">—</option>
                {channels.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {(publication || canSend) && (
            <Button
              variant="primary"
              disabled={
                busy ||
                (!publication &&
                  (!channel ||
                    !has(draft.type === "embed" ? "embed" : "publish")))
              }
              onClick={() =>
                void work(async () => {
                  if (!window.confirm(t("confirmPublish"))) return;
                  const id = sendKey ?? crypto.randomUUID();
                  setSendKey(id);
                  await request("announcements", undefined, session.csrf, {
                    id,
                    confirmed: true,
                    draft: clean(),
                    ...(publication
                      ? {
                          action: "edit",
                          publication: publication.id,
                          revision: publication.revision,
                        }
                      : { action: "send", channelId: channel }),
                  });
                  setSendKey(undefined);
                  setPublication(undefined);
                  setNotice({ text: t("completed") });
                  refresh();
                })
              }
            >
              {publication ? t("save") : t("publish")}
            </Button>
          )}
        </>
      )}
      {notice && (
        <p role={notice.code ? "alert" : "status"}>
          {notice.code ? failure(language, notice.code) : notice.text}
        </p>
      )}
    </section>
  );
}
