"use client";

import { useEffect, useState } from "react";
import { AddControl } from "./AddControl";
import { api } from "./api";
import type { Shop } from "./shop";

interface MenuDish {
  id: string;
  name: string;
  price: number;
  eta_minutes: number | null;
}

/** The safe dishes of one restaurant, from the menu route. No model is involved. */
export function MenuPanel({ restaurantId, shop, onClose }: { restaurantId: string; shop: Shop; onClose: () => void }) {
  const [dishes, setDishes] = useState<MenuDish[] | null>(null);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  // Limits stated in chat are saved on the cart, so the menu hides dishes that break them too.
  const avoid = shop.cart?.constraints.allergens.join(",") ?? "";
  const diet = shop.cart?.constraints.diet ?? "";

  useEffect(() => {
    api(`/api/restaurants/${restaurantId}/menu?${new URLSearchParams({ avoid_allergens: avoid, diet })}`).then((res) => {
      if (res.ok) setDishes(res.data.dishes);
      else setError(res.error.message);
    });
  }, [restaurantId, avoid, diet]);

  const shown = dishes?.filter((d) => d.name.toLowerCase().includes(search.trim().toLowerCase()));

  return (
    <div className="menu">
      <div className="row">
        <input type="search" aria-label="Search the menu" placeholder="Search the menu" value={search} onChange={(e) => setSearch(e.target.value)} />
        <button type="button" onClick={onClose}>Close</button>
      </div>
      {error && <p className="alert" role="alert">{error}</p>}
      {!shown && !error && <p className="meta">Loading…</p>}
      {shown?.length === 0 && <p className="meta">No dish matches.</p>}
      <ul className="lines">
        {shown?.map((d) => (
          <li key={d.id}>
            <span>{d.name}<br /><span className="muted small">₹{d.price}{d.eta_minutes !== null && ` · ${d.eta_minutes} min`}</span></span>
            <AddControl shop={shop} dish={{ dish_id: d.id, name: d.name }} />
          </li>
        ))}
      </ul>
    </div>
  );
}
