import { getDirectionAccess, userCanOpenDirectionPage } from "@/lib/directionAccess";
import { directionPageAllowed } from "@/lib/directionAccessShared";

export async function getUnifiedCalendarAccess(user: { id: string; role: string }) {
  if (user.role === "ADMIN") {
    return { appointments: true, technical: true, commercial: true, any: true };
  }

  const [appointments, technical, commercialPage] = await Promise.all([
    userCanOpenDirectionPage(user, "RENDEZ_VOUS"),
    userCanOpenDirectionPage(user, "CALENDRIER_TACHES"),
    userCanOpenDirectionPage(user, "CALENDRIER_COMMERCIAL"),
  ]);

  let commercial = commercialPage;
  if (user.role === "SALES_REP") {
    const access = await getDirectionAccess(user.id);
    commercial =
      !access.configured ||
      directionPageAllowed("CALENDRIER_COMMERCIAL", access.pageKeys) ||
      directionPageAllowed("RENDEZ_VOUS", access.pageKeys);
  }

  return {
    appointments,
    technical,
    commercial,
    any: appointments || technical || commercial,
  };
}

export async function canManageUnifiedCalendarTask(
  user: { id: string; role: string },
  domain: string | null | undefined
) {
  const access = await getUnifiedCalendarAccess(user);
  return domain === "COMMERCIAL" ? access.commercial : access.technical;
}
