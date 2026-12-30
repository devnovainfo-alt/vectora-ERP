import React from "react";
import { getCurrentUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { Sidebar } from "./Sidebar";
import { Header } from "./Header";
import { MobileAgendaSession } from "@/components/mobile/MobileAgendaHost";
import { ROLES } from "@/lib/constants";
import { cookies } from "next/headers";
import { SidebarProvider } from "./SidebarContext";
import { BreadcrumbLabelProvider } from "./BreadcrumbLabel";
import { getAllowedDirectionHrefs, getAllowedQuickActionKeys } from "@/lib/directionAccess";
import { loadOutreachTemplates } from "@/lib/agency-outreach";
import { OutreachTemplatesProvider } from "@/components/common/OutreachTemplatesProvider";
import { PacksProvider } from "@/components/common/PacksProvider";
import { loadPackCatalog } from "@/lib/packs-server";

interface AppShellProps {
  children: React.ReactNode;
}

export async function AppShell({ children }: AppShellProps) {
  const user = await getCurrentUser();

  if (!user) {
    redirect("/login");
  }

  const cookieStore = await cookies();
  const initialCollapsed = cookieStore.get("sidebar_collapsed")?.value === "true";
  const roleLabel = ROLES[user.role as keyof typeof ROLES] || user.role;
  const allowedHrefs = await getAllowedDirectionHrefs(user);
  const allowedQuickActionKeys = await getAllowedQuickActionKeys(user);
  const [outreachTemplates, packCatalog] = await Promise.all([
    loadOutreachTemplates(),
    loadPackCatalog(),
  ]);

  return (
    <PacksProvider initialCatalog={packCatalog}>
    <SidebarProvider>
      <BreadcrumbLabelProvider>
      <OutreachTemplatesProvider templates={outreachTemplates}>
      <div className="app-root-canvas h-screen text-neutral-100 flex overflow-hidden w-full max-w-[100vw]">
        {/* Fixed Sidebar */}
        <Sidebar
          userRole={roleLabel}
          rawRole={user.role}
          userName={user.name}
          initialCollapsed={initialCollapsed}
          allowedHrefs={allowedHrefs}
        />

        {/* Main Content Viewport */}
        <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden w-full">
          <MobileAgendaSession userId={user.id} />
          <Header userName={user.name} userRole={roleLabel} allowedHrefs={allowedHrefs} allowedQuickActionKeys={allowedQuickActionKeys} />
          <main className="app-main flex-1 overflow-y-auto min-w-0 w-full custom-scrollbar" style={{ scrollPaddingTop: '1rem' }}>
            <div className="app-main-content w-full max-w-none mx-auto p-3 pb-24 sm:p-6 sm:pb-24 md:p-8 md:pb-28 space-y-4 sm:space-y-6 min-w-0">{children}</div>
          </main>
        </div>
      </div>
      </OutreachTemplatesProvider>
      </BreadcrumbLabelProvider>
    </SidebarProvider>
    </PacksProvider>
  );
}

