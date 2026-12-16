import type { Product } from "../../src/catalog/index.ts";

/** A search-friendly view of a product, with German and English text. */
export interface Listing {
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly tags: readonly string[];
  readonly price: number;
  readonly category: string;
  readonly stockLevel: number;
}

const rows: readonly (readonly [string, string, string, readonly string[], number, string, number])[] = [
  ["leinenhemd", "Leinenhemd Müller", "Luftiges Hemd aus Leinen für den Sommer", ["hemd", "sommer"], 5990, "kleidung", 12],
  ["linen-shirt", "Linen Shirt", "Airy summer shirt made of linen", ["shirt", "summer"], 5990, "clothing", 8],
  ["wollsocken", "Wollsocken Grün", "Warme Socken aus Schafwolle", ["socken", "winter"], 1290, "kleidung", 40],
  ["wool-socks", "Wool Socks", "Warm socks from sheep wool", ["socks", "winter"], 1290, "clothing", 35],
  ["bergschuh", "Bergschuh Alpin", "Robuster Wanderschuh für steile Wege", ["schuh", "wandern"], 12900, "schuhe", 5],
  ["trail-shoe", "Trail Shoe", "Light running shoe for rough ground", ["shoe", "running"], 9900, "shoes", 0],
  ["kaffeekanne", "Kaffeekanne Emaille", "Klassische Kanne aus Emaille, 1 Liter", ["kanne", "kaffee"], 3490, "kueche", 20],
  ["coffee-pot", "Coffee Pot", "Classic enamel pot, one litre", ["pot", "coffee"], 3490, "kitchen", 14],
  ["bratpfanne", "Bratpfanne Gusseisen", "Schwere Pfanne mit Naturpatina", ["pfanne", "kochen"], 4590, "kueche", 9],
  ["cast-pan", "Cast Iron Pan", "Heavy pan with natural seasoning", ["pan", "cooking"], 4590, "kitchen", 11],
  ["schneidebrett", "Schneidebrett Buche", "Brett aus massiver Buche mit Saftrille", ["brett", "holz"], 2290, "kueche", 30],
  ["cutting-board", "Cutting Board", "Solid beech board with juice groove", ["board", "wood"], 2290, "kitchen", 25],
  ["strassenkarte", "Straßenkarte Alpen", "Faltkarte der Alpenstraßen, wetterfest", ["karte", "alpen"], 1190, "buecher", 60],
  ["road-atlas", "Road Atlas", "Spiral-bound atlas of mountain roads", ["atlas", "roads"], 1890, "books", 18],
  ["kerze", "Bienenwachskerze", "Handgezogene Kerze aus Bienenwachs", ["kerze", "wachs"], 790, "wohnen", 100],
  ["candle", "Beeswax Candle", "Hand-dipped candle from beeswax", ["candle", "wax"], 790, "home", 90],
  ["decke", "Wolldecke Karo", "Große Decke, kariert, aus Wolle", ["decke", "wolle"], 7990, "wohnen", 7],
  ["blanket", "Checked Blanket", "Large checked blanket in wool", ["blanket", "wool"], 7990, "home", 6],
  ["cafe-tasse", "Café Tasse Porzellan", "Dünnwandige Tasse für Espresso", ["tasse", "cafe"], 1490, "kueche", 50],
  ["rucksack", "Rucksack Tagestour", "Rucksack mit 25 Litern und Regenhülle", ["rucksack", "wandern"], 8490, "taschen", 15],
];

export const listings: readonly Listing[] = rows.map(([slug, name, description, tags, price, category, stockLevel]) => ({
  slug, name, description, tags, price, category, stockLevel,
}));

const DAY = 86_400_000;
export const T0 = Date.UTC(2026, 11, 1);

/** A shirt with 3 sizes x 2 colours, a sale, a trade list and one variant of its own price. */
export const shirt: Product = {
  slug: "linen-shirt", name: "Linen Shirt", price: 5990, rateBp: 2000, active: true,
  options: [{ name: "size", values: ["S", "M", "L"] }, { name: "colour", values: ["Sand", "Blue"] }],
  variantOverrides: { "LINEN-SHIRT-L-BLUE": { price: 6490 }, "LINEN-SHIRT-S-SAND": { active: false } },
  prices: [
    { list: "sale", price: 4990, from: T0 + 2 * DAY, until: T0 + 5 * DAY },
    { list: "trade", price: 3990 },
    { list: "trade", price: 4290, sku: "LINEN-SHIRT-L-BLUE" },
  ],
  availability: { from: T0, until: T0 + 30 * DAY },
};

export const DAY_MS = DAY;
