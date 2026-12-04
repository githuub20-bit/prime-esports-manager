import { describe, expect, it } from "vitest";
import { isLanguage, resolveLanguage, translate } from "../src/localization.js";

describe("localization", () => {
  it("uses an explicit preference before Discord locale", () => {
    expect(resolveLanguage("en", "ru")).toBe("en");
    expect(resolveLanguage("ru", "en-US")).toBe("ru");
  });

  it("uses Discord Russian or defaults to English", () => {
    expect(resolveLanguage(undefined, "RU-ru")).toBe("ru");
    expect(resolveLanguage("invalid", "de")).toBe("en");
    expect(isLanguage("russian")).toBe(false);
  });

  it("provides distinct English and Russian user messages", () => {
    expect(translate("en", "refresh")).toBe("Refresh status");
    expect(translate("ru", "refresh")).toBe("Обновить состояние");
  });
});
