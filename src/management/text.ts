import { managementAz } from "../localization/management-az.js";
import type { Language } from "../localization.js";

export const phrases = {
  denied: [
    "Permission or hierarchy check failed.",
    "Недостаточно прав или нарушена иерархия ролей.",
  ],
  conflict: [
    "This action conflicts with an existing operation or role assignment.",
    "Действие конфликтует с существующей операцией или назначением роли.",
  ],
  invalid: [
    "Check the selected entities, reason and duration.",
    "Проверьте выбранные объекты, причину и срок.",
  ],
  temporaryWouldExpire: [
    "That reduction would end the assignment now. Use Cancel assignment to end it early.",
    "После сокращения срок уже истечёт. Для досрочного завершения отмените назначение.",
  ],
  temporaryTooLong: [
    "The assignment cannot exceed 30 days from its start.",
    "Назначение не может действовать дольше 30 дней с момента выдачи.",
  ],
  channelUnavailable: [
    "The channel was deleted, belongs to another server, or is not visible to you or the bot.",
    "Канал удалён, принадлежит другому серверу или недоступен вам либо боту.",
  ],
  channelType: [
    "Choose a text or announcement channel.",
    "Выберите текстовый канал или канал объявлений.",
  ],
  channelBotPermissions: [
    "The bot lacks the channel permissions needed for this setting.",
    "Боту не хватает прав в канале для этой настройки.",
  ],
  missing: ["No matching records.", "Записи не найдены."],
  done: ["Completed", "Выполнено"],
  failed: [
    "The operation failed or needs staff review.",
    "Операция не выполнена или требует проверки.",
  ],
  confirm: [
    "Confirm this operation within two minutes.",
    "Подтвердите операцию в течение двух минут.",
  ],
  confirmationInvalid: [
    "This confirmation is expired, already used, or belongs to another staff member.",
    "Подтверждение истекло, уже использовано или принадлежит другому сотруднику.",
  ],
  approve: ["Confirm", "Подтвердить"],
  previous: ["Previous", "Назад"],
  next: ["Next", "Далее"],
  role: ["Role management", "Управление ролями"],
  temporary: ["Temporary roles", "Временные роли"],
  moderate: ["Moderation", "Модерация"],
  history: ["Member history", "История участника"],
  audit: ["Audit logs", "Журнал аудита"],
  staff: ["Staff permissions", "Права сотрудников"],
  status: ["Service status", "Состояние сервисов"],
  overview: ["Overview", "Обзор"],
  roleHint: [
    "Use /role info, list, add, remove or history.",
    "Используйте /role info, list, add, remove или history.",
  ],
  tempHint: [
    "Use /role temp to assign a role and /role temporary to view assignments.",
    "Используйте /role temp для выдачи роли и /role temporary для просмотра.",
  ],
  modHint: [
    "Use /help to see your available moderation commands.",
    "Используйте /help для просмотра доступных команд модерации.",
  ],
  historyHint: [
    "Use /history user to search moderation cases for a member.",
    "Используйте /history user для поиска дел участника.",
  ],
  auditHint: [
    "Review audit events or use /config logs to manage destinations.",
    "Просмотрите события аудита или используйте /config logs для настройки каналов.",
  ],
  staffHint: [
    "Use /config staff and /config roles to configure policies by role ID.",
    "Используйте /config staff и /config roles для настройки правил по ID роли.",
  ],
  recent: ["Show recent records", "Показать последние записи"],
  caseLookup: ["Find a case", "Найти дело"],
  caseNumber: ["Case number", "Номер дела"],
  reason: ["Reason", "Причина"],
  actor: ["Moderator", "Модератор"],
  target: ["Target", "Цель"],
  expires: ["Expires", "Истекает"],
  duration: ["Duration (seconds)", "Срок (секунды)"],
  pending: ["Pending", "Ожидает"],
  running: ["Running", "Выполняется"],
  successful: ["Successful", "Успешно"],
  active: ["Active", "Активно"],
  expired: ["Expired", "Истекло"],
  revoked: ["Revoked", "Отозвано"],
  reviewed: ["Manually reviewed", "Проверено вручную"],
  uncertain: ["Needs review", "Требуется проверка"],
  processing: ["Processing", "Обрабатывается"],
  deniedOutcome: ["Denied", "Отказано"],
  failedOutcome: ["Failed", "Ошибка"],
  sent: ["Delivered", "Доставлено"],
  blocked: ["Discord refused the DM", "Discord отклонил личное сообщение"],
  confirmationDenied: ["Confirmation rejected", "Подтверждение отклонено"],
} as const;

export const managementCatalogAz: Record<keyof typeof phrases, string> =
  managementAz;
export function wording(language: Language, key: keyof typeof phrases) {
  return language === "az"
    ? managementCatalogAz[key]
    : phrases[key][language === "ru" ? 1 : 0];
}
export function timestamp(date: Date) {
  return "<t:" + Math.floor(date.getTime() / 1000) + ":f>";
}
export function stateLabel(language: Language, state: string) {
  if (state === "denied") return wording(language, "deniedOutcome");
  if (state === "failed") return wording(language, "failedOutcome");
  return Object.hasOwn(phrases, state)
    ? wording(language, state as keyof typeof phrases)
    : state;
}
