import { redirect } from "next/navigation";
import { getDesktopUser } from "@/lib/desktopCalendar";
import { MobileAgendaPage } from "@/components/mobile/MobileAgendaHost";

export const dynamic = "force-dynamic";

export default async function MobileWidgetPage({
  searchParams,
}: {
  searchParams: Promise<{ vue?: string | string[] }>;
}) {
  const user = await getDesktopUser();
  if (!user) redirect("/login");
  const { vue } = await searchParams;
  const tab = vue === "taches" ? "tasks" : vue === "calendrier" ? "calendar" : undefined;
  return <MobileAgendaPage userId={user.id} tab={tab} />;
}
