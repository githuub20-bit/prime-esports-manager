import type { Language } from "../localization.js";
import { languageIndex } from "./suite.js";

const titles = {
  "automod.delete": ["Message removed", "Сообщение удалено", "Mesaj silindi"],
  "automod.reminder": [
    "Server rules reminder",
    "Напоминание о правилах",
    "Server qaydaları barədə xatırlatma",
  ],
  warn: ["Warning issued", "Вынесено предупреждение", "Xəbərdarlıq verildi"],
  mute: [
    "Temporary mute applied",
    "Общение временно ограничено",
    "Müvəqqəti susdurulma tətbiq edildi",
  ],
  timeout: [
    "Discord timeout applied",
    "Наложен тайм-аут Discord",
    "Discord taym-autu tətbiq edildi",
  ],
  untimeout: [
    "Discord timeout removed",
    "Тайм-аут Discord снят",
    "Discord taym-autu götürüldü",
  ],
  kick: [
    "Removed from the server",
    "Вы исключены с сервера",
    "Serverdən çıxarıldınız",
  ],
  ban: [
    "Server ban applied",
    "Доступ к серверу заблокирован",
    "Serverə giriş bloklandı",
  ],
  unban: [
    "Server ban lifted",
    "Блокировка на сервере снята",
    "Server bloklaması götürüldü",
  ],
  add: ["Role assigned", "Роль выдана", "Rol verildi"],
  remove: ["Role removed", "Роль снята", "Rol götürüldü"],
  temp: [
    "Temporary role assigned",
    "Выдана временная роль",
    "Müvəqqəti rol verildi",
  ],
  extend: ["Duration extended", "Срок продлён", "Müddət uzadıldı"],
  shorten: ["Duration reduced", "Срок сокращён", "Müddət qısaldıldı"],
  cancel: [
    "Temporary assignment ended early",
    "Временное назначение завершено досрочно",
    "Müvəqqəti təyinat vaxtından əvvəl bitdi",
  ],
  "temporary.expired": [
    "Temporary role expired",
    "Срок временной роли истёк",
    "Müvəqqəti rolun müddəti bitdi",
  ],
} as const;

const fields = {
  player: ["Player", "Игрок", "Oyunçu"],
  role: ["Role", "Роль", "Rol"],
  reference: ["Reference", "Номер записи", "İstinad"],
  case: ["Case ID", "Номер дела", "İş nömrəsi"],
  assignment: ["Assignment", "Назначение", "Təyinat"],
  original: ["Original duration", "Исходный срок", "İlkin müddət"],
  previous: [
    "Previous total duration",
    "Прежний общий срок",
    "Əvvəlki ümumi müddət",
  ],
  added: ["Time added", "Добавлено", "Əlavə olunan vaxt"],
  reduced: ["Time removed", "Сокращено на", "Çıxılan vaxt"],
  total: ["Updated total duration", "Новый общий срок", "Yeni ümumi müddət"],
  remaining: ["Time remaining", "Осталось", "Qalan vaxt"],
  issued: ["Issued", "Назначено", "Tətbiq vaxtı"],
  previousExpiry: [
    "Previous expiration",
    "Прежнее окончание",
    "Əvvəlki bitmə vaxtı",
  ],
  newExpiry: ["Updated expiration", "Новое окончание", "Yeni bitmə vaxtı"],
  expires: ["Expires", "Истекает", "Bitmə vaxtı"],
  ended: ["Completed", "Завершено", "Tamamlanma vaxtı"],
  status: ["Status", "Статус", "Status"],
  active: ["Active", "Действует", "Aktiv"],
  expired: ["Expired", "Срок истёк", "Müddət bitdi"],
  removed: ["Removed", "Снято", "Götürüldü"],
  recorded: ["Recorded", "Записано", "Qeydə alındı"],
  appeal: [
    "Appeal instructions",
    "Как подать апелляцию",
    "Apellyasiya qaydaları",
  ],
  footer: [
    "Prime Tanki eSports · Player notifications",
    "Prime Tanki eSports · Уведомления игрокам",
    "Prime Tanki eSports · Oyunçu bildirişləri",
  ],
} as const;

export type NotificationTemplate = keyof typeof titles;
export function notificationTitle(
  language: Language,
  template: NotificationTemplate,
) {
  return titles[template][languageIndex[language]];
}
export function notificationLabel(
  language: Language,
  field: keyof typeof fields,
) {
  return fields[field][languageIndex[language]];
}
