import { Bike, Box, Dumbbell, Laptop, Sofa, Wrench } from "lucide-react";
export const icons = {
  Electronics: Laptop,
  "Home & living": Sofa,
  Vehicles: Bike,
  Services: Wrench,
  Sports: Dumbbell,
  Other: Box,
};
export type User = { id: number; name: string };
export type RequestItem = {
  id: number;
  title: string;
  description: string;
  location: string;
  category: keyof typeof icons;
  budget: number;
  mode: "strict" | "hidden" | "flexible";
  buyer: string;
  photoCount: number;
  condition: string;
  state: "open" | "cancelled" | "accepted";
  count: number;
  mine: boolean;
  offered: boolean;
  won: boolean;
};
export type List = { items: RequestItem[]; more: boolean };
export type Offer = {
  id: number;
  seller: string;
  photoCount: number;
  revision: number;
  price: number;
  terms: string;
  accepted: boolean;
};
export type Details = {
  request: RequestItem;
  offers: Offer[];
  orderId: number;
  messages: {
    id: number;
    name: string;
    body: string;
    mine: boolean;
    created: string;
  }[];
};
export const money = (n: number) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: n % 100 ? 2 : 0,
  }).format(n / 100);
export function cents(value: FormDataEntryValue | null) {
  const input = String(value).trim();
  if (!/^\d+(\.\d{1,2})?$/.test(input))
    throw new Error("Enter a valid USD amount with up to two decimals.");
  const [whole, part = ""] = input.split(".");
  return Number(whole) * 100 + Number(part.padEnd(2, "0"));
}
export async function api<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch("/api/" + path, {
    cache: "no-store",
    method: body ? "POST" : "GET",
    headers: body
      ? { "Content-Type": "application/json", "X-Tandi": "1" }
      : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => {
    throw new Error("Tandi is unavailable. Please try again.");
  });
  if (!res.ok) throw new Error(data?.error || "Please try again.");
  return data;
}
export const errorText = (e: unknown) =>
  e instanceof Error ? e.message : "Please try again.";
