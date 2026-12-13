import type { Album } from "@/lib/family";

export function homeData(items: Album[]) {
  const hero = items.find((a) => a.cover_id);
  return { hero, others: items.filter((a) => a !== hero).slice(0, 4) };
}
export function searchKey(text: string) {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replaceAll("đ", "d")
    .trim()
    .replace(/\s+/g, " ");
}
export function longDate(date: string) {
  const [year, month, day] = date.split("-");
  return `${Number(day)} tháng ${Number(month)} năm ${year}`;
}
