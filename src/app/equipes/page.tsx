import { redirect } from "next/navigation";

export default async function EquipesPage({
  searchParams,
}: {
  searchParams?: Promise<{ tab?: string; month?: string; year?: string }>;
}) {
  const resolvedSearchParams = searchParams ? await searchParams : {};
  const params = new URLSearchParams();
  params.set("tab", resolvedSearchParams.tab || "DEPARTMENTS");
  if (resolvedSearchParams.month) params.set("month", resolvedSearchParams.month);
  if (resolvedSearchParams.year) params.set("year", resolvedSearchParams.year);
  redirect(`/rh?${params.toString()}`);
}
