import type { Language } from "../localization.js";
import { languageIndex } from "../localization/suite.js";

const copy = {
  title: ["Announcement Studio", "Студия объявлений", "Elan studiyası"],
  send: ["Create Message", "Создать сообщение", "Mesaj yarat"],
  embed: ["Create Embed", "Создать эмбед", "Embed yarat"],
  studio: ["Studio", "Студия", "Studiya"],
  busy: [
    "The Studio is finishing your previous action. Try again in a moment.",
    "Студия завершает предыдущее действие. Повторите попытку через несколько секунд.",
    "Studiya əvvəlki əməliyyatı tamamlayır. Bir az sonra yenidən cəhd edin.",
  ],
  roles: ["Staff permissions", "Права сотрудников", "Heyət icazələri"],
  pickRole: [
    "Choose a staff role",
    "Выберите роль сотрудника",
    "Heyət rolunu seçin",
  ],
  pickCapability: ["Choose a capability", "Выберите право", "İcazəni seçin"],
  allow: ["Allow", "Разрешить", "İcazə ver"],
  deny: ["Deny", "Запретить", "Qadağan et"],
  inherited: ["Default", "По умолчанию", "Standart"],
  channels: ["Publication channels", "Каналы публикации", "Paylaşım kanalları"],
  clearChannels: ["Clear allowlist", "Очистить список", "Siyahını təmizlə"],
  saveChannels: ["Save channels", "Сохранить каналы", "Kanalları saxla"],
  selectChannels: [
    "Select the allowed channels, then save the list.",
    "Выберите разрешённые каналы и сохраните список.",
    "İcazəli kanalları seçin və siyahını saxlayın.",
  ],
  pickChannel: [
    "Choose a publication channel to begin your draft.",
    "Выберите канал публикации, чтобы начать черновик.",
    "Qaralamaya başlamaq üçün paylaşım kanalı seçin.",
  ],
  changeChannel: ["Change channel", "Сменить канал", "Kanalı dəyiş"],
  publish: ["Publish", "Опубликовать", "Dərc et"],
  next: ["Next", "Далее", "Növbəti"],
  previous: ["Previous", "Назад", "Əvvəlki"],
  edit: [
    "Edit Published Message",
    "Изменить опубликованное сообщение",
    "Dərc edilmiş mesajı dəyiş",
  ],
  delete: [
    "Delete Published Message",
    "Удалить опубликованное сообщение",
    "Dərc edilmiş mesajı sil",
  ],
  history: ["Message History", "История публикаций", "Paylaşım tarixçəsi"],
  templates: ["Saved Templates", "Сохранённые шаблоны", "Saxlanmış şablonlar"],
  settings: ["Announcement Settings", "Настройки объявлений", "Elan ayarları"],
  noChannels: [
    "No publication channels are configured. Ask a server administrator to configure the announcement allowlist.",
    "Каналы для публикаций не настроены. Попросите администратора сервера настроить список разрешённых каналов.",
    "Paylaşım kanalları təyin edilməyib. Server administratorundan icazəli kanal siyahısını tənzimləməsini xahiş edin.",
  ],
  noAccessibleChannels: [
    "No configured channel is accessible to you and the bot. Check channel visibility and the bot’s posting permissions.",
    "Ни один настроенный канал не доступен вам и боту. Проверьте видимость каналов и права бота на публикацию.",
    "Təyin edilmiş kanalların heç biri sizə və bota əlçatan deyil. Kanal görünürlüğünü və botun paylaşım icazələrini yoxlayın.",
  ],
  migrationRequired: [
    "Announcement storage is missing. Ask the deployment owner to apply the announcement database migration.",
    "Хранилище объявлений отсутствует. Попросите владельца развёртывания применить миграцию базы данных для объявлений.",
    "Elan yaddaşı mövcud deyil. Yerləşdirmə sahibindən elanlar üçün verilənlər bazası miqrasiyasını tətbiq etməsini xahiş edin.",
  ],
  storagePermissions: [
    "The bot cannot access announcement storage. Ask the deployment owner to apply the announcement database grants.",
    "У бота нет доступа к хранилищу объявлений. Попросите владельца развёртывания выдать права доступа к таблицам объявлений.",
    "Botun elan yaddaşına girişi yoxdur. Yerləşdirmə sahibindən elan cədvəlləri üçün verilənlər bazası icazələrini tətbiq etməsini xahiş edin.",
  ],
  chooseDestination: [
    "Select a publication channel before previewing the draft.",
    "Выберите канал публикации перед предварительным просмотром.",
    "Qaralamaya baxmazdan əvvəl paylaşım kanalı seçin.",
  ],
  content: ["Message text", "Текст сообщения", "Mesaj mətni"],
  write: ["Write message", "Написать сообщение", "Mesaj yaz"],
  imageOnly: ["Add image", "Добавить изображение", "Şəkil əlavə et"],
  body: [
    "Title, description and color",
    "Заголовок, описание и цвет",
    "Başlıq, təsvir və rəng",
  ],
  heading: ["Title", "Заголовок", "Başlıq"],
  description: ["Description", "Описание", "Təsvir"],
  color: [
    "HEX or blue, green, red, gold, purple",
    "HEX или blue, green, red, gold, purple",
    "HEX və ya blue, green, red, gold, purple",
  ],
  media: ["Images and author", "Изображения и автор", "Şəkillər və müəllif"],
  image: [
    "Main image HTTPS URL",
    "HTTPS-ссылка на основное изображение",
    "Əsas şəklin HTTPS ünvanı",
  ],
  thumbnail: [
    "Thumbnail HTTPS URL",
    "HTTPS-ссылка на миниатюру",
    "Miniatürün HTTPS ünvanı",
  ],
  author: ["Author name", "Имя автора", "Müəllif adı"],
  authorIcon: [
    "Author icon HTTPS URL",
    "HTTPS-ссылка на значок автора",
    "Müəllif ikonunun HTTPS ünvanı",
  ],
  footer: ["Footer and timestamp", "Подвал и время", "Alt yazı və vaxt"],
  footerIcon: [
    "Footer icon HTTPS URL",
    "HTTPS-ссылка на значок подвала",
    "Alt yazı ikonunun HTTPS ünvanı",
  ],
  timestamp: [
    "Timestamp (1 to show, 0 to hide)",
    "Время (1 — показать, 0 — скрыть)",
    "Vaxt (1 — göstər, 0 — gizlət)",
  ],
  field: [
    "Add, replace or remove a field",
    "Добавить, заменить или удалить поле",
    "Sahə əlavə et, dəyiş və ya sil",
  ],
  number: [
    "Position (blank to append)",
    "Позиция (пусто для добавления)",
    "Mövqe (əlavə etmək üçün boş saxlayın)",
  ],
  name: ["Name", "Название", "Ad"],
  value: [
    "Value (blank to remove at position)",
    "Значение (пусто для удаления по позиции)",
    "Dəyər (mövqedən silmək üçün boş)",
  ],
  inline: ["Inline (1 or 0)", "В строке (1 или 0)", "Eyni sətirdə (1 və ya 0)"],
  link: [
    "Add, replace or remove a link",
    "Добавить, заменить или удалить ссылку",
    "Keçid əlavə et, dəyiş və ya sil",
  ],
  url: [
    "HTTPS URL (blank to remove at position)",
    "HTTPS-ссылка (пусто для удаления)",
    "HTTPS ünvanı (silmək üçün boş)",
  ],
  channel: ["Destination channel", "Канал публикации", "Paylaşım kanalı"],
  channelId: ["Channel ID", "ID канала", "Kanal ID-si"],
  actorId: ["Staff user ID", "ID сотрудника", "Əməkdaşın istifadəçi ID-si"],
  filter: ["Filter history", "Фильтры истории", "Tarixçə filtrləri"],
  filterStatus: [
    "Status (published, deleted, missing, failed)",
    "Статус (published, deleted, missing, failed)",
    "Status (published, deleted, missing, failed)",
  ],
  find: [
    "Discord message ID or link",
    "ID или ссылка на сообщение Discord",
    "Discord mesaj ID-si və ya keçidi",
  ],
  allowlist: [
    "Allowed channel IDs, separated by spaces",
    "ID разрешённых каналов через пробел",
    "İcazəli kanal ID-ləri, boşluqla ayırın",
  ],
  log: [
    "Announcement log channel",
    "Канал журнала объявлений",
    "Elan jurnalı kanalı",
  ],
  save: [
    "Save or rename template",
    "Сохранить или переименовать шаблон",
    "Şablonu saxla və ya adını dəyiş",
  ],
  duplicate: [
    "Duplicate as new template",
    "Скопировать в новый шаблон",
    "Yeni şablon kimi kopyala",
  ],
  removeTemplate: [
    "Delete selected template",
    "Удалить выбранный шаблон",
    "Seçilmiş şablonu sil",
  ],
  noRows: [
    "No records match.",
    "Подходящих записей нет.",
    "Uyğun qeyd yoxdur.",
  ],
  intro: [
    "Choose an action. Drafts and previews are private.",
    "Выберите действие. Черновики и предпросмотр видны только вам.",
    "Əməliyyat seçin. Qaralama və önbaxış yalnız sizə görünür.",
  ],
  draft: [
    "Compose your draft, then preview it before publishing.",
    "Подготовьте черновик и откройте предпросмотр перед публикацией.",
    "Qaralamanı hazırlayın və dərc etməzdən əvvəl önbaxışı açın.",
  ],
  preview: ["Preview", "Предпросмотр", "Önbaxış"],
  editDraft: ["Edit draft", "Изменить черновик", "Qaralamanı dəyiş"],
  confirm: ["Confirm", "Подтвердить", "Təsdiqlə"],
  mass: [
    "Confirm with mass mentions",
    "Подтвердить массовые упоминания",
    "Kütləvi qeydlərlə təsdiqlə",
  ],
  cancel: ["Cancel preview", "Отменить предпросмотр", "Önbaxışı ləğv et"],
  discard: ["Discard draft", "Удалить черновик", "Qaralamanı sil"],
  invalid: [
    "Check the channel, fields, HTTPS URLs and Discord message limits.",
    "Проверьте канал, поля, HTTPS-ссылки и лимиты Discord.",
    "Kanalı, sahələri, HTTPS ünvanlarını və Discord limitlərini yoxlayın.",
  ],
  confirmDelete: [
    "Confirm deletion of this published message.",
    "Подтвердите удаление этого сообщения.",
    "Dərc edilmiş mesajın silinməsini təsdiqləyin.",
  ],
  done: [
    "Announcement operation completed.",
    "Операция с объявлением завершена.",
    "Elan əməliyyatı tamamlandı.",
  ],
  templateName: ["Template name", "Название шаблона", "Şablon adı"],
  open: ["Open message", "Открыть сообщение", "Mesajı aç"],
  edited: ["Edited", "Изменено", "Dəyişdirilib"],
  deleted: ["Deleted", "Удалено", "Silinib"],
  statusPending: ["Pending", "Ожидается", "Gözləmədə"],
  statusPublished: ["Published", "Опубликовано", "Dərc edilib"],
  statusDeleted: ["Deleted", "Удалено", "Silinib"],
  statusMissing: [
    "Missing in Discord",
    "Сообщение отсутствует в Discord",
    "Discord-da mesaj yoxdur",
  ],
  statusFailed: ["Failed", "Ошибка", "Uğursuz"],
  statusUncertain: [
    "Needs review",
    "Требуется проверка",
    "Yoxlama tələb olunur",
  ],
  newTemplate: [
    "Start a blank template",
    "Создать пустой шаблон",
    "Boş şablon yarat",
  ],
} as const;
export const announcementCopy = (language: Language, key: keyof typeof copy) =>
  copy[key][languageIndex[language]];

