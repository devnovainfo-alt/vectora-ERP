import { getCurrentUser } from "@/lib/auth";
import { getDirectionAccess, userCanOpenDirectionPage } from "@/lib/directionAccess";
import { directionPageAllowed } from "@/lib/directionAccessShared";
import { CRM_PAGE_OPTIONS } from "@/lib/constants";
import { redirect } from "next/navigation";

export async function getSubscriptionsRedirect() {
  const user = await getCurrentUser();
  if (!user) return redirect("/login");

  const access = await getDirectionAccess(user.id);
  const clientsAvailable = access.configured || user.role === "ADMIN" || user.role === "SALES_DIRECTOR";
  if (clientsAvailable && (await userCanOpenDirectionPage(user, "CLIENTS"))) return "/clients";
  if (
    (user.role === "SALES_REP" || user.role === "SALES_DIRECTOR") &&
    (await userCanOpenDirectionPage(user, "PRODUCTION_COMMERCIALE"))
  ) return "/production-commerciale";
  if (await userCanOpenDirectionPage(user, "PRODUCTION")) return "/production";
  if (await userCanOpenDirectionPage(user, "PRODUCTION_COMMERCIALE")) return "/production-commerciale";
  if (await userCanOpenDirectionPage(user, "DASHBOARD")) return "/dashboard";
  const fallback = CRM_PAGE_OPTIONS.find(
    (page) =>
      page.key !== "ABONNEMENTS" &&
      page.group !== "Pages retirées" &&
      directionPageAllowed(page.key, access.pageKeys)
  );
  return fallback?.href || "/dashboard";
}
