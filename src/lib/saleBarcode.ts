import type { SaleLine } from "@/lib/types";

type Product = {
  id: string;
  sku: string;
  name: string;
  price: number;
  quantity: number;
  tax_classification?: SaleLine["taxClassification"] | null;
};

export function findScannedProduct<T extends { sku: string }>(
  inventory: readonly T[],
  sku: string,
) {
  const matches = inventory.filter((item) => item.sku === sku);
  return { item: matches.length === 1 ? matches[0] : undefined, ambiguous: matches.length > 1 };
}

export function addSaleUnit(lines: SaleLine[], item: Product) {
  const existing = lines.find((line) => line.itemId === item.id);
  if (!(item.quantity >= 1))
    return { error: "Este artículo activo no tiene existencia disponible." };
  if (existing && existing.quantity + 1 > item.quantity) {
    return { error: "La cantidad supera la existencia disponible" };
  }
  return {
    lines: existing
      ? lines.map((line) =>
          line.itemId === item.id ? { ...line, quantity: line.quantity + 1 } : line,
        )
      : [
          ...lines,
          {
            itemId: item.id,
            sku: item.sku,
            name: item.name,
            unitPrice: item.price,
            quantity: 1,
            taxClassification: item.tax_classification ?? "pendiente",
          },
        ],
  };
}
