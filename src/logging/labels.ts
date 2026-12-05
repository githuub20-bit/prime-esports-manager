import type { Language } from "../localization.js";
import { languageIndex } from "../localization/suite.js";
import { actions, type LogCategory } from "./events.js";

const operationNames: Record<string, readonly [string, string, string]> = {
  warn: ["Warning", "Предупреждение", "Xəbərdarlıq"],
  timeout: ["Timeout", "Ограничение общения", "Ünsiyyət məhdudiyyəti"],
  untimeout: [
    "Timeout removal",
    "Снятие ограничения",
    "Məhdudiyyətin götürülməsi",
  ],
  kick: ["Kick", "Исключение", "Serverdən çıxarma"],
  ban: ["Ban", "Блокировка", "Bloklama"],
  unban: ["Unban", "Разблокировка", "Blokun açılması"],
  purge: ["Message purge", "Удаление сообщений", "Mesajların silinməsi"],
  slowmode: ["Slowmode", "Медленный режим", "Yavaş rejim"],
  lock: ["Channel lock", "Закрытие канала", "Kanalın bağlanması"],
  unlock: ["Channel unlock", "Открытие канала", "Kanalın açılması"],
  add: ["Role assignment", "Выдача роли", "Rolun verilməsi"],
  remove: ["Role removal", "Снятие роли", "Rolun götürülməsi"],
  temp: [
    "Temporary role assignment",
    "Выдача временной роли",
    "Müvəqqəti rolun verilməsi",
  ],
  extend: [
    "Temporary role extension",
    "Продление временной роли",
    "Müvəqqəti rolun uzadılması",
  ],
  shorten: [
    "Temporary role reduction",
    "Сокращение срока роли",
    "Müvəqqəti rolun müddətinin qısaldılması",
  ],
};

export function operationTitle(language: Language, action: string): string {
  return (
    operationNames[action]?.[languageIndex[language]] ??
    eventTitle(language, action)
  );
}

const management: Record<string, readonly [string, string, string]> = {
  "automod.incident": [
    "Automatic moderation incident",
    "Случай автомодерации",
    "Avtomatik moderasiya hadisəsi",
  ],
  "automod.configuration": [
    "Automatic moderation settings",
    "Настройки автомодерации",
    "Avtomatik moderasiya ayarları",
  ],
  "automod.review": [
    "Incident review",
    "Проверка случая",
    "Hadisənin yoxlanması",
  ],
  "announcement.permissions": [
    "Announcement permissions",
    "Права на публикацию объявлений",
    "Elan icazələri",
  ],
  "announcement.text": [
    "Message publication",
    "Публикация сообщения",
    "Mesajın dərc edilməsi",
  ],
  "announcement.send": [
    "Message publication",
    "Публикация сообщения",
    "Mesajın dərc edilməsi",
  ],
  "announcement.embed": [
    "Embed publication",
    "Публикация карточки",
    "Kartın dərc edilməsi",
  ],
  "announcement.edit": [
    "Published message edit",
    "Изменение публикации",
    "Paylaşımın dəyişdirilməsi",
  ],
  "announcement.delete": [
    "Published message deletion",
    "Удаление публикации",
    "Paylaşımın silinməsi",
  ],
  "announcement.settings": [
    "Announcement settings",
    "Настройки объявлений",
    "Elan ayarları",
  ],
  "announcement.templateCreate": [
    "Template creation",
    "Создание шаблона",
    "Şablonun yaradılması",
  ],
  "announcement.templateEdit": [
    "Template update",
    "Изменение шаблона",
    "Şablonun dəyişdirilməsi",
  ],
  "announcement.templateDelete": [
    "Template deletion",
    "Удаление шаблона",
    "Şablonun silinməsi",
  ],
  add: actions.roleAdd,
  remove: actions.roleRemove,
  warn: ["Warning", "Предупреждение", "Xəbərdarlıq"],
  temp: [
    "Temporary role assigned",
    "Временная роль выдана",
    "Müvəqqəti rol verildi",
  ],
  extend: [
    "Temporary role extended",
    "Временная роль продлена",
    "Müvəqqəti rolun müddəti uzadıldı",
  ],
  shorten: [
    "Temporary role shortened",
    "Срок роли сокращён",
    "Müvəqqəti rolun müddəti qısaldıldı",
  ],
  cancel: [
    "Temporary role cancellation",
    "Отмена временной роли",
    "Müvəqqəti rolun ləğvi",
  ],
  purge: ["Messages purged", "Сообщения очищены", "Mesajlar toplu silindi"],
  lock: ["Channel locked", "Канал закрыт", "Kanal bağlandı"],
  unlock: ["Channel unlocked", "Канал открыт", "Kanal açıldı"],
  "temporary.expired": [
    "Temporary role expired",
    "Срок временной роли истёк",
    "Müvəqqəti rolun vaxtı bitdi",
  ],
  "temporary.revoked": [
    "Temporary role revoked",
    "Временная роль отозвана",
    "Müvəqqəti rol ləğv edildi",
  ],
  "temporary.recovery": [
    "Temporary role reconciled",
    "Временная роль сверена",
    "Müvəqqəti rol yoxlanıldı",
  ],
  "management.authorization": actions.commandDenied,
  "configuration.test": [
    "Audit delivery test",
    "Проверка доставки журнала",
    "Jurnal göndərişi sınağı",
  ],
  "configuration.logs.set": [
    "Log destination set",
    "Канал журнала назначен",
    "Jurnal kanalı təyin edildi",
  ],
  "configuration.staff": [
    "Staff policy changed",
    "Права сотрудников изменены",
    "Əməkdaş qaydası dəyişdi",
  ],
  "configuration.roles": [
    "Role policy changed",
    "Правила ролей изменены",
    "Rol qaydası dəyişdi",
  ],
  "verification-simulation": actions.verificationTest,
};

