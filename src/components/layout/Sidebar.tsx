"use client";

import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import {
  LayoutDashboard,
  Users,
  Target,
  PhoneCall,
  Calendar,
  Clock,
  Briefcase,
  Kanban,
  CreditCard,
  Receipt,
  UserCheck,
  Truck,
  ShoppingCart,
  TrendingUp,
  FileText,
  BarChart3,
  Settings,
  ChevronLeft,
  ChevronRight,
  Database,
  Activity,  ChevronDown,
  X,
  MapPin,
  ShieldCheck,
  PanelLeftOpen,
  Sparkles,
  Percent,
  History,
  RefreshCw,
  Building2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { hrefAllowedByDirection } from "@/lib/directionAccessShared";
import { useSidebar } from "./SidebarContext";

let globalSidebarScrollTop = 0;

interface SidebarProps {
  userRole?: string;
  rawRole?: string;
  userName?: string;
  initialCollapsed?: boolean;
  allowedHrefs?: string[] | null;
}

interface NavItem {
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: string;
  accentColor?: string;
}

interface NavGroup {
  groupTitle: string;
  items: NavItem[];
  gradient?: string;
}

const ADMIN_NAV_GROUPS: NavGroup[] = [
  {
    groupTitle: "PRINCIPAL",
    gradient: "from-cyan-500/20 to-blue-500/20",
    items: [
      { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
    ],
  },
  {
    groupTitle: "OPÉRATIONS",
    gradient: "from-sky-500/20 to-blue-500/20",
    items: [
      { label: "Base Prospects", href: "/base-prospects", icon: Database, accentColor: "text-cyan-400" },
      { label: "Prospection", href: "/prospection", icon: Target, badge: "Vierges", accentColor: "text-blue-400" },
      { label: "Appels", href: "/appels", icon: PhoneCall, accentColor: "text-indigo-400" },
      { label: "Rendez-vous", href: "/rendez-vous", icon: Calendar, accentColor: "text-violet-400" },
      { label: "Relances", href: "/relances", icon: Clock, accentColor: "text-amber-400" },
      { label: "Import Google Maps", href: "/direction/google-maps", icon: MapPin, badge: "DZ", accentColor: "text-emerald-400" },
    ],
  },
  {
    groupTitle: "PRODUCTION & CLIENTS",
    gradient: "from-emerald-500/20 to-cyan-500/20",
    items: [
      { label: "Production", href: "/production", icon: Kanban, accentColor: "text-emerald-400" },
      { label: "Production Commerciale", href: "/production-commerciale", icon: Kanban, accentColor: "text-emerald-400" },
      { label: "Clients", href: "/clients", icon: Users, accentColor: "text-cyan-400" },
      { label: "Documents", href: "/documents", icon: FileText, accentColor: "text-neutral-400" },
    ],
  },
  {
    groupTitle: "PROJETS WEB & MOBILE",
    gradient: "from-violet-500/20 to-purple-500/20",
    items: [
      { label: "Projets Web & Mobile", href: "/projets", icon: Briefcase, badge: "Tech", accentColor: "text-violet-400" },
    ],
  },
  {
    groupTitle: "GESTION",
    gradient: "from-indigo-500/20 to-violet-500/20",
    items: [
      { label: "Collaborateurs & rôles", href: "/collaborateurs", icon: UserCheck, accentColor: "text-indigo-400" },
      { label: "RH & Équipes", href: "/rh", icon: Briefcase, accentColor: "text-purple-400" },
    ],
  },
  {
    groupTitle: "FINANCE & ACHATS",
    gradient: "from-emerald-500/20 to-teal-500/20",
    items: [
      { label: "Finance & Trésorerie", href: "/finance", icon: CreditCard, accentColor: "text-emerald-400" },
      { label: "Facturation", href: "/facturation", icon: Receipt, accentColor: "text-amber-400" },
      { label: "Rentabilité", href: "/rentabilite", icon: TrendingUp, accentColor: "text-emerald-400" },
      { label: "Fournisseurs", href: "/fournisseurs", icon: Truck, accentColor: "text-orange-400" },
      { label: "Achats & Commandes", href: "/achats", icon: ShoppingCart, accentColor: "text-amber-400" },
    ],
  },
  {
    groupTitle: "ANALYTIQUE",
    gradient: "from-blue-500/20 to-cyan-500/20",
    items: [
      { label: "Reporting & KPIs", href: "/reporting", icon: BarChart3, accentColor: "text-blue-400" },
      { label: "Activités Collaborateurs", href: "/activites", icon: Activity, accentColor: "text-cyan-400" },
    ],
  },
  {
    groupTitle: "PARAMÈTRES",
    gradient: "from-neutral-500/10 to-neutral-600/10",
    items: [
      { label: "Pointages & Émargement", href: "/parametres/pointages", icon: Clock, accentColor: "text-emerald-400" },
      { label: "Direction principale", href: "/parametres/direction", icon: ShieldCheck, accentColor: "text-amber-400" },
      { label: "Barèmes Commissions", href: "/parametres/commissions", icon: Percent, accentColor: "text-purple-400" },
      { label: "Configuration Agence", href: "/parametres/agence", icon: Building2, accentColor: "text-indigo-400" },
      { label: "Affichage", href: "/parametres/affichage", icon: Settings, accentColor: "text-indigo-400" },
      { label: "Journal d'Audit", href: "/parametres/audit", icon: History, accentColor: "text-neutral-400" },
      { label: "Sauvegardes DB", href: "/parametres/sauvegardes", icon: Database, accentColor: "text-emerald-400" },
      { label: "Mises à jour", href: "/parametres/mises-a-jour", icon: RefreshCw, badge: "Deploy", accentColor: "text-cyan-400" },
    ],
  },
];

const COMMERCIAL_NAV_GROUPS: NavGroup[] = [
  {
    groupTitle: "PRINCIPAL",
    gradient: "from-cyan-500/20 to-blue-500/20",
    items: [
      { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
    ],
  },
  {
    groupTitle: "COMMERCIAL & CRM",
    gradient: "from-sky-500/20 to-blue-500/20",
    items: [
      { label: "Base Prospects", href: "/base-prospects", icon: Database, accentColor: "text-cyan-400" },
      { label: "Prospection", href: "/prospection", icon: Target, badge: "Vierges", accentColor: "text-blue-400" },
      { label: "Appels", href: "/appels", icon: PhoneCall, accentColor: "text-indigo-400" },
      { label: "Calendrier", href: "/rendez-vous", icon: Calendar, accentColor: "text-violet-400" },
      { label: "Relances", href: "/relances", icon: Clock, accentColor: "text-amber-400" },
      { label: "Import Google Maps", href: "/direction/google-maps", icon: MapPin, badge: "DZ", accentColor: "text-emerald-400" },
    ],
  },
  {
    groupTitle: "PRODUCTION COMMERCIALE",
    gradient: "from-emerald-500/20 to-blue-500/20",
    items: [
      { label: "Production Commerciale", href: "/production-commerciale", icon: Kanban, accentColor: "text-emerald-400" },
    ],
  },
  {
    groupTitle: "PROJETS WEB & MOBILE",
    gradient: "from-violet-500/20 to-purple-500/20",
    items: [
      { label: "Projets Web & Mobile", href: "/projets", icon: Briefcase, accentColor: "text-violet-400" },
    ],
  },
];

const TECHNICIAN_NAV_GROUPS: NavGroup[] = [
  {
    groupTitle: "PRINCIPAL",
    gradient: "from-cyan-500/20 to-blue-500/20",
    items: [
      { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
    ],
  },
  {
    groupTitle: "PRODUCTION",
    gradient: "from-emerald-500/20 to-blue-500/20",
    items: [
      { label: "Production", href: "/production", icon: Kanban, accentColor: "text-emerald-400" },
      { label: "Rendez-vous", href: "/rendez-vous", icon: Calendar, accentColor: "text-violet-400" },
      { label: "Documents", href: "/documents", icon: FileText, accentColor: "text-neutral-400" },
      { label: "Import Google Maps", href: "/direction/google-maps", icon: MapPin, badge: "DZ", accentColor: "text-emerald-400" },
    ],
  },
  {
    groupTitle: "PROJETS WEB & MOBILE",
    gradient: "from-violet-500/20 to-purple-500/20",
    items: [
      { label: "Projets Web & Mobile", href: "/projets", icon: Briefcase, badge: "Tech", accentColor: "text-violet-400" },
    ],
  },
];

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;

export function Sidebar({
  userRole,
  rawRole,
  userName,
  initialCollapsed = false,
  allowedHrefs = null,
}: SidebarProps) {
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const { mobileOpen, setMobileOpen } = useSidebar();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const navRef = useRef<HTMLDivElement>(null);
  const mobileNavRef = useRef<HTMLDivElement>(null);
  const isRestoringRef = useRef(true);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [hoverHidden, setHoverHidden] = useState(false);

  const revealSidebar = () => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    setHoverHidden(false);
  };

  const scheduleSidebarHide = () => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    };
  }, []);

  useEffect(() => {
    try {
      const savedCollapsed = localStorage.getItem("sidebar_collapsed");
      if (savedCollapsed !== null) setCollapsed(savedCollapsed === "true");
      const savedGroups = localStorage.getItem("sidebar_collapsed_groups");
      if (savedGroups) setCollapsedGroups(JSON.parse(savedGroups));
    } catch {}
  }, []);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("sidebar_collapsed", String(next));
        document.cookie = `sidebar_collapsed=${next}; path=/; max-age=31536000; SameSite=Lax`;
      } catch {}
      return next;
    });
  };

  const toggleGroup = (groupTitle: string) => {
    setCollapsedGroups((prev) => {
      const next = { ...prev, [groupTitle]: !prev[groupTitle] };
      try {
        localStorage.setItem("sidebar_collapsed_groups", JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  const isCommercial =
    rawRole === "SALES_REP" ||
    rawRole === "COMMERCIAL" ||
    userRole === "Commercial" ||
    userRole === "Commerciale" ||
    userRole?.trim().toLowerCase() === "commercial" ||
    userRole?.trim().toLowerCase() === "commerciale";

  const isTechnician =
    !isCommercial &&
    (rawRole === "TECH_LEAD" ||
      rawRole === "DEVELOPER" ||
      rawRole === "DESIGNER" ||
      rawRole === "VIDEO_EDITOR" ||
      rawRole === "TECHNICIEN" ||
      rawRole === "TECHNICIAN" ||
      userRole?.toLowerCase().includes("technic") ||
      userRole?.toLowerCase().includes("developpeur") ||
      userRole?.toLowerCase().includes("designer") ||
      userRole?.toLowerCase().includes("monteur"));

  // Pages granted in Direction principale must all appear, even when the role menu omits them.
  let visibleGroups = ADMIN_NAV_GROUPS;
  if (!allowedHrefs) {
    if (isCommercial) {
      visibleGroups = COMMERCIAL_NAV_GROUPS;
    } else if (isTechnician) {
      visibleGroups = TECHNICIAN_NAV_GROUPS;
    }
  }
  visibleGroups = visibleGroups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => {
        if (item.href === "/rendez-vous") {
          return (
            hrefAllowedByDirection("/rendez-vous", allowedHrefs) ||
            hrefAllowedByDirection("/calendrier-technicien", allowedHrefs) ||
            hrefAllowedByDirection("/calendrier-commercial", allowedHrefs)
          );
        }
        return hrefAllowedByDirection(item.href, allowedHrefs);
      }),
    }))
    .filter((group) => group.items.length > 0);

  if (!visibleGroups.some((group) => group.items.some((item) => item.href === "/parametres/affichage"))) {
    const displayItem = {
      label: "Affichage",
      href: "/parametres/affichage",
      icon: Settings,
      accentColor: "text-indigo-400",
    };
    if (visibleGroups.some((group) => group.groupTitle === "PARAMÈTRES")) {
      visibleGroups = visibleGroups.map((group) =>
        group.groupTitle === "PARAMÈTRES" ? { ...group, items: [...group.items, displayItem] } : group
      );
    } else {
      visibleGroups = [
        ...visibleGroups,
        {
          groupTitle: "PARAMÈTRES",
          gradient: "from-neutral-500/10 to-neutral-600/10",
          items: [displayItem],
        },
      ];
    }
  }

  const isItemActive = (href: string) => {
    if (href.includes("?")) {
      const [path, query] = href.split("?");
      if (pathname !== path) return false;
      const targetParam = new URLSearchParams(query);
      for (const [key, value] of targetParam.entries()) {
        if (searchParams?.get(key) !== value) return false;
      }
      return true;
    }
    if (href === "/parametres") {
      return pathname === "/parametres" && (!searchParams?.get("tab") || searchParams.get("tab") === "ATTENDANCE");
    }
    return pathname === href || pathname.startsWith(href + "/");
  };

  useIsomorphicLayoutEffect(() => {
    isRestoringRef.current = true;
    const applyScroll = () => {
      if (!navRef.current) return;
      const saved =
        globalSidebarScrollTop ||
        Number(sessionStorage.getItem("sidebar_nav_scroll") || 0);
      if (saved > 0) navRef.current.scrollTop = saved;

      const activeEl = navRef.current.querySelector<HTMLElement>("[data-active='true']");
      if (activeEl && navRef.current) {
        const navRect = navRef.current.getBoundingClientRect();
        const elRect = activeEl.getBoundingClientRect();
        if (elRect.top < navRect.top) navRef.current.scrollTop -= (navRect.top - elRect.top) + 12;
        else if (elRect.bottom > navRect.bottom) navRef.current.scrollTop += (elRect.bottom - navRect.bottom) + 12;
      }
    };
    applyScroll();
    const frameId = requestAnimationFrame(() => {
      applyScroll();
      setTimeout(() => { isRestoringRef.current = false; }, 60);
    });
    return () => cancelAnimationFrame(frameId);
  }, [pathname, searchParams]);

  const handleNavScroll = (e: React.UIEvent<HTMLDivElement>) => {
    if (isRestoringRef.current) return;
    const top = e.currentTarget.scrollTop;
    globalSidebarScrollTop = top;
    try { sessionStorage.setItem("sidebar_nav_scroll", String(top)); } catch {}
  };

  return (
    <>
      {hoverHidden && (
        <button
          type="button"
          aria-label="Afficher le menu"
          title="Afficher le menu"
          onMouseEnter={revealSidebar}
          onFocus={revealSidebar}
          onClick={revealSidebar}
          className="sidebar-reveal-btn fixed left-0 top-1/2 z-40 hidden md:flex -translate-y-1/2 items-center justify-center w-5 h-16 rounded-r-lg bg-neutral-900/90 border border-l-0 border-neutral-700/80 text-neutral-400 hover:text-cyan-400 hover:border-cyan-500/40 backdrop-blur-md transition-all cursor-pointer"
        >
          <PanelLeftOpen className="w-3.5 h-3.5" />
        </button>
      )}

      {/* Desktop Sidebar */}
      <aside
        onMouseEnter={revealSidebar}
        onMouseLeave={scheduleSidebarHide}
        onFocusCapture={revealSidebar}
        onBlurCapture={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) scheduleSidebarHide();
        }}
        className={cn(
          "app-sidebar hidden md:flex h-screen sticky top-0 flex-col bg-neutral-950 border-r border-neutral-800/60 transition-all duration-300 z-30 select-none shrink-0",
          hoverHidden
            ? "w-0 opacity-0 -translate-x-full pointer-events-none overflow-hidden border-r-0"
            : collapsed
              ? "w-[68px]"
              : "w-64"
        )}
      >
        {/* Brand Header */}
        <div className={cn("sidebar-brand-header h-16 flex items-center border-b border-neutral-800/60 relative", collapsed ? "justify-center px-2" : "justify-between px-3.5")}>
          {/* Animated gradient line */}
          <div className="absolute bottom-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-cyan-500/50 to-transparent" />

          {!collapsed && (
            <Link href="/dashboard" scroll={false} className="flex items-center gap-2.5 group min-w-0">
              <div className="sidebar-brand-logo-container w-9 h-9 rounded-xl bg-gradient-to-br from-cyan-400 via-blue-600 to-violet-600 flex items-center justify-center shadow-lg shadow-blue-500/25 border border-white/10 shrink-0 group-hover:scale-105 transition-transform duration-300">
                <span className="text-white font-black text-sm">V</span>
              </div>
              <div className="flex flex-col min-w-0">
                <span className="sidebar-brand-title font-extrabold text-[12.5px] tracking-wide text-gradient-brand whitespace-nowrap">
                  VECTORA DIGITAL
                </span>
                <span className="sidebar-brand-subtitle text-[10px] text-neutral-500 flex items-center gap-1.5">
                  <span className="sidebar-brand-badge text-[9px] font-semibold px-1.5 py-0 bg-gradient-to-r from-cyan-500/20 to-violet-500/20 text-cyan-300 border border-cyan-500/30 rounded-full">
                    ERP
                  </span>
                  <span className="truncate">Agence Digitale</span>
                </span>
              </div>
            </Link>
          )}

          {collapsed ? (
            <button
              type="button"
              onClick={toggleCollapsed}
              className="group relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
              title="Agrandir le menu"
              aria-label="Agrandir le menu"
              aria-expanded={false}
            >
              <span className="sidebar-brand-logo-container flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-400 via-blue-600 to-violet-600 shadow-lg shadow-blue-500/25 border border-white/10 transition-shadow duration-200 group-hover:ring-4 group-hover:ring-blue-500/15">
                <span className="text-white font-black text-base leading-none group-hover:hidden group-focus-visible:hidden">V</span>
                <PanelLeftOpen aria-hidden="true" className="hidden h-5 w-5 text-white group-hover:block group-focus-visible:block" />
              </span>
              <span aria-hidden="true" className="absolute -bottom-1 -right-1 flex h-[18px] w-[18px] items-center justify-center rounded-full border border-blue-100 bg-white text-blue-600 shadow-sm transition-colors duration-200 group-hover:border-blue-600 group-hover:bg-blue-600 group-hover:text-white">
                <ChevronRight className="h-3 w-3" strokeWidth={2.75} />
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={toggleCollapsed}
              className="sidebar-collapse-btn p-1.5 text-neutral-500 hover:text-cyan-400 hover:bg-neutral-800/80 rounded-lg transition-all cursor-pointer"
              title="Réduire le menu"
              aria-label="Réduire le menu"
              aria-expanded={true}
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Navigation Groups */}
        <div
          ref={navRef}
          onScroll={handleNavScroll}
          style={{ overflowAnchor: "none" }}
          className="sidebar-nav-scroll flex-1 overflow-y-auto px-3 py-4 space-y-5 scrollbar-thin scrollbar-thumb-neutral-800"
        >
          {visibleGroups.map((group) => {
            const hasActiveItem = group.items.some((item) => isItemActive(item.href));
            const isGroupCollapsed = !hasActiveItem && !!collapsedGroups[group.groupTitle];

            return (
              <div key={group.groupTitle} className="space-y-1">
                {!collapsed && (
                  <button
                    type="button"
                    onClick={() => toggleGroup(group.groupTitle)}
                    className="sidebar-group-btn w-full flex items-center justify-between px-2.5 py-1 text-[10px] font-bold text-neutral-500 hover:text-cyan-400 tracking-wider transition-colors cursor-pointer group select-none"
                    title={isGroupCollapsed ? "Deplier la section" : "Replier la section"}
                  >
                    <span className="group-hover:text-gradient-brand transition-all">{group.groupTitle}</span>
                    <ChevronDown
                      className={cn(
                        "sidebar-group-chevron w-3 h-3 text-neutral-600 group-hover:text-cyan-400 transition-all duration-200",
                        isGroupCollapsed && "-rotate-90"
                      )}
                    />
                  </button>
                )}
                {(!collapsed && isGroupCollapsed) ? null : (
                  group.items.map((item) => {
                    const active = isItemActive(item.href);
                    const Icon = item.icon;

                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        prefetch={item.href.startsWith("/parametres") ? false : undefined}
                        scroll={false}
                        data-active={active ? "true" : undefined}
                        onClick={() => {
                          if (navRef.current) {
                            globalSidebarScrollTop = navRef.current.scrollTop;
                            try {
                              sessionStorage.setItem("sidebar_nav_scroll", String(navRef.current.scrollTop));
                            } catch {}
                          }
                        }}
                        className={cn(
                          "sidebar-nav-item flex items-center gap-3 px-2.5 py-2 rounded-xl text-xs font-medium transition-all duration-200 group relative",
                          active
                            ? "sidebar-nav-item-active bg-gradient-to-r from-blue-600 to-violet-600 text-white shadow-lg shadow-blue-600/20 font-semibold"
                            : "sidebar-nav-item-inactive text-neutral-400 hover:text-neutral-100 hover:bg-neutral-900/80"
                        )}
                        title={collapsed ? item.label : undefined}
                      >
                        <Icon
                          className={cn(
                            "sidebar-nav-icon w-4 h-4 shrink-0 transition-colors duration-200",
                            active
                              ? "text-white"
                              : item.accentColor || "text-neutral-500 group-hover:text-neutral-200"
                          )}
                        />
                        {!collapsed && (
                          <span className="sidebar-nav-label flex-1 truncate">{item.label}</span>
                        )}
                        {!collapsed && item.badge && (
                          <span
                            className={cn(
                              "sidebar-badge text-[10px] px-1.5 py-0.5 rounded-md font-semibold border transition-all",
                              active
                                ? "sidebar-badge-active bg-white/20 text-white border-white/30"
                                : "sidebar-badge-inactive bg-gradient-to-r from-indigo-500/15 to-violet-500/15 text-indigo-300 border-indigo-500/25"
                            )}
                          >
                            {item.badge}
                          </span>
                        )}
                      </Link>
                    );
                  })
                )}
              </div>
            );
          })}
        </div>

        {/* Footer: User Identity Card */}
        <div className="sidebar-footer p-3 border-t border-neutral-800/60">
          <Link
            href="/collaborateurs"
            prefetch={false}
            className="sidebar-user-card flex items-center gap-3 p-2 rounded-xl bg-neutral-900/60 border border-neutral-800/60 hover:border-cyan-500/30 transition-all duration-200 group"
          >
            <div className="sidebar-user-avatar w-7 h-7 rounded-lg bg-gradient-to-br from-cyan-500 to-violet-600 text-white border border-white/10 flex items-center justify-center font-bold text-xs shrink-0 group-hover:scale-105 transition-transform shadow-sm shadow-blue-500/20">
              {userName ? userName.charAt(0).toUpperCase() : "A"}
            </div>
            {!collapsed && (
              <div className="flex-1 truncate">
                <p className="sidebar-user-name text-xs font-bold text-neutral-200 truncate group-hover:text-white transition-colors">
                  {userName || "Administrateur"}
                </p>
                <div className="flex items-center gap-1 mt-0.5">
                  <ShieldCheck className="sidebar-user-shield w-3 h-3 text-cyan-400 shrink-0" />
                  <p className="sidebar-user-role text-[10px] text-neutral-500 group-hover:text-cyan-300 transition-colors truncate">
                    {userRole || "Administrateur"}
                  </p>
                </div>
              </div>
            )}
          </Link>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-sm transition-opacity animate-in fade-in"
            onClick={() => setMobileOpen(false)}
          />

          <aside className="app-sidebar relative flex flex-col w-72 max-w-[85vw] h-full bg-neutral-950 border-r border-neutral-800 shadow-2xl z-50 animate-in slide-in-from-left duration-200">
            <div className="sidebar-brand-header h-16 flex items-center justify-between px-4 border-b border-neutral-800/60 relative">
              <div className="absolute bottom-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-cyan-500/50 to-transparent" />
              <Link
                href="/dashboard"
                onClick={() => setMobileOpen(false)}
                className="flex items-center gap-2.5"
              >
                <div className="sidebar-brand-logo-container w-9 h-9 rounded-xl bg-gradient-to-br from-cyan-400 via-blue-600 to-violet-600 flex items-center justify-center shadow-lg shadow-blue-500/25 border border-white/10 shrink-0">
                  <span className="text-white font-black text-sm">V</span>
                </div>
                <div className="flex flex-col min-w-0">
                  <span className="sidebar-brand-title font-extrabold text-[12.5px] tracking-wide text-gradient-brand whitespace-nowrap">
                    VECTORA DIGITAL
                  </span>
                  <span className="sidebar-brand-subtitle text-[10px] text-neutral-500 flex items-center gap-1.5">
                    <span className="sidebar-brand-badge text-[9px] font-semibold px-1.5 py-0 bg-gradient-to-r from-cyan-500/20 to-violet-500/20 text-cyan-300 border border-cyan-500/30 rounded-full">
                      ERP
                    </span>
                    <span className="truncate">Agence Digitale</span>
                  </span>
                </div>
              </Link>

              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="sidebar-collapse-btn p-2 text-neutral-400 hover:text-cyan-400 hover:bg-neutral-900 rounded-lg transition-colors cursor-pointer"
                title="Fermer le menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div
              ref={mobileNavRef}
              className="sidebar-nav-scroll flex-1 overflow-y-auto px-3 py-4 space-y-5 scrollbar-thin scrollbar-thumb-neutral-800"
            >
              {visibleGroups.map((group) => {
                const hasActiveItem = group.items.some((item) => isItemActive(item.href));
                const isGroupCollapsed = !hasActiveItem && !!collapsedGroups[group.groupTitle];

                return (
                  <div key={group.groupTitle} className="space-y-1">
                    {!isGroupCollapsed && (
                      <>
                        <p className="sidebar-group-btn px-2.5 py-1 text-[10px] font-bold text-neutral-500 tracking-wider">
                          {group.groupTitle}
                        </p>
                        {group.items.map((item) => {
                          const active = isItemActive(item.href);
                          const Icon = item.icon;

                          return (
                            <Link
                              key={item.href}
                              href={item.href}
                              onClick={() => setMobileOpen(false)}
                              className={cn(
                                "sidebar-nav-item flex items-center gap-3 px-2.5 py-2 rounded-xl text-xs font-medium transition-all duration-150",
                                active
                                  ? "sidebar-nav-item-active bg-gradient-to-r from-blue-600 to-violet-600 text-white shadow-lg shadow-blue-600/20 font-semibold"
                                  : "sidebar-nav-item-inactive text-neutral-400 hover:text-neutral-100 hover:bg-neutral-900/80"
                              )}
                            >
                              <Icon className={cn(
                                "sidebar-nav-icon w-4 h-4 shrink-0",
                                active ? "text-white" : item.accentColor || "text-neutral-500"
                              )} />
                              <span className="sidebar-nav-label flex-1 truncate">{item.label}</span>
                              {item.badge && (
                                <span className={cn(
                                  "sidebar-badge text-[10px] px-1.5 py-0.5 rounded-md font-semibold border",
                                  active
                                    ? "sidebar-badge-active bg-white/20 text-white border-white/30"
                                    : "sidebar-badge-inactive bg-gradient-to-r from-indigo-500/15 to-violet-500/15 text-indigo-300 border-indigo-500/25"
                                )}>
                                  {item.badge}
                                </span>
                              )}
                            </Link>
                          );
                        })}
                      </>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="sidebar-footer p-3 border-t border-neutral-800/60">
              <div className="sidebar-user-card flex items-center gap-3 p-2 rounded-xl bg-neutral-900/60 border border-neutral-800/60">
                <div className="sidebar-user-avatar w-7 h-7 rounded-lg bg-gradient-to-br from-cyan-500 to-violet-600 text-white border border-white/10 flex items-center justify-center font-bold text-xs shrink-0 shadow-sm shadow-blue-500/20">
                  {userName ? userName.charAt(0).toUpperCase() : "A"}
                </div>
                <div className="flex-1 truncate">
                  <p className="sidebar-user-name text-xs font-semibold text-neutral-200 truncate">
                    {userName || "Administrateur"}
                  </p>
                  <p className="sidebar-user-role text-[10px] text-neutral-500 truncate">
                    {userRole || "Administrateur"}
                  </p>
                </div>
              </div>
            </div>
          </aside>
        </div>
      )}
    </>
  );
}
