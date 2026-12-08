import { expect, test } from "vitest";
import { capabilities } from "../src/management/policy.js";
import { staffCapability } from "../src/management/platform-access.js";
import { permissionDetails } from "../web/app/permission-catalog.js";

test("every assignable capability has readable text in all supported languages", () => {
  for (const capability of capabilities.filter(staffCapability)) {
    for (const language of ["en", "ru", "az"] as const) {
      const permission = permissionDetails(language, capability);
      expect(permission?.name, capability).toBeTruthy();
      expect(permission?.name).not.toBe(capability);
      expect(permission?.description).toBeTruthy();
      expect(permission?.group).toBeTruthy();
    }
  }
  for (const capability of capabilities.filter(
    (capability) => !staffCapability(capability),
  )) {
    expect(permissionDetails("en", capability)).toBeNull();
  }
});