export function eventTitle(language: Language, action: string): string {
  if (action.startsWith("notification.")) {
    const labels = [
      "Player notification",
      "Уведомление игроку",
      "Oyunçu bildirişi",
    ];
    return (
      labels[languageIndex[language]] +
      " · " +
      operationTitle(language, action.slice("notification.".length))
    );
  }
  return (
    (actions[action as keyof typeof actions] ?? management[action])?.[
      languageIndex[language]
    ] ?? action
  );
}

const categoryNames: Record<LogCategory, readonly [string, string, string]> = {
  "member-logs": ["Members", "Участники", "Üzvlər"],
  "role-logs": ["Roles", "Роли", "Rollar"],
  "moderation-logs": ["Moderation", "Модерация", "Moderasiya"],
  "message-logs": ["Messages", "Сообщения", "Mesajlar"],
  "voice-logs": ["Voice", "Голос", "Səs"],
  "channel-logs": ["Channels", "Каналы", "Kanallar"],
  "server-logs": ["Server", "Сервер", "Server"],
  "command-logs": ["Commands", "Команды", "Əmrlər"],
  "system-logs": ["System", "Система", "Sistem"],
  "verification-logs": ["Verification", "Верификация", "Təsdiqləmə"],
  "announcement-logs": ["Announcements", "Объявления", "Elanlar"],
  "automod-logs": ["Auto Moderation", "Автомодерация", "Avtomatik moderasiya"],
  "automod-deletion-logs": [
    "Automatic deletions",
    "Автоматические удаления",
    "Avtomatik silinmələr",
  ],
  "automod-language-logs": [
    "Language violations",
    "Языковые нарушения",
    "Dil qaydasının pozulması",
  ],
  "automod-spam-logs": ["Spam incidents", "Случаи спама", "Spam hadisələri"],
  "automod-link-logs": [
    "Link incidents",
    "Нарушения со ссылками",
    "Keçid pozuntuları",
  ],
  "automod-punishment-logs": [
    "Automatic penalties",
    "Автоматические наказания",
    "Avtomatik cəzalar",
  ],
  "automod-config-logs": [
    "Auto Moderation changes",
    "Изменения автомодерации",
    "Avtomatik moderasiya dəyişiklikləri",
  ],
  "automod-failure-logs": [
    "Auto Moderation failures",
    "Сбои автомодерации",
    "Avtomatik moderasiya xətaları",
  ],
};
export function categoryLabel(language: Language, category: LogCategory) {
  return categoryNames[category][languageIndex[language]];
}
const deliveries: Record<string, readonly [string, string, string]> = {
  sent: ["Delivered", "Доставлено", "Göndərildi"],
  queued: ["Queued", "В очереди", "Növbədə"],
  pending: ["Pending", "Ожидает", "Gözləmədə"],
  retry: [
    "Retry scheduled",
    "Повтор запланирован",
    "Təkrar cəhd planlaşdırılıb",
  ],
  sending: ["Sending", "Отправляется", "Göndərilir"],
  failed: ["Delivery failed", "Ошибка доставки", "Göndəriş baş tutmadı"],
  uncertain: [
    "Delivery unconfirmed",
    "Доставка не подтверждена",
    "Göndəriş təsdiqlənməyib",
  ],
  disabled: ["Disabled", "Отключено", "Söndürülüb"],
  skipped: ["Skipped", "Пропущено", "Ötürüldü"],
  unconfigured: ["No destination", "Канал не задан", "Kanal təyin edilməyib"],
};
export function deliveryLabel(language: Language, state: string) {
  return deliveries[state]?.[languageIndex[language]] ?? state;
}
