import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { APP_ROLES, isAppRole, roleHomePath, ROLE_HOME_PATHS } from "../../src/lib/auth/roles";

/** Milestone 5, Phase 3: role-based routing helpers. The database decides the role; these only map it to a home. */
describe("role-based login routing", () => {
  it("each database role routes to its own dashboard", () => {
    assert.equal(roleHomePath("player"), "/dashboard");
    assert.equal(roleHomePath("organiser"), "/organiser");
    assert.equal(roleHomePath("admin"), "/admin");
    assert.deepEqual(ROLE_HOME_PATHS, { player: "/dashboard", organiser: "/organiser", admin: "/admin" });
  });

  it("the role set is exactly player, organiser and admin (no public admin or organiser sign-up role)", () => {
    assert.deepEqual([...APP_ROLES], ["player", "organiser", "admin"]);
  });

  it("an unknown, spoofed or missing role fails closed (no home page)", () => {
    for (const value of ["Admin", "ADMIN", " admin", "admin ", "owner", "superadmin", "moderator", "", null, undefined, 1, {}, ["admin"]]) {
      assert.equal(roleHomePath(value), null, `must not route ${JSON.stringify(value)}`);
      assert.equal(isAppRole(value), false, `must not accept ${JSON.stringify(value)}`);
    }
  });

  it("a role supplied only as a string from a client cannot be mistaken for a database role", () => {
    // Email verification or onboarding status never implies a role; only profiles.role does.
    assert.equal(isAppRole("verified"), false);
    assert.equal(isAppRole("onboarded"), false);
  });
});
