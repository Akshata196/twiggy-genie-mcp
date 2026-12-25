import { z } from "zod";
import { canonicalAllergens } from "../core/allergens";
import { normalizeDiet } from "../core/diet";
import type { Diet } from "../core/types";
import { getPool } from "../db/client";
import { fail, type Result } from "./types";

export interface Profile {
  id: string;
  email: string;
  name: string;
  diet: Diet;
  allergens: string[];
  city: string | null;
  address: { line?: string; lat: number; lng: number } | null;
  budget: number | null;
  is_eval: boolean;
  is_demo: boolean;
}

const PROFILE_COLUMNS = "id, email, name, diet, allergens, city, address, budget, is_eval, is_demo";

export function rowToProfile(r: Record<string, any>): Profile {
  return {
    id: r.id, email: r.email, name: r.name, diet: r.diet, allergens: r.allergens ?? [],
    city: r.city ?? null, address: r.address ?? null, budget: r.budget ?? null,
    is_eval: r.is_eval, is_demo: r.is_demo,
  };
}

export async function getProfile(userId: string): Promise<Profile | null> {
  const { rows } = await getPool().query(`select ${PROFILE_COLUMNS} from users where id=$1`, [userId]);
  return rows[0] ? rowToProfile(rows[0]) : null;
}

// Shared by signup, profile update and the eval token. One definition of "a valid profile field".
const dietField = z.string().refine((v) => normalizeDiet(v) !== null, "must be one of veg, nonveg, eggetarian, jain").transform((v) => normalizeDiet(v) as Diet);
const allergensField = z.array(z.string().max(40, "each allergen must be 40 characters or fewer")).max(20, "at most 20 allergens").transform((a) => canonicalAllergens(a));
const budgetField = z.number().int("budget must be a whole number").positive("budget must be above 0");

export const profileFields = {
  name: z.string().trim().max(80),
  diet: dietField,
  allergens: allergensField,
  city: z.string().trim().max(60),
  budget: budgetField,
  address: z.object({ line: z.string().trim().max(200).optional(), lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }),
};

/** First problem in a readable sentence, or null if the schema passed. */
export function firstIssue(err: z.ZodError): string {
  const i = err.issues[0];
  const where = i.path.length > 0 ? `${i.path.join(".")}: ` : "";
  return `${where}${i.message}`;
}

const updateSchema = z
  .object({
    name: profileFields.name.optional(),
    diet: profileFields.diet.optional(),
    allergens: profileFields.allergens.optional(),
    city: profileFields.city.nullable().optional(),
    budget: profileFields.budget.nullable().optional(),
    address: profileFields.address.nullable().optional(),
  })
  .strict();

/** Partial update. Only the fields that are present change. */
export async function updateProfile(userId: string, patch: unknown): Promise<Result<{ profile: Profile }>> {
  const parsed = updateSchema.safeParse(patch);
  if (!parsed.success) return fail("INVALID_INPUT", `Profile not updated. ${firstIssue(parsed.error)}`);
  const sets: string[] = [];
  const values: unknown[] = [];
  for (const [key, value] of Object.entries(parsed.data)) {
    if (value === undefined) continue;
    values.push(key === "address" && value !== null ? JSON.stringify(value) : value);
    sets.push(`${key}=$${values.length}${key === "address" ? "::jsonb" : ""}`);
  }
  if (sets.length > 0) {
    values.push(userId);
    await getPool().query(`update users set ${sets.join(", ")} where id=$${values.length}`, values);
    // A profile change makes every open preview stale: the next place_order must start from a new preview.
    await getPool().query("update confirmations set status='SUPERSEDED' where user_id=$1 and status='ISSUED'", [userId]);
  }
  const profile = await getProfile(userId);
  return profile ? { ok: true, profile } : fail("UNAUTHORIZED", "This account no longer exists.");
}