export const defaultTemplateNames = [
  ["General Announcement", "Общее объявление", "Ümumi elan"],
  ["Tournament Announcement", "Объявление турнира", "Turnir elanı"],
  ["Tournament Registration", "Регистрация на турнир", "Turnir qeydiyyatı"],
  ["Match Schedule", "Расписание матчей", "Oyun cədvəli"],
  ["Match Results", "Результаты матчей", "Oyun nəticələri"],
  ["Tournament Winners", "Победители турнира", "Turnir qalibləri"],
  ["Rules Update", "Обновление правил", "Qayda yenilikləri"],
  ["Maintenance Notice", "Технические работы", "Texniki xidmət"],
  ["Important Information", "Важная информация", "Vacib məlumat"],
  ["Server News", "Новости сервера", "Server xəbərləri"],
] as const;

const starterFields = {
  details: ["Details", "Подробности", "Təfərrüatlar"],
  schedule: ["Date and time", "Дата и время", "Tarix və saat"],
  deadline: [
    "Registration deadline",
    "Срок регистрации",
    "Qeydiyyatın son tarixi",
  ],
  format: ["Format", "Формат", "Format"],
  teams: ["Teams", "Команды", "Komandalar"],
  score: ["Score", "Счёт", "Hesab"],
  standings: ["Standings", "Итоговые места", "Yekun sıralama"],
  effective: ["Effective from", "Вступает в силу", "Qüvvəyə minmə tarixi"],
  impact: ["Affected services", "Затронутые сервисы", "Təsirlənən xidmətlər"],
  next: ["Next steps", "Дальнейшие шаги", "Növbəti addımlar"],
} as const;
const templateFields = [
  ["details", "next"],
  ["schedule", "format"],
  ["deadline", "format"],
  ["schedule", "teams"],
  ["teams", "score"],
  ["standings", "details"],
  ["effective", "details"],
  ["schedule", "impact"],
  ["details", "next"],
  ["details", "next"],
] as const;
export function templateStarter(index: number, language: Language) {
  const name = defaultTemplateNames[index]?.[languageIndex[language]];
  if (!name) return undefined;
  return {
    name,
    fields: templateFields[index]!.map((field) => ({
      name: starterFields[field][languageIndex[language]],
      value: "—",
    })),
  };
}
