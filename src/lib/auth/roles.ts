/**
 * Role model for Milestone 5, Phase 3. The database (profiles.role) is the only source of truth.
 * Nothing in the browser, URL, local storage or a form can choose a role; these helpers only map a role that the
 * server has already read from the database to its home page. An unknown value maps to null (fail closed).
 *   player     public account: browses tournaments, registers, sees only its own data
 *   organiser  created or approved by the Master Admin: manages only its own tournaments
 *   admin      the single Master Admin (platform owner): full platform administration
 */
export const APP_ROLES = ["player", "organiser", "admin"] as const;
export type AppRole = (typeof APP_ROLES)[number];

export function isAppRole(value: unknown): value is AppRole {
  return typeof value === "string" && (APP_ROLES as readonly string[]).includes(value);
}

export const ROLE_HOME_PATHS: Record<AppRole, string> = {
  player: "/dashboard",
  organiser: "/organiser",
  admin: "/admin",
};

/** Home page for a database role, or null when the role is not recognised (callers must refuse access). */
export function roleHomePath(value: unknown): string | null {
  return isAppRole(value) ? ROLE_HOME_PATHS[value] : null;
}
