import type { Language } from "../localization.js";
import type { Action } from "./policy.js";

type Translation = readonly [string, string, string];
const indexes = { en: 0, ru: 1, az: 2 } as const;
const actionLabels: Record<Action, Translation> = {
  log: ["Log only", "Только запись", "Yalnız qeydə al"],
  channel: ["Channel reminder", "Напоминание в канале", "Kanalda xatırlatma"],
  dm: ["Private reminder", "Личное напоминание", "Şəxsi xatırlatma"],
  delete: ["Delete message", "Удалить сообщение", "Mesajı sil"],
  warn: ["Issue warning", "Вынести предупреждение", "Xəbərdarlıq ver"],
  "delete-warn": [
    "Delete and warn",
    "Удалить и предупредить",
    "Sil və xəbərdarlıq ver",
  ],
  timeout: ["Apply timeout", "Ограничить общение", "Ünsiyyəti məhdudlaşdır"],
  "delete-timeout": [
    "Delete and apply timeout",
    "Удалить и ограничить общение",
    "Sil və ünsiyyəti məhdudlaşdır",
  ],
  review: [
    "Send for staff review",
    "Передать на проверку",
    "Heyətin yoxlamasına göndər",
  ],
};
export const actionLabel = (language: Language, action: Action) =>
  actionLabels[action][indexes[language]];

const outcomes: Record<string, Translation> = {
  pending: ["Pending review", "Ожидает проверки", "Yoxlama gözləyir"],
  processing: ["Processing", "В обработке", "İcra olunur"],
  monitored: [
    "Recorded in Monitor only",
    "Записано в режиме наблюдения",
    "Müşahidə rejimində qeydə alınıb",
  ],
  recorded: ["Recorded", "Записано", "Qeydə alınıb"],
  applied: ["Applied", "Применено", "Tətbiq edilib"],
  "timeout-preserved": [
    "Existing timeout kept",
    "Действующий тайм-аут сохранён",
    "Mövcud məhdudiyyət saxlanılıb",
  ],
  cooldown: [
    "Reminder on cooldown",
    "Пауза между напоминаниями",
    "Xatırlatma fasiləsi davam edir",
  ],
  failed: ["Failed", "Ошибка применения", "İcra alınmadı"],
  partial: ["Partially applied", "Применено частично", "Qismən tətbiq edilib"],
  uncertain: [
    "Outcome unconfirmed",
    "Результат не подтверждён",
    "Nəticə təsdiqlənməyib",
  ],
  confirmed: ["Confirmed", "Подтверждено", "Təsdiqlənib"],
  "false-positive": [
    "False positive",
    "Ложное срабатывание",
    "Yanlış aşkarlama",
  ],
  saved: ["Saved", "Сохранено", "Saxlanılıb"],
};
export const outcomeLabel = (language: Language, outcome: string) =>
  outcomes[outcome]?.[indexes[language]] ?? outcome;

const categoryLabels: Record<string, Translation> = {
  words: ["Prohibited words", "Запрещённые слова", "Qadağan olunmuş sözlər"],
  language: ["Channel language", "Язык канала", "Kanalın dili"],
  spam: ["Spam and flood", "Спам и флуд", "Spam və flud"],
  links: ["Links and advertisements", "Ссылки и реклама", "Keçidlər və reklam"],
  mentions: ["Mentions", "Упоминания", "Etiketləmələr"],
};
export const ruleLabel = (language: Language, category: string) =>
  categoryLabels[category]?.[indexes[language]] ?? category;
