"use client";

import { useState, type FormEvent } from "react";
import type { Profile } from "../../services/profile";
import { api, splitList } from "./api";

export function ProfileForm({ profile, onSaved }: { profile: Profile; onSaved: (p: Profile) => void }) {
  const [note, setNote] = useState<{ error: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    const hasLat = f.lat.trim() !== "";
    const hasLng = f.lng.trim() !== "";
    // The API needs both coordinates for an address. Without them the city centre is used.
    if (hasLat !== hasLng || (f.line.trim() && !hasLat)) {
      return setNote({ error: true, text: "An address needs both latitude and longitude." });
    }
    const line = f.line.trim();
    setBusy(true);
    const res = await api("/api/me", "PATCH", {
      name: f.name,
      diet: f.diet,
      allergens: splitList(f.allergens),
      city: f.city.trim() || null,
      budget: f.budget ? Number(f.budget) : null,
      address: hasLat ? { ...(line ? { line } : {}), lat: Number(f.lat), lng: Number(f.lng) } : null,
    });
    setBusy(false);
    if (!res.ok) return setNote({ error: true, text: res.error.message });
    setNote({ error: false, text: "Saved." });
    onSaved(res.data.profile);
  }

  return (
    <form className="card profile" onSubmit={save} onChange={() => setNote(null)}>
      <h2>Profile</h2>
      <p className="muted small">{profile.email}</p>
      <label>Name<input name="name" maxLength={80} defaultValue={profile.name} /></label>
      <label>
        Diet
        <select name="diet" defaultValue={profile.diet}>
          <option value="nonveg">Non-veg</option>
          <option value="eggetarian">Eggetarian</option>
          <option value="veg">Veg</option>
          <option value="jain">Jain</option>
        </select>
      </label>
      <label>Allergens (comma separated)<input name="allergens" defaultValue={profile.allergens.join(", ")} /></label>
      <label>City<input name="city" maxLength={60} defaultValue={profile.city ?? ""} /></label>
      <label>Default budget (₹)<input name="budget" type="number" min={1} step={1} defaultValue={profile.budget ?? ""} /></label>
      <fieldset>
        <legend>Delivery address (optional, else the city centre)</legend>
        <label>Address<input name="line" maxLength={200} defaultValue={profile.address?.line ?? ""} /></label>
        <label>Latitude<input name="lat" type="number" step="any" min={-90} max={90} defaultValue={profile.address?.lat ?? ""} /></label>
        <label>Longitude<input name="lng" type="number" step="any" min={-180} max={180} defaultValue={profile.address?.lng ?? ""} /></label>
      </fieldset>
      {note && <p className={note.error ? "error" : "good"} role="status">{note.text}</p>}
      <button className="primary" disabled={busy}>Save profile</button>
    </form>
  );
}
