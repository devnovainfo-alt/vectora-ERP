import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { getSettingsHrefByTab } from "@/lib/settings-routes";

export default async function ParametresPage({
  searchParams,
}: {
  searchParams?: Promise<{ tab?: string; subtab?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  if (user.role !== "ADMIN" && user.role !== "SALES_DIRECTOR") {
    redirect("/dashboard");
  }

  const resolvedSearchParams = searchParams ? await searchParams : {};
  const target = getSettingsHrefByTab(resolvedSearchParams?.tab);
  const sub = resolvedSearchParams?.subtab;
  redirect(sub ? `${target}?subtab=${encodeURIComponent(sub)}` : target);
}
