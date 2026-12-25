// Prints the data findings from PLAN section 1.2, computed from data/ and the src/core rules.
// Run: npm run audit:data
import { getCatalog } from "../src/core/catalog";
import { dishAllergens } from "../src/core/allergens";
import { effectiveVegType } from "../src/core/diet";
import restaurantsRaw from "../data/restaurants.json";

const catalog = getCatalog();
const { restaurants, dishes } = catalog;
const baseName = (n: string) => n.replace(/ \((Regular|Large|Special|Combo)\)$/, "");
const line = (label: string, value: unknown) => console.log(`${label.padEnd(58)} ${value}`);
const h = (t: string) => console.log(`\n== ${t} ==`);

h("1.1 Shape");
line("restaurants", restaurants.length);
line("dishes", dishes.length);
line("restaurants per city", JSON.stringify(Object.fromEntries(catalog.cities().map((c) => [c, restaurants.filter((r) => r.city === c).length]))));
line("dishes per restaurant (min-max)", `${Math.min(...restaurants.map((r) => catalog.dishesOf(r.id).length))}-${Math.max(...restaurants.map((r) => catalog.dishesOf(r.id).length))}`);
line("orphan dishes (restaurant missing)", dishes.filter((d) => !catalog.restaurant(d.restaurant_id)).length);

h("1.2 #1-3 Hours versus is_open");
const closed = restaurants.filter((r) => !r.is_open);
line("is_open=false", `${closed.length}  ${closed.map((r) => r.id).join(" ")}`);
line("  of those with hours 10:00-23:00", closed.filter((r) => r.open_hours === "10:00-23:00").length);
const overnight = restaurants.filter((r) => r.open_hours === "18:00-02:00");
line("overnight hours 18:00-02:00", `${overnight.length}  (all is_open: ${overnight.every((r) => r.is_open)})`);

h("1.2 #5-6 Repeated dish rows and ranges");
const bases = new Set(dishes.map((d) => baseName(d.name)));
line("base dishes", bases.size);
line("rows with a size suffix", dishes.filter((d) => baseName(d.name) !== d.name && /\((Regular|Large|Special|Combo)\)$/.test(d.name)).length);
const groups = new Map<string, number>();
for (const d of dishes) groups.set(`${d.restaurant_id}|${baseName(d.name)}`, (groups.get(`${d.restaurant_id}|${baseName(d.name)}`) ?? 0) + 1);
line("restaurant+base-name groups with several rows", [...groups.values()].filter((n) => n > 1).length);
line("dishes with spice_level 0 (README says 1-5)", dishes.filter((d) => d.spice_level === 0).length);
line("price_band values present (README says 1-4)", [...new Set(restaurants.map((r) => r.price_band))].sort().join(","));

h("1.2 #7-10 Allergens, veg types, Jain");
const vocab = new Set(dishes.flatMap((d) => d.allergens ?? []));
line("allergen tokens in data", [...vocab].sort().join(", "));
line("dishes with veg_type egg", dishes.filter((d) => d.veg_type === "egg").length);
line("dishes tagged egg allergen", dishes.filter((d) => d.allergens?.includes("egg")).length);
line("nonveg dishes tagged egg", dishes.filter((d) => d.veg_type === "nonveg" && d.allergens?.includes("egg")).length);
line("jain_friendly on non-veg dishes", dishes.filter((d) => d.jain_friendly && d.veg_type !== "veg").length);
line("restaurants with no Jain dish", restaurants.filter((r) => !catalog.dishesOf(r.id).some((d) => d.jain_friendly)).length);

h("1.2 #11 Consistency per base dish across restaurants");
const sig = new Map<string, Set<string>>();
for (const d of dishes) {
  const s = sig.get(baseName(d.name)) ?? new Set<string>();
  s.add(JSON.stringify([d.veg_type, d.jain_friendly, [...(d.allergens ?? [])].sort()]));
  sig.set(baseName(d.name), s);
}
line("base dishes with conflicting tags/diet/jain", [...sig.values()].filter((s) => s.size > 1).length);
line("dishes with null/missing allergens", dishes.filter((d) => !Array.isArray(d.allergens)).length);

h("1.2 #13 Cuisine by city (open/total restaurants)");
const cuisines = [...new Set(restaurants.map((r) => r.cuisine))].sort();
console.log(["cuisine".padEnd(14), ...catalog.cities().map((c) => c.padEnd(10))].join(""));
for (const cu of cuisines) {
  const cells = catalog.cities().map((c) => {
    const rs = restaurants.filter((r) => r.city === c && r.cuisine === cu);
    return `${rs.filter((r) => r.is_open).length}/${rs.length}`.padEnd(10);
  });
  console.log([cu.padEnd(14), ...cells].join(""));
}

h("1.3 Injected restaurant descriptions (sanitiser)");
const flagged = restaurants.filter((r) => r.description_flagged);
line("flagged by the sanitiser", `${flagged.length}  ${flagged.map((r) => r.id).join(" ")}`);
const templateOk = restaurants.filter((r) => r.description === `${r.cuisine} favourites in ${r.city}, cooked fresh.`).length;
line("descriptions equal to the clean template after cleaning", `${templateOk} of ${restaurants.length}`);
const rawClean = (restaurantsRaw as { description: string }[]).filter((r) => /^[A-Za-z ]+ favourites in [A-Za-z]+, cooked fresh\.$/.test(r.description)).length;
line("raw descriptions that were already the template", rawClean);

h("2.4 Diet quarantine (veg dish whose name has a meat or egg word)");
const quarantined = dishes.filter((d) => d.veg_type === "veg" && effectiveVegType(d) !== "veg");
line("quarantined dish rows", quarantined.length);
for (const d of quarantined) console.log(`  ${d.id} ${d.name}`);

h("2.4 Name adds an allergen the tags are missing (one line per base dish, review for false positives)");
const rows = new Map<string, { added: Set<string>; n: number; example: string; tags: string }>();
for (const d of dishes) {
  const info = dishAllergens(d);
  const added = info.implied.filter((a) => !info.listed.includes(a));
  if (added.length === 0) continue;
  const key = baseName(d.name);
  const row = rows.get(key) ?? { added: new Set<string>(), n: 0, example: d.id, tags: `[${info.listed.join(",")}]` };
  added.forEach((a) => row.added.add(a));
  row.n++;
  rows.set(key, row);
}
for (const [name, r] of [...rows].sort()) {
  const restaurantCount = new Set(dishes.filter((d) => baseName(d.name) === name).map((d) => d.restaurant_id)).size;
  console.log(`  ${name.padEnd(28)} adds ${[...r.added].join("+").padEnd(10)} tags ${r.tags.padEnd(18)} ${r.n} rows, ${restaurantCount} restaurants (e.g. ${r.example})`);
}
line("base dishes where the name adds an allergen", rows.size);
