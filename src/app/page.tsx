import Link from "next/link";
import Image from "next/image";
import { getCurrentUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import {
  ShieldCheck,
  ArrowRight,
  Zap,
  BarChart3,
  Users,
  Kanban,
  CreditCard,
  Globe,
  CheckCircle2,
  Sparkles,
  Target,
} from "lucide-react";

export default async function LandingPage() {
  const user = await getCurrentUser();
  if (user) {
    redirect("/dashboard");
  }

  return (
    <div className="app-root-canvas min-h-screen text-neutral-100 overflow-hidden select-none">
      {/* Animated background */}
      <div className="fixed inset-0 pointer-events-none">
        {/* Grid */}
        <div className="absolute inset-0 opacity-[0.04] hero-grid-bg" />

        {/* Gradient orbs */}
        <div className="absolute top-[-20%] left-[-10%] w-[700px] h-[700px] rounded-full animate-orb-float"
          style={{ background: 'radial-gradient(circle, rgba(0,117,255,0.12) 0%, transparent 60%)', filter: 'blur(80px)' }} />
        <div className="absolute bottom-[-20%] right-[-10%] w-[700px] h-[700px] rounded-full animate-orb-float-2"
          style={{ background: 'radial-gradient(circle, rgba(124,29,251,0.12) 0%, transparent 60%)', filter: 'blur(80px)' }} />
        <div className="absolute top-[40%] left-[50%] w-[500px] h-[500px] rounded-full -translate-x-1/2 -translate-y-1/2"
          style={{ background: 'radial-gradient(circle, rgba(11,215,245,0.06) 0%, transparent 60%)', filter: 'blur(60px)', animation: 'orbFloat 20s ease-in-out infinite reverse' }} />
      </div>

      {/* Navigation bar */}
      <nav className="relative z-10 flex items-center justify-between px-6 sm:px-10 py-5">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-cyan-400 via-blue-600 to-violet-600 flex items-center justify-center shadow-lg shadow-blue-500/25 border border-white/10">
            <span className="text-white font-black text-base">V</span>
          </div>
          <div>
            <span className="font-extrabold text-sm tracking-wide text-gradient-brand">VECTORA DIGITAL</span>
            <span className="block text-[10px] text-neutral-500">Agence Digitale</span>
          </div>
        </div>
        <Link
          href="/login"
          className="btn-shine px-5 py-2 rounded-xl bg-gradient-to-r from-cyan-600 via-blue-600 to-violet-600 text-white text-sm font-semibold shadow-lg shadow-blue-500/20 hover:shadow-xl hover:shadow-cyan-500/25 transition-all"
        >
          Se connecter
          <ArrowRight className="w-4 h-4 inline ml-1.5" />
        </Link>
      </nav>

      {/* Hero Section */}
      <section className="relative z-10 px-6 sm:px-10 pt-16 sm:pt-24 pb-20 max-w-6xl mx-auto text-center">
        <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-gradient-to-r from-cyan-500/10 to-violet-500/10 border border-cyan-500/20 text-[11px] font-semibold text-cyan-300 mb-8 animate-fade-in">
          <Sparkles className="w-3.5 h-3.5" />
          Plateforme ERP nouvelle generation
          <Sparkles className="w-3.5 h-3.5" />
        </div>

        <h1 className="text-4xl sm:text-5xl md:text-7xl font-black tracking-tight leading-[1.1] mb-6">
          <span className="text-neutral-100">Gerez votre agence</span>
          <br />
          <span className="text-gradient-brand">comme jamais</span>
          <span className="text-neutral-100">.</span>
        </h1>

        <p className="text-base sm:text-lg text-neutral-400 max-w-2xl mx-auto leading-relaxed mb-10">
          La plateforme unifiee qui connecte CRM, production, finance et RH.
          Automatisez vos workflows et concentrez-vous sur la croissance.
        </p>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
          <Link
            href="/login"
            className="btn-shine group px-8 py-3.5 rounded-2xl bg-gradient-to-r from-cyan-600 via-blue-600 to-violet-600 text-white font-bold text-base shadow-xl shadow-blue-600/25 hover:shadow-2xl hover:shadow-cyan-500/30 transition-all flex items-center gap-2"
          >
            Acceder a la plateforme
            <ArrowRight className="w-5 h-5 group-hover:translate-x-1 transition-transform" />
          </Link>
          <Link
            href="/login"
            className="px-8 py-3.5 rounded-2xl bg-neutral-800/60 border border-neutral-700/60 text-neutral-200 font-semibold text-base hover:bg-neutral-800 hover:border-cyan-500/30 transition-all flex items-center gap-2"
          >
            Demander un acces
            <Users className="w-4 h-4 text-cyan-400" />
          </Link>
        </div>
      </section>

      {/* Features grid */}
      <section className="relative z-10 px-6 sm:px-10 py-16 max-w-6xl mx-auto">
        <div className="text-center mb-12">
          <h2 className="text-2xl sm:text-3xl font-black text-neutral-100 mb-3">
            Tout ce dont votre agence a besoin
          </h2>
          <p className="text-sm text-neutral-500 max-w-lg mx-auto">
            Un seul outil pour centraliser l&apos;ensemble de vos operations.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[
            {
              icon: Target,
              title: "CRM & Prospection",
              desc: "Gerez vos leads, prospects et clients dans un pipeline visuel intelligent avec suivi automatique.",
              gradient: "from-sky-500/20 to-blue-500/10",
              iconColor: "text-sky-400",
              border: "border-sky-500/20",
            },
            {
              icon: Kanban,
              title: "Production & Projets",
              desc: "Tableau Kanban, calendrier technique et suivi de projets web et mobile en temps reel.",
              gradient: "from-violet-500/20 to-purple-500/10",
              iconColor: "text-violet-400",
              border: "border-violet-500/20",
            },
            {
              icon: CreditCard,
              title: "Finance & Facturation",
              desc: "Suivi de tresorerie, facturation, rentabilite par projet et gestion des fournisseurs.",
              gradient: "from-emerald-500/20 to-teal-500/10",
              iconColor: "text-emerald-400",
              border: "border-emerald-500/20",
            },
            {
              icon: Users,
              title: "RH & Equipes",
              desc: "Gestion des collaborateurs, pointage, equipes, objectifs mensuels et permissions avancees.",
              gradient: "from-indigo-500/20 to-blue-500/10",
              iconColor: "text-indigo-400",
              border: "border-indigo-500/20",
            },
            {
              icon: BarChart3,
              title: "Reporting & Analytics",
              desc: "Tableaux de bord executifs, KPIs temps reel, funnels de conversion et journal d&apos;audit.",
              gradient: "from-amber-500/20 to-orange-500/10",
              iconColor: "text-amber-400",
              border: "border-amber-500/20",
            },
            {
              icon: Zap,
              title: "Automatisation IA",
              desc: "Publications hebdomadaires automatiques, relances programmees et assistance IA integree.",
              gradient: "from-cyan-500/20 to-teal-500/10",
              iconColor: "text-cyan-400",
              border: "border-cyan-500/20",
            },
          ].map((feature) => {
            const Icon = feature.icon;
            return (
              <div
                key={feature.title}
                className={`group p-5 rounded-2xl bg-gradient-to-br ${feature.gradient} border ${feature.border} shadow-xs hover:shadow-lg transition-all duration-300 card-hover-glow relative overflow-hidden`}
              >
                <div className="absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-white/10 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />

                <div className={`w-10 h-10 rounded-xl ${feature.gradient} border border-white/5 flex items-center justify-center ${feature.iconColor} mb-4 group-hover:scale-110 transition-transform duration-300`}>
                  <Icon className="w-5 h-5" />
                </div>

                <h3 className="text-sm font-bold text-neutral-100 mb-2">{feature.title}</h3>
                <p className="text-xs text-neutral-500 leading-relaxed">{feature.desc}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Stats bar */}
      <section className="relative z-10 px-6 sm:px-10 py-12">
        <div className="max-w-5xl mx-auto">
          <div className="p-6 rounded-3xl bg-gradient-to-r from-neutral-900/80 via-neutral-900/60 to-neutral-900/80 border border-neutral-800/60 backdrop-blur-xl">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-6">
              {[
                { value: "360°", label: "Vue integrate", icon: Globe },
                { value: "6+", label: "Modules ERP", icon: ShieldCheck },
                { value: "99.9%", label: "Disponibilite", icon: CheckCircle2 },
                { value: "< 200ms", label: "Reponse API", icon: Zap },
              ].map((stat) => {
                const Icon = stat.icon;
                return (
                  <div key={stat.label} className="text-center">
                    <Icon className="w-5 h-5 text-cyan-400 mx-auto mb-2 opacity-60" />
                    <p className="text-xl font-black text-gradient-brand metric-value">{stat.value}</p>
                    <p className="text-[10px] text-neutral-500 mt-0.5">{stat.label}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* CTA Footer */}
      <section className="relative z-10 px-6 sm:px-10 py-16 text-center">
        <div className="max-w-2xl mx-auto space-y-5">
          <h2 className="text-2xl sm:text-3xl font-black text-neutral-100">
            Pret a transformer votre agence&nbsp;?
          </h2>
          <p className="text-sm text-neutral-400">
            Rejoignez Vectora Digital et prenez le controle total de vos operations.
          </p>
          <Link
            href="/login"
            className="btn-shine inline-flex items-center gap-2 px-10 py-4 rounded-2xl bg-gradient-to-r from-cyan-600 via-blue-600 to-violet-600 text-white font-bold text-base shadow-xl shadow-blue-600/25 hover:shadow-2xl hover:shadow-cyan-500/30 transition-all"
          >
            Commencer maintenant
            <ArrowRight className="w-5 h-5" />
          </Link>
        </div>
      </section>

      {/* Footer */}
      <footer className="relative z-10 px-6 sm:px-10 py-6 border-t border-neutral-800/40">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-cyan-400 via-blue-600 to-violet-600 flex items-center justify-center">
              <span className="text-white font-black text-xs">V</span>
            </div>
            <span className="text-xs font-bold text-neutral-400">VECTORA DIGITAL</span>
          </div>
          <p className="text-[10px] text-neutral-600">
            &copy; {new Date().getFullYear()} Vectora Digital. Tous droits reserves.
          </p>
        </div>
      </footer>
    </div>
  );
}
