"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  Target,
  PhoneCall,
  Calendar,
  TrendingUp,
  Activity,
  ArrowUpRight,
  PlusCircle,
  PhoneOutgoing,
  Kanban,
  CreditCard,
  Building2,
  ShieldCheck,
  MapPin,
  Sparkles,
  AlertTriangle,
  Clock,
  CheckCircle2,
  Wallet,
  Receipt,
  UserCheck,
  ArrowRight,
  Filter,
  Check,
  Briefcase,
  AlertCircle,
  Zap,
  TrendingDown,
  Users,
  FileText,
} from "lucide-react";
import { KpiCard } from "@/components/ui/KpiCard";
import { Button } from "@/components/ui/Button";
import { formatCurrency, formatDateTime } from "@/lib/utils";
import type { DashboardMetricsResult } from "@/actions/dashboard";
import { DailyAttendanceWidget } from "@/components/attendance/DailyAttendanceWidget";
import { MonthlyGoalsWidget } from "@/components/dashboard/MonthlyGoalsWidget";

interface ExecutiveDashboardProps {
  metrics: DashboardMetricsResult;
  userName?: string;
}

export function ExecutiveDashboard({ metrics, userName }: ExecutiveDashboardProps) {
  const [auditModuleFilter, setAuditModuleFilter] = useState<string>("ALL");

  const currentDate = new Intl.DateTimeFormat("fr-FR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date());

  const adminData = metrics.adminData;

  const collectionRate =
    metrics.totalContractValue > 0
      ? Math.round((metrics.totalCollected / metrics.totalContractValue) * 100)
      : 0;

  const pb = adminData?.pipelineBreakdown || {
    newCount: metrics.newProspects,
    contactedCount: 0,
    interestedCount: metrics.interestedProspects,
    meetingScheduledCount: metrics.upcomingAppointments,
    proposalSentCount: 0,
    convertedCount: metrics.convertedProspects,
  };

  const totalPipeline = Math.max(1, metrics.totalProspects);

  const funnelSteps = [
    { label: "Statut Nouveau", count: pb.newCount, color: "bg-sky-500", textColor: "text-sky-400", icon: Target, href: "/base-prospects" },
    { label: "Contactes", count: pb.contactedCount, color: "bg-blue-500", textColor: "text-blue-400", icon: PhoneCall, href: "/appels" },
    { label: "Interesses", count: pb.interestedCount, color: "bg-amber-500", textColor: "text-amber-400", icon: Sparkles, href: "/relances" },
    { label: "RDV Fixes", count: pb.meetingScheduledCount, color: "bg-violet-500", textColor: "text-violet-400", icon: Calendar, href: "/rendez-vous" },
    { label: "Offres Envoyees", count: pb.proposalSentCount, color: "bg-indigo-500", textColor: "text-indigo-400", icon: FileText, href: "/clients" },
    { label: "Convertis", count: pb.convertedCount, color: "bg-emerald-500", textColor: "text-emerald-400", icon: CheckCircle2, href: "/clients" },
  ];

  const filteredActivities =
    auditModuleFilter === "ALL"
      ? metrics.recentActivities
      : metrics.recentActivities.filter(
          (act) => act.module?.toUpperCase() === auditModuleFilter
        );

  const auditModules = [
    { key: "ALL", label: "Tous", icon: Activity },
    { key: "PROSPECTS", label: "Prospects", icon: Target },
    { key: "CLIENTS", label: "Clients", icon: Users },
    { key: "FINANCE", label: "Finance", icon: CreditCard },
    { key: "HR", label: "RH", icon: UserCheck },
    { key: "AUTH", label: "Securite", icon: ShieldCheck },
  ];

  const kpiCards = [
    {
      label: "Trésorerie encaissée",
      value: formatCurrency(metrics.totalCollected),
      change: `Tous les temps · ${collectionRate}% des contrats`,
      icon: Wallet,
      gradient: "from-emerald-500/20 to-teal-500/10",
      border: "border-emerald-500/30",
      iconBg: "bg-emerald-500/15",
      iconColor: "text-emerald-400",
      trendUp: collectionRate >= 50,
    },
    {
      label: "Reste sur contrats",
      value: formatCurrency(metrics.balanceRemaining),
      change: "Valeur contrats − encaissé, tous les temps",
      icon: TrendingDown,
      gradient: "from-amber-500/20 to-orange-500/10",
      border: "border-amber-500/30",
      iconBg: "bg-amber-500/15",
      iconColor: "text-amber-400",
    },
    {
      label: "Valeur Contrats",
      value: formatCurrency(metrics.totalContractValue),
      change: "Cumul packs & projets",
      icon: Building2,
      gradient: "from-blue-500/20 to-cyan-500/10",
      border: "border-blue-500/25",
      iconBg: "bg-blue-500/15",
      iconColor: "text-blue-400",
    },
    {
      label: "Clients signés",
      value: String(metrics.signedClients),
      change: `${metrics.activeClients} contrats actifs`,
      icon: UserCheck,
      gradient: "from-violet-500/20 to-purple-500/10",
      border: "border-violet-500/25",
      iconBg: "bg-violet-500/15",
      iconColor: "text-violet-400",
    },
    {
      label: "Prospects",
      value: String(metrics.totalProspects),
      change: `${metrics.virginProspects} vierges · ${metrics.convertedProspects} convertis · ${metrics.conversionRate}%`,
      icon: Target,
      gradient: "from-sky-500/20 to-indigo-500/10",
      border: "border-sky-500/25",
      iconBg: "bg-sky-500/15",
      iconColor: "text-sky-400",
    },
    {
      label: "Activite du Jour",
      value: `${metrics.callsToday} appels`,
      change: `${metrics.upcomingAppointments} RDV`,
      icon: PhoneCall,
      gradient: "from-purple-500/20 to-pink-500/10",
      border: "border-purple-500/25",
      iconBg: "bg-purple-500/15",
      iconColor: "text-purple-400",
    },
  ];

  return (
    <div className="space-y-6 select-none">
      {/* 1. Hero Header */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-neutral-900/90 via-neutral-900/80 to-neutral-900/90 border border-neutral-800/60 p-5 sm:p-7 shadow-xl">
        {/* Background pattern */}
        <div className="absolute inset-0 opacity-[0.03] pointer-events-none hero-grid-bg" />

        {/* Gradient orbs */}
        <div className="absolute top-0 right-0 w-72 h-72 rounded-full pointer-events-none"
          style={{ background: 'radial-gradient(circle, rgba(0,117,255,0.1) 0%, transparent 65%)' }} />
        <div className="absolute bottom-0 left-0 w-48 h-48 rounded-full pointer-events-none"
          style={{ background: 'radial-gradient(circle, rgba(124,29,251,0.08) 0%, transparent 65%)' }} />

        <div className="relative flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full bg-gradient-to-r from-cyan-500/15 to-blue-500/15 text-cyan-300 text-[10px] font-bold uppercase tracking-wider border border-cyan-500/25 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-cyan-400" />
                Direction Generale • ERP
              </span>
              <span className="text-[11px] text-neutral-500 capitalize">{currentDate}</span>
            </div>

            <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-neutral-100 mt-2.5 flex items-center gap-2.5">
              <span>Tour de Controle</span>
              <Sparkles className="w-5 h-5 text-cyan-400 hidden sm:block" />
            </h1>
            <p className="text-xs sm:text-sm text-neutral-400 mt-1.5 max-w-2xl leading-relaxed">
              Vue d&apos;ensemble strategique : pilotage de la tresorerie, suivi du pipeline de conversion, supervision des equipes et gestion des alertes critiques.
            </p>
          </div>

          {/* Quick Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/direction/google-maps">
              <Button size="sm" className="btn-shine gap-1.5 bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white font-semibold cursor-pointer border-0 shadow-lg shadow-cyan-500/20 transition-all">
                <MapPin className="w-3.5 h-3.5" />
                <span>Import Maps</span>
              </Button>
            </Link>
            <Link href="/prospection?modal=new">
              <Button variant="secondary" size="sm" className="gap-1.5 bg-neutral-800/80 text-neutral-200 border border-neutral-700 hover:border-cyan-500/30 hover:bg-neutral-800 font-semibold cursor-pointer transition-all">
                <PlusCircle className="w-3.5 h-3.5 text-cyan-400" />
                <span>Nouveau Prospect</span>
              </Button>
            </Link>
            <Link href="/facturation">
              <Button variant="secondary" size="sm" className="gap-1.5 bg-neutral-800/80 text-neutral-200 border border-neutral-700 hover:border-emerald-500/30 hover:bg-neutral-800 font-semibold cursor-pointer transition-all">
                <Receipt className="w-3.5 h-3.5 text-emerald-400" />
                <span>Facturation</span>
              </Button>
            </Link>
            <Link href="/production">
              <Button variant="outline" size="sm" className="gap-1.5 bg-neutral-800/50 text-neutral-200 border-neutral-700 hover:border-violet-500/30 hover:bg-neutral-800 font-semibold cursor-pointer transition-all">
                <Kanban className="w-3.5 h-3.5 text-violet-400" />
                <span>Production</span>
              </Button>
            </Link>
          </div>
        </div>
      </div>

      {adminData?.criticalAlerts && adminData.criticalAlerts.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
          {adminData.criticalAlerts.map((alert) => (
            <Link
              key={alert.id}
              href={alert.link}
              className="p-3 rounded-xl bg-neutral-900/80 border border-neutral-800 hover:border-amber-500/40 transition-colors"
            >
              <p className="text-xs font-bold text-neutral-100">{alert.title}</p>
              <p className="text-[11px] text-neutral-500 mt-0.5">{alert.subtitle}</p>
            </Link>
          ))}
        </div>
      )}

      {/* 3. KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3 sm:gap-4">
        {kpiCards.map((kpi, idx) => {
          const Icon = kpi.icon;
          return (
            <div
              key={kpi.label}
              className={`animate-card-in animate-delay-${idx + 1} group relative p-4 rounded-2xl bg-gradient-to-br ${kpi.gradient} border ${kpi.border} shadow-xs hover:shadow-lg transition-all duration-300 card-hover-glow overflow-hidden`}
            >
              {/* Hover accent line */}
              <div className="absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-white/10 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />

              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider leading-tight">
                  {kpi.label}
                </span>
                <div className={`w-7 h-7 rounded-lg ${kpi.iconBg} border border-white/5 flex items-center justify-center ${kpi.iconColor}`}>
                  <Icon className="w-3.5 h-3.5" />
                </div>
              </div>
              <div className="mt-3">
                <p className={`text-lg font-extrabold metric-value ${kpi.iconColor}`}>
                  {kpi.value}
                </p>
                <p className="text-[10px] text-neutral-500 mt-0.5">
                  {kpi.change}
                </p>
              </div>
            </div>
          );
        })}
      </div>

      {/* 4. Finance & Pipeline Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Finance Health */}
        <div className="lg:col-span-7 bg-neutral-900/60 border border-neutral-800/60 rounded-2xl p-5 sm:p-6 space-y-5 shadow-xs card-hover-glow">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-neutral-100 flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-emerald-500/15 border border-emerald-500/25 flex items-center justify-center">
                  <Wallet className="w-3.5 h-3.5 text-emerald-400" />
                </div>
                Sante Financiere & Encaissements
              </h3>
              <p className="text-[11px] text-neutral-500 mt-1">
                Ventilation de la tresorerie reelle encaissee vs creances clients.
              </p>
            </div>
            <Link
              href="/finance"
              className="text-xs text-cyan-400 hover:text-cyan-300 flex items-center gap-1 font-semibold transition-colors group"
            >
              <span>Details</span>
              <ArrowUpRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
            </Link>
          </div>

          {/* Animated progress bar */}
          <div className="space-y-3 pt-1">
            <div className="flex justify-between text-xs font-semibold">
              <span className="text-emerald-400 flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-400 shadow-sm shadow-emerald-400/50" />
                Encaissé : {formatCurrency(metrics.totalCollected)}
                <span className="text-[10px] font-bold bg-emerald-500/15 px-1.5 py-0.5 rounded-md border border-emerald-500/25">
                  {collectionRate}%
                </span>
              </span>
              <span className="text-amber-400 flex items-center gap-1.5">
                Reste contrats : {formatCurrency(metrics.balanceRemaining)}
                <span className="text-[10px] font-bold bg-amber-500/15 px-1.5 py-0.5 rounded-md border border-amber-500/25">
                  {100 - collectionRate}%
                </span>
              </span>
            </div>

            <div className="relative w-full h-4 bg-neutral-800/80 rounded-full overflow-hidden border border-neutral-700/50">
              <div
                className="h-full rounded-full transition-all duration-1000 ease-out bg-gradient-to-r from-emerald-500 via-teal-500 to-cyan-500 relative"
                style={{ width: `${Math.min(100, Math.max(0, collectionRate))}%` }}
              >
                {/* Shimmer overlay */}
                <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/15 to-transparent"
                  style={{ animation: 'shimmer 2.5s linear infinite', backgroundSize: '200% 100%' }} />
              </div>
            </div>
          </div>

          {/* Finance sub-metrics */}
          <div className="grid grid-cols-3 gap-3">
            <div className="p-3 rounded-xl bg-neutral-950/60 border border-neutral-800/60 hover:border-neutral-700 transition-colors group">
              <span className="text-[10px] text-neutral-500 font-medium">Contrats Valides</span>
              <p className="text-sm font-bold text-neutral-200 mt-1 group-hover:text-white transition-colors metric-value">
                {formatCurrency(metrics.totalContractValue)}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-emerald-950/15 border border-emerald-500/15 hover:border-emerald-500/30 transition-colors group">
              <span className="text-[10px] text-emerald-400/80 font-medium">Paiements Valides</span>
              <p className="text-sm font-bold text-emerald-400 mt-1 metric-value">
                {formatCurrency(metrics.totalCollected)}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-amber-950/15 border border-amber-500/15 hover:border-amber-500/30 transition-colors group">
              <span className="text-[10px] text-amber-400/80 font-medium">Factures en Retard</span>
              <p className="text-sm font-bold text-amber-400 mt-1 metric-value">
                {adminData?.overdueInvoicesCount || 0} impayee(s)
              </p>
            </div>
          </div>
        </div>

        {/* Pipeline Funnel */}
        <div className="lg:col-span-5 bg-neutral-900/60 border border-neutral-800/60 rounded-2xl p-5 sm:p-6 space-y-4 shadow-xs card-hover-glow">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-neutral-100 flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-blue-500/15 border border-blue-500/25 flex items-center justify-center">
                  <Target className="w-3.5 h-3.5 text-blue-400" />
                </div>
                Entonnoir Commercial
              </h3>
              <p className="text-[11px] text-neutral-500 mt-1">
                Taux de passage a chaque etape du cycle de vente.
              </p>
            </div>
            <Link
              href="/prospection"
              className="text-xs text-cyan-400 hover:text-cyan-300 flex items-center gap-1 font-semibold transition-colors"
            >
              Pipeline
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="space-y-2.5 pt-1">
            {funnelSteps.map((step, idx) => {
              const pct = Math.round((step.count / totalPipeline) * 100);
              const Icon = step.icon;
              return (
                <Link
                  key={step.label}
                  href={step.href}
                  className="funnel-step-animated block group"
                  style={{ animationDelay: `${idx * 0.08}s` }}
                >
                  <div className="p-2.5 rounded-xl hover:bg-neutral-800/40 transition-colors border border-transparent hover:border-neutral-700/50">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-neutral-300 font-medium flex items-center gap-2">
                        <span className={`w-2 h-2 rounded-full ${step.color} shadow-sm`} />
                        <Icon className="w-3 h-3 text-neutral-500 group-hover:text-neutral-300 transition-colors" />
                        {step.label}
                      </span>
                      <span className="font-bold text-neutral-200">
                        {step.count}
                        <span className="text-[10px] text-neutral-500 font-normal ml-1">
                          ({pct}%)
                        </span>
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-neutral-800/80 rounded-full overflow-hidden mt-1.5">
                      <div
                        className="h-full rounded-full transition-all duration-700 ease-out bg-gradient-to-r from-blue-500 to-violet-500"
                        style={{ width: `${Math.min(100, Math.max(2, pct))}%` }}
                      />
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        </div>
      </div>

      {/* 6. Alerts, Leaderboard, Audit */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Alerts */}
        <div className="lg:col-span-1 bg-neutral-900/60 border border-neutral-800/60 rounded-2xl p-5 space-y-4 shadow-xs flex flex-col card-hover-glow">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-amber-500/15 border border-amber-500/25 flex items-center justify-center">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
              </div>
              <h3 className="text-sm font-bold text-neutral-100">Alertes Manageriales</h3>
            </div>
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-300 border border-amber-500/25 font-bold">
              {adminData?.criticalAlerts?.length || 0}
            </span>
          </div>

          <div className="space-y-2.5">
            {(!adminData?.criticalAlerts || adminData.criticalAlerts.length === 0) ? (
              <div className="p-5 rounded-xl bg-emerald-950/15 border border-emerald-500/15 text-center space-y-2">
                <div className="w-10 h-10 rounded-full bg-emerald-500/15 border border-emerald-500/25 flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                </div>
                <p className="text-xs font-bold text-emerald-300">Tous les voyants sont au vert</p>
                <p className="text-[10px] text-emerald-400/70">Aucun retard ni blocage critique.</p>
              </div>
            ) : (
              adminData.criticalAlerts.map((alert) => (
                <Link
                  key={alert.id}
                  href={alert.link}
                  className="block p-3 rounded-xl bg-neutral-950/40 border border-neutral-800/60 hover:border-neutral-700 transition-all group"
                >
                  <div className="flex items-start gap-2.5">
                    <div
                      className={`w-2 h-2 rounded-full shrink-0 mt-1.5 ring-2 ${
                        alert.severity === "URGENT"
                          ? "bg-rose-500 ring-rose-900 shadow-sm shadow-rose-500/50"
                          : alert.severity === "WARNING"
                          ? "bg-amber-500 ring-amber-900 shadow-sm shadow-amber-500/50"
                          : "bg-blue-500 ring-blue-900"
                      }`}
                    />
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-bold text-neutral-200 group-hover:text-white transition-colors">
                        {alert.title}
                      </p>
                      <p className="text-[11px] text-neutral-500 mt-0.5">{alert.subtitle}</p>
                    </div>
                    <ArrowRight className="w-3.5 h-3.5 text-neutral-600 group-hover:text-neutral-300 shrink-0 self-center transition-colors" />
                  </div>
                </Link>
              ))
            )}
          </div>
        </div>

        {/* Leaderboard */}
        <div className="lg:col-span-1 bg-neutral-900/60 border border-neutral-800/60 rounded-2xl p-5 space-y-4 shadow-xs card-hover-glow">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-neutral-100 flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-blue-500/15 border border-blue-500/25 flex items-center justify-center">
                  <TrendingUp className="w-3.5 h-3.5 text-blue-400" />
                </div>
                Performance Equipe
              </h3>
              <p className="text-[11px] text-neutral-500 mt-1">Suivi des leads, appels et signatures.</p>
            </div>
            <Link href="/appels" className="text-xs text-cyan-400 hover:text-cyan-300 flex items-center gap-1 font-semibold">
              Details <ArrowUpRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="space-y-2">
            {metrics.salesReps.length === 0 ? (
              <p className="text-xs text-neutral-500 py-6 text-center">Aucun commercial assigne.</p>
            ) : (
              metrics.salesReps.map((rep, idx) => (
                <div
                  key={rep.id}
                  className="p-3 bg-neutral-950/40 border border-neutral-800/60 rounded-xl flex items-center justify-between transition-all hover:border-neutral-700/80 group"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 text-[10px] font-bold ${
                      idx === 0 ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30' :
                      idx === 1 ? 'bg-neutral-400/15 text-neutral-300 border border-neutral-400/25' :
                      idx === 2 ? 'bg-orange-500/15 text-orange-400 border border-orange-500/25' :
                      'bg-neutral-800 text-neutral-500'
                    }`}>
                      {idx + 1}
                    </span>
                    <div className="truncate">
                      <p className="text-xs font-semibold text-neutral-200 group-hover:text-white transition-colors truncate">{rep.name}</p>
                      <p className="text-[10px] text-neutral-500 mt-0.5">
                        {rep._count.assignedProspects} leads • {rep._count.loggedCalls} appels
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="text-sm font-bold text-emerald-400 metric-value">{rep._count.managedClients}</span>
                    <span className="text-[10px] text-neutral-500 block">clients</span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Audit Log */}
        <div className="lg:col-span-1 bg-neutral-900/60 border border-neutral-800/60 rounded-2xl p-5 space-y-4 shadow-xs card-hover-glow">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-indigo-500/15 border border-indigo-500/25 flex items-center justify-center">
                <Activity className="w-3.5 h-3.5 text-indigo-400" />
              </div>
              <h3 className="text-sm font-bold text-neutral-100">Journal Systeme</h3>
            </div>
            <Link
              href="/parametres/audit"
              className="text-xs text-cyan-400 hover:text-cyan-300 flex items-center gap-1 font-semibold"
            >
              Complet <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="flex items-center gap-1 overflow-x-auto pb-1 -mx-1 px-1">
            {auditModules.map((m, idx) => {
              const Icon = m.icon;
              return (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => setAuditModuleFilter(m.key)}
                  className={`flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-semibold transition-all shrink-0 cursor-pointer ${
                    auditModuleFilter === m.key
                      ? "bg-gradient-to-r from-cyan-500/20 to-blue-500/20 text-cyan-300 border border-cyan-500/30 shadow-sm"
                      : "bg-neutral-800/60 text-neutral-500 hover:text-neutral-300 border border-transparent"
                  }`}
                >
                  <Icon className="w-2.5 h-2.5" />
                  {m.label}
                </button>
              );
            })}
          </div>

          <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1 custom-scrollbar">
            {filteredActivities.length === 0 ? (
              <p className="text-xs text-neutral-500 py-6 text-center">Aucune activite enregistree.</p>
            ) : (
              filteredActivities.map((act) => (
                <div
                  key={act.id}
                  className="p-2.5 bg-neutral-950/30 border border-neutral-800/50 rounded-xl flex items-center justify-between text-xs transition-all hover:border-neutral-700 group"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-1.5 h-1.5 rounded-full bg-gradient-to-r from-cyan-500 to-blue-500 shrink-0" />
                    <div className="truncate">
                      <p className="text-xs text-neutral-300 truncate">
                        <span className="font-bold text-neutral-200">{act.user?.name || "Systeme"}</span>
                        <span className="text-neutral-500 text-[11px] ml-1">({act.action})</span>
                      </p>
                      <p className="text-[10px] text-neutral-600 truncate">
                        Module : {act.module}
                      </p>
                    </div>
                  </div>
                  <span className="text-[10px] text-neutral-600 shrink-0 ml-2 group-hover:text-neutral-400 transition-colors">
                    {formatDateTime(act.createdAt)}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      <DailyAttendanceWidget />

      <MonthlyGoalsWidget
        goals={
          metrics.allTeamGoals && metrics.allTeamGoals.length > 0
            ? metrics.allTeamGoals
            : metrics.myMonthlyGoals || []
        }
        userName={userName}
        showAdminLink={metrics.role === "ADMIN"}
        isExactAdmin={metrics.role === "ADMIN"}
        title={
          metrics.allTeamGoals && metrics.allTeamGoals.length > 0
            ? "Objectifs Mensuels des Collaborateurs"
            : "Mes Objectifs du Mois"
        }
        subtitle="Suivi en direct des objectifs synchronises avec les actions reelles."
        showEmployeeBadge={Boolean(metrics.allTeamGoals && metrics.allTeamGoals.length > 0)}
      />
    </div>
  );
}
