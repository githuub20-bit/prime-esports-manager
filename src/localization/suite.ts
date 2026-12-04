import type { Language } from "../localization.js";

export const suite = {
  members: [
    "Member management",
    "Управление участниками",
    "Üzvlərin idarə edilməsi",
  ],
  cases: ["Moderation cases", "Дела модерации", "Moderasiya işləri"],
  logging: ["Logging configuration", "Настройка журналов", "Jurnal ayarları"],
  entrance: [
    "Entrance & verification",
    "Вход и верификация",
    "Giriş və təsdiqləmə",
  ],
  server: ["Server settings", "Настройки сервера", "Server ayarları"],
  language: ["Language settings", "Язык интерфейса", "Dil ayarları"],
  home: ["Home", "Главная", "Ana səhifə"],
  back: ["Back", "Назад", "Geri"],
  close: ["Close", "Закрыть", "Bağla"],
  closed: ["Panel closed.", "Панель закрыта.", "Panel bağlandı."],
  refresh: ["Refresh", "Обновить", "Yenilə"],
  expired: [
    "Open /manager again. This session is closed, expired, or belongs to another user.",
    "Откройте /manager заново. Сеанс закрыт, истёк или принадлежит другому пользователю.",
    "/manager əmrini yenidən açın. Sessiya bağlanıb, vaxtı bitib və ya başqa istifadəçiyə məxsusdur.",
  ],
  durationInput: [
    "Duration (for example 30m)",
    "Срок (например, 30m)",
    "Müddət (məsələn, 30m)",
  ],
  recoverPublish: [
    "Recover publication",
    "Проверить публикацию",
    "Dərci yoxla",
  ],
  membersTotal: ["Members", "Участники", "Üzvlər"],
  tempTotal: [
    "Active temporary roles",
    "Активные временные роли",
    "Aktiv müvəqqəti rollar",
  ],
  caseTotal: [
    "Recorded moderation cases",
    "Зарегистрированные дела",
    "Qeydə alınmış moderasiya işləri",
  ],
  logTotal: [
    "Configured log destinations",
    "Настроенные журналы",
    "Təyin edilmiş jurnal kanalları",
  ],
  uptime: ["Uptime", "Время работы", "İşləmə müddəti"],
  version: ["Version", "Версия", "Versiya"],
  enabled: ["Enabled", "Включено", "Aktivdir"],
  disabled: ["Disabled", "Отключено", "Söndürülüb"],
  configured: ["Configured", "Настроено", "Təyin edilib"],
  notConfigured: ["Not configured", "Не настроено", "Təyin edilməyib"],
  unverified: [
    "Unverified role",
    "Роль без верификации",
    "Təsdiqlənməmiş üzv rolu",
  ],
  verified: ["Verified role", "Роль с верификацией", "Təsdiqlənmiş üzv rolu"],
  testRole: [
    "Test verification role",
    "Тестовая роль",
    "Sınaq təsdiqləmə rolu",
  ],
  entranceChannel: ["Entrance channel", "Канал входа", "Giriş kanalı"],
  rulesChannel: ["Rules channel", "Канал правил", "Qaydalar kanalı"],
  verifyChannel: [
    "Verification channel",
    "Канал верификации",
    "Təsdiqləmə kanalı",
  ],
  verifyLogs: [
    "Verification log channel",
    "Канал журнала верификации",
    "Təsdiqləmə jurnalı kanalı",
  ],
  official: ["Official website", "Официальный сайт", "Rəsmi sayt"],
  artwork: ["Banner URL", "URL баннера", "Banner URL-i"],
  welcome: ["Welcome message", "Приветствие", "Salamlama mətni"],
  rules: ["Rules message", "Сообщение с правилами", "Qaydalar mətni"],
  instructions: [
    "Verification instructions",
    "Инструкции по верификации",
    "Təsdiqləmə təlimatı",
  ],
  editCopy: ["Edit text", "Изменить текст", "Mətni dəyiş"],
  editLinks: [
    "Edit website and banner",
    "Изменить сайт и баннер",
    "Sayt və banneri dəyiş",
  ],
  chooseAction: ["Choose an action", "Выберите действие", "Əməliyyatı seçin"],
  assignmentId: [
    "Assignment ID",
    "Идентификатор назначения",
    "Təyinatın identifikatoru",
  ],
  amount: ["Number of messages", "Количество сообщений", "Mesaj sayı"],
  chooseField: ["Choose a setting", "Выберите настройку", "Ayarı seçin"],
  chooseCategory: [
    "Choose a log category",
    "Выберите категорию журнала",
    "Jurnal kateqoriyasını seçin",
  ],
  channelId: [
    "Enter channel ID",
    "Введите ID канала",
    "Kanal ID-sini daxil edin",
  ],
  logChannelSaved: [
    "Log channel saved",
    "Канал журнала сохранён",
    "Jurnal kanalı saxlanıldı",
  ],
  chooseChannel: [
    "Choose an existing channel",
    "Выберите существующий канал",
    "Mövcud kanal seçin",
  ],
  chooseRole: [
    "Choose an existing role",
    "Выберите существующую роль",
    "Mövcud rol seçin",
  ],
  clear: [
    "Clear optional value",
    "Очистить необязательное значение",
    "İxtiyari dəyəri sil",
  ],
  preview: ["Preview", "Предпросмотр", "Önizləmə"],
  publish: [
    "Publish or update",
    "Опубликовать или обновить",
    "Dərc et və ya yenilə",
  ],
  publishPrompt: [
    "Confirm publishing or updating the public entrance messages.",
    "Подтвердите публикацию или обновление публичных сообщений входа.",
    "İctimai giriş mesajlarının dərcini və ya yenilənməsini təsdiqləyin.",
  ],
  published: [
    "Entrance messages are up to date.",
    "Сообщения входа обновлены.",
    "Giriş mesajları yeniləndi.",
  ],
  reconciliation: [
    "An earlier publication needs reconciliation. Refresh checks the stored message without posting a duplicate.",
    "Предыдущая публикация требует проверки. Обновление проверит сохранённое сообщение без повторной публикации.",
    "Əvvəlki dərc yoxlanmalıdır. Yeniləmə saxlanmış mesajı təkrar dərc etmədən yoxlayır.",
  ],
  finish: [
    "Finish authorization",
    "Завершить авторизацию",
    "Avtorizasiyanı tamamla",
  ],
  pending: [
    "Official website integration is pending. No account has been linked and no verification role has been granted.",
    "Интеграция с официальным сайтом ожидает согласования. Аккаунт не привязан, роль верификации не выдана.",
    "Rəsmi saytla inteqrasiya razılaşdırılmayıb. Hesab əlaqələndirilmədi və təsdiqləmə rolu verilmədi.",
  ],
  defaultWelcome: [
    "Welcome to Prime Tank eSports.",
    "Добро пожаловать в Prime Tank eSports.",
    "Prime Tank eSports-a xoş gəlmisiniz.",
  ],
  defaultRules: [
    "Read the server rules before participating.",
    "Ознакомьтесь с правилами сервера перед участием.",
    "İştirak etməzdən əvvəl server qaydalarını oxuyun.",
  ],
  defaultVerify: [
    "Sign in using the official eSports website link above. Select Finish authorization to continue in Discord. Enter your game password only on the official site.",
    "Войдите на официальный сайт eSports по ссылке выше. Нажмите «Завершить авторизацию», чтобы продолжить в Discord. Вводите пароль от игры только на официальном сайте.",
    "Yuxarıdakı keçiddən rəsmi eSports saytına daxil olun. Discord-da davam etmək üçün «Avtorizasiyanı tamamla» düyməsini seçin. Oyun şifrənizi yalnız rəsmi saytda daxil edin.",
  ],
  publicAz: [
    "Azerbaijani public instructions",
    "Публичные инструкции на азербайджанском",
    "İctimai Azərbaycan dili təlimatı",
  ],
  test: [
    "Simulate verification",
    "Симулировать верификацию",
    "Təsdiqləməni sınaqdan keçir",
  ],
  testDone: [
    "Simulation only. No game account was linked.",
    "Только симуляция. Игровой аккаунт не привязан.",
    "Yalnız sınaqdır. Oyun hesabı əlaqələndirilmədi.",
  ],
  testPrompt: [
    "Confirm applying the isolated test role to your own test identity.",
    "Подтвердите выдачу изолированной тестовой роли себе.",
    "Təcrid edilmiş sınaq rolunun öz hesabınıza verilməsini təsdiqləyin.",
  ],
  saved: ["Settings saved.", "Настройки сохранены.", "Ayarlar saxlanıldı."],
  retention: [
    "Passive log retention (days)",
    "Срок хранения событий (дней)",
    "Passiv jurnalın saxlanma müddəti (gün)",
  ],
  auditUnknown: [
    "Unknown actor",
    "Исполнитель неизвестен",
    "İcraçı məlum deyil",
  ],
  before: ["Before", "До", "Əvvəl"],
  after: ["After", "После", "Sonra"],
  review: [
    "Review uncertain records",
    "Проверить неопределённые записи",
    "Qeyri-müəyyən qeydləri yoxla",
  ],
  noReplay: [
    "Acknowledged after manual inspection; no Discord action was repeated.",
    "Подтверждено после ручной проверки; действие Discord не повторялось.",
    "Əl ilə yoxlamadan sonra qeydə alındı. Discord əməliyyatı təkrarlanmadı.",
  ],
  linkedCase: ["Case or assignment", "Дело или назначение", "İş və ya təyinat"],
  deleted: ["Deleted", "Удалено", "Silindi"],
  promptReason: [
    "Reason and optional duration",
    "Причина и необязательный срок",
    "Səbəb və ixtiyari müddət",
  ],
  memberWarn: [
    "Warn selected member",
    "Предупредить участника",
    "Seçilmiş üzvə xəbərdarlıq et",
  ],
  memberTimeout: [
    "Timeout selected member",
    "Ограничить участника",
    "Seçilmiş üzvü məhdudlaşdır",
  ],
  panelHint: [
    "Explore the server and manage the features you are authorized to use.",
    "Просматривайте сервер и управляйте доступными функциями.",
    "Serverə baxın və icazəniz olan funksiyaları idarə edin.",
  ],
} as const;

export const languageIndex = { en: 0, ru: 1, az: 2 } as const;
export function t(language: Language, key: keyof typeof suite) {
  return suite[key][languageIndex[language]];
}
