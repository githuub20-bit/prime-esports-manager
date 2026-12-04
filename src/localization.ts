import { az } from "./localization/az.js";

export const en = {
  managerDescription: "Open the Prime eSports management panel",
  helpDescription: "List the commands available to you",
  statusDescription: "Check the bot's service status",
  languageDescription: "View or change your response language",
  languageOption: "Language to use for your responses",
  panelTitle: "Prime Tanki eSports",
  panelOverview: "Management panel for the test server.",
  panelFooter: "Prime eSports Manager • P1",
  panelSelect: "Choose a panel view",
  overview: "Overview",
  status: "Service status",
  refresh: "Refresh status",
  helpTitle: "Available commands",
  gateway: "Discord Gateway",
  database: "PostgreSQL",
  available: "Connected",
  unavailable: "Unavailable",
  languageCurrent: "Current language: English.",
  languageSaved: "Your response language is now English.",
  forbidden: "You do not have permission to use this action.",
  wrongGuild: "This action is only available in the configured test server.",
  unknown:
    "This action is no longer available. Open the panel again or use /help.",
  failed: "The request could not be completed. Please try again.",
};

type MessageKey = keyof typeof en;

export const ru: Record<MessageKey, string> = {
  managerDescription: "Открыть панель управления Prime eSports",
  helpDescription: "Показать доступные вам команды",
  statusDescription: "Проверить состояние сервисов бота",
  languageDescription: "Посмотреть или изменить язык ответов",
  languageOption: "Язык ответов бота",
  panelTitle: "Prime Tanki eSports",
  panelOverview: "Панель управления тестовым сервером.",
  panelFooter: "Prime eSports Manager • P1",
  panelSelect: "Выберите раздел панели",
  overview: "Обзор",
  status: "Состояние сервисов",
  refresh: "Обновить состояние",
  helpTitle: "Доступные команды",
  gateway: "Шлюз Discord",
  database: "PostgreSQL",
  available: "Подключён",
  unavailable: "Недоступен",
  languageCurrent: "Текущий язык: русский.",
  languageSaved: "Язык ответов изменён на русский.",
  forbidden: "У вас нет прав для выполнения этого действия.",
  wrongGuild: "Это действие доступно только на настроенном тестовом сервере.",
  unknown:
    "Это действие больше недоступно. Откройте панель заново или используйте /help.",
  failed: "Не удалось выполнить запрос. Попробуйте ещё раз.",
};

export const languages = {
  az: "Azərbaycan dili",
  en: "English",
  ru: "Русский",
} as const;
export const catalogs: Record<Language, Record<MessageKey, string>> = {
  en,
  ru,
  az,
};
export type Language = keyof typeof languages;

export function isLanguage(value: unknown): value is Language {
  return typeof value === "string" && Object.hasOwn(languages, value);
}

export function resolveLanguage(
  preference: unknown,
  discordLocale: string,
): Language {
  if (isLanguage(preference)) return preference;
  const base = discordLocale.toLowerCase().split("-")[0];
  return isLanguage(base) ? base : "en";
}

export function translate(language: Language, key: MessageKey): string {
  return catalogs[language][key];
}
