"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import type { MenuStartingPrice } from "@/lib/menu/startingPrice";
import type { Item } from "@/lib/types/types";
import { formatPrice, promotionPrice } from "@/lib/utils/formatPrice";

const StartingPriceContext = createContext<ReadonlyMap<string, MenuStartingPrice>>(new Map());

export default function StartingPriceLabels({
  items,
  children,
}: {
  items: MenuStartingPrice[];
  children: ReactNode;
}) {
  const prices = useMemo(() => new Map(items.map(item => [item.id, item])), [items]);
  return <StartingPriceContext.Provider value={prices}>{children}</StartingPriceContext.Provider>;
}

export function MenuDisplayPrice({ item, original = false, quotePrice, search = false, undiscounted = false }: {
  item: Item;
  original?: boolean;
  quotePrice?: number;
  search?: boolean;
  undiscounted?: boolean;
}) {
  const starting = useContext(StartingPriceContext).get(item.id);
  const calculated = starting?.minimumCents !== undefined;
  const base = starting?.minimumCents ?? item.price_cents;
  const discount = calculated
    ? promotionPrice({ ...item, unit_price_cents: base })
    : promotionPrice(item);
  const discounted = calculated || search ? discount ?? base : discount || base;
  const price = quotePrice ?? (original || undiscounted ? base : discounted);
  const label = !original && starting?.variable && (!calculated || quotePrice === undefined);
  return <>{label ? "A partir de " : null}{formatPrice(price)}</>;
}
