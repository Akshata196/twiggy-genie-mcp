// The only place that reads the behaviour flags from the environment (PLAN 2.4, 2.9).
// The pure functions in src/core take these as options and never touch process.env.

export interface Settings {
  enforceHours: boolean; // ENFORCE_HOURS, default false (PLAN A1)
  strictProfileBudget: boolean; // STRICT_PROFILE_BUDGET, default false (PLAN A5)
}

export function readSettings(env: Record<string, string | undefined> = process.env): Settings {
  return {
    enforceHours: env.ENFORCE_HOURS === "true",
    strictProfileBudget: env.STRICT_PROFILE_BUDGET === "true",
  };
}
