"use client";

import React, { useState, useEffect, useTransition, Suspense } from "react";
import Link from "next/link";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import { loginAction } from "@/actions/auth";
import { resendVerificationEmailAction } from "@/actions/register";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import {
  ShieldCheck,
  ArrowRight,
  UserPlus,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
} from "lucide-react";

function LoginForm() {
  const searchParams = useSearchParams();
  const verifiedParam = searchParams?.get("verified");
  const resetParam = searchParams?.get("reset");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(true);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [unverifiedEmail, setUnverifiedEmail] = useState<string | null>(null);
  const [resendPending, startResendTransition] = useTransition();
  const [resendSuccess, setResendSuccess] = useState(false);

  const [mousePos, setMousePos] = useState({ x: 0, y: 0 });
  const [particles, setParticles] = useState<Array<{ id: number; left: number; delay: number; size: number }>>([]);

  useEffect(() => {
    const savedEmail = localStorage.getItem("boostera_remember_email");
    const savedRemember = localStorage.getItem("boostera_remember_me");
    if (savedEmail) setEmail(savedEmail);
    if (savedRemember !== null) setRememberMe(savedRemember === "true");

    // Generate floating particles
    const generated = Array.from({ length: 20 }, (_, i) => ({
      id: i,
      left: Math.random() * 100,
      delay: Math.random() * 15,
      size: 2 + Math.random() * 4,
    }));
    setParticles(generated);
  }, []);

  const handleMouseMove = (e: React.MouseEvent) => {
    const rect = e.currentTarget.getBoundingClientRect();
    setMousePos({
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    });
  };

  const handleResendVerification = () => {
    if (!unverifiedEmail) return;
    startResendTransition(async () => {
      try {
        const res = await resendVerificationEmailAction(unverifiedEmail);
        if (!res?.error) {
          setResendSuccess(true);
          setTimeout(() => setResendSuccess(false), 5000);
        }
      } catch {}
    });
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setLoading(true);
    setErrorMessage(null);
    setUnverifiedEmail(null);

    try {
      if (rememberMe) {
        localStorage.setItem("boostera_remember_email", email.trim());
        localStorage.setItem("boostera_remember_me", "true");
      } else {
        localStorage.removeItem("boostera_remember_email");
        localStorage.setItem("boostera_remember_me", "false");
      }
    } catch {}

    const apiRes = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password, rememberMe }),
    });

    const data = await apiRes.json();

    if (apiRes.ok && data.success) {
      window.location.href = data.redirectUrl || "/dashboard";
      return;
    }

    if (data.error) {
      setErrorMessage(data.error);
      if (data.status === "EMAIL_UNVERIFIED") setUnverifiedEmail(data.email || email);
      setLoading(false);
      return;
    }
  };

  return (
    <div
      className="w-full max-w-md space-y-6 relative z-10"
      onMouseMove={handleMouseMove}
    >
      {/* Interactive mouse-follow glow */}
      <div
        className="pointer-events-none absolute -inset-20 opacity-30 transition-all duration-700 ease-out"
        style={{
          background: `radial-gradient(circle at ${mousePos.x}px ${mousePos.y}px, rgba(11,215,245,0.12) 0%, rgba(0,117,255,0.06) 35%, transparent 65%)`,
        }}
      />

      {/* Brand Header */}
      <div className="text-center space-y-3 relative">
        <div className="inline-flex items-center justify-center relative group">
          <div className="absolute inset-0 bg-gradient-to-r from-cyan-400 via-blue-500 to-violet-600 rounded-3xl blur-xl opacity-40 group-hover:opacity-60 transition-opacity duration-500" />
          <div className="relative px-8 py-4 rounded-3xl bg-white shadow-2xl border border-neutral-800/40">
            <Image
              src="/logo-full.png"
              alt="Vectora Digital Logo"
              width={260}
              height={71}
              className="h-14 w-auto object-contain"
              priority
            />
          </div>
        </div>
        <div>
          <h1 className="text-2xl font-black tracking-tight text-gradient-brand flex items-center justify-center gap-2">
            VECTORA DIGITAL
          </h1>
          <p className="text-[11px] text-neutral-400 mt-1.5 flex items-center justify-center gap-1.5">
            <Sparkles className="w-3 h-3 text-cyan-400" />
            Plateforme ERP unifiee — CRM, Operations & Finance
            <Sparkles className="w-3 h-3 text-violet-400" />
          </p>
        </div>
      </div>

      {/* Login Card */}
      <div className="relative bg-neutral-900/70 backdrop-blur-2xl border border-neutral-800/60 rounded-3xl p-7 shadow-2xl space-y-5 overflow-hidden">
        {/* Card inner glow */}
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-3/4 h-px bg-gradient-to-r from-transparent via-cyan-500/50 to-transparent" />

        {verifiedParam && (
          <div className="p-3.5 text-xs bg-emerald-500/10 border border-emerald-500/25 text-emerald-400 rounded-2xl font-medium flex items-center gap-2.5 animate-fade-in">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>Votre e-mail a ete verifie. Vous pourrez vous connecter des validation administrative.</span>
          </div>
        )}

        {resetParam === "success" && (
          <div className="p-3.5 text-xs bg-emerald-500/10 border border-emerald-500/25 text-emerald-400 rounded-2xl font-medium flex items-center gap-2.5 animate-fade-in">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>Votre mot de passe a ete reinitialise. Connectez-vous avec vos nouveaux identifiants.</span>
          </div>
        )}

        {errorMessage && (
          <div className="p-3.5 text-xs bg-rose-500/10 border border-rose-500/25 text-rose-400 rounded-2xl font-medium space-y-2 animate-fade-in">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
            {unverifiedEmail && (
              <div className="pt-2.5 border-t border-rose-500/20">
                <button
                  type="button"
                  onClick={handleResendVerification}
                  disabled={resendPending}
                  className="text-xs text-rose-300 underline hover:text-rose-400 font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className={`w-3 h-3 ${resendPending ? "animate-spin" : ""}`} />
                  <span>Renvoyer l&apos;e-mail de confirmation</span>
                </button>
              </div>
            )}
          </div>
        )}

        {resendSuccess && (
          <div className="p-3.5 text-xs bg-emerald-500/10 border border-emerald-500/25 text-emerald-400 rounded-2xl font-medium flex items-center gap-2 animate-fade-in">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>E-mail de confirmation renvoye ! Verifiez votre boite de reception.</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <Input
            label="Adresse Email professionnelle"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            className="bg-neutral-800/60 border-neutral-700/80 focus:border-cyan-500/50 focus:ring-cyan-500/20 transition-all"
          />

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-semibold text-neutral-300">
                Mot de passe
              </label>
              <Link
                href="/forgot-password"
                className="text-[11px] text-cyan-400 hover:text-cyan-300 hover:underline font-medium transition-colors"
              >
                Mot de passe oublie ?
              </Link>
            </div>
            <Input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              required
              className="bg-neutral-800/60 border-neutral-700/80 focus:border-cyan-500/50 focus:ring-cyan-500/20 transition-all"
            />
          </div>

          <div className="flex items-center justify-between pt-0.5">
            <label className="inline-flex items-center gap-2.5 cursor-pointer group select-none">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="w-4 h-4 rounded border-neutral-700 bg-neutral-800 text-cyan-600 focus:ring-cyan-500/40 focus:ring-offset-0 cursor-pointer accent-cyan-500 transition-colors"
              />
              <span className="text-xs text-neutral-300 group-hover:text-neutral-100 font-medium transition-colors">
                Rester connecte
              </span>
            </label>
          </div>

          <Button
            type="submit"
            disabled={loading}
            className="btn-shine w-full h-12 text-sm font-bold mt-3 cursor-pointer bg-gradient-to-r from-cyan-600 via-blue-600 to-violet-600 hover:from-cyan-500 hover:via-blue-500 hover:to-violet-500 border-0 shadow-lg shadow-blue-600/25 transition-all duration-300 disabled:opacity-70"
          >
            {loading ? (
              <span className="flex items-center gap-2">
                <span className="spinner-gradient w-4 h-4" />
                Connexion en cours...
              </span>
            ) : (
              <span className="flex items-center gap-2">
                Acceder a la plateforme
                <ArrowRight className="w-4 h-4" />
              </span>
            )}
          </Button>
        </form>

        <div className="pt-1">
          <Link href="/register" className="block">
            <button
              type="button"
              className="w-full py-3 px-4 rounded-2xl border border-neutral-700/60 bg-neutral-800/30 hover:bg-neutral-800/60 text-xs font-semibold text-neutral-200 hover:text-neutral-100 flex items-center justify-center gap-2.5 transition-all cursor-pointer group"
            >
              <UserPlus className="w-3.5 h-3.5 text-violet-400 group-hover:scale-110 transition-transform" />
              <span>Nouveau collaborateur ? Creer une demande de compte</span>
            </button>
          </Link>
        </div>
      </div>

      {/* Floating particles */}
      {particles.map((p) => (
        <div
          key={p.id}
          className="login-particle pointer-events-none"
          style={{
            left: `${p.left}%`,
            width: `${p.size}px`,
            height: `${p.size}px`,
            animationDuration: `${12 + p.delay}s`,
            animationDelay: `${p.delay}s`,
          }}
        />
      ))}
    </div>
  );
}

export default function LoginPage() {
  return (
    <div className="app-root-canvas min-h-screen flex flex-col justify-center items-center p-4 relative overflow-hidden select-none">
      {/* Animated background orbs */}
      <div className="absolute -top-40 -left-40 w-[500px] h-[500px] rounded-full animate-orb-float pointer-events-none"
        style={{ background: 'radial-gradient(circle, rgba(0,117,255,0.15) 0%, transparent 70%)', filter: 'blur(60px)' }} />
      <div className="absolute -bottom-40 -right-40 w-[500px] h-[500px] rounded-full animate-orb-float-2 pointer-events-none"
        style={{ background: 'radial-gradient(circle, rgba(99,18,232,0.15) 0%, transparent 70%)', filter: 'blur(60px)' }} />
      <div className="absolute top-1/3 right-1/4 w-[300px] h-[300px] rounded-full pointer-events-none"
        style={{ background: 'radial-gradient(circle, rgba(11,215,245,0.08) 0%, transparent 70%)', filter: 'blur(50px)', animation: 'orbFloat 18s ease-in-out infinite reverse' }} />

      {/* Grid pattern overlay */}
      <div className="absolute inset-0 opacity-[0.03] pointer-events-none hero-grid-bg" />

      <Suspense fallback={<div className="text-neutral-400 text-xs animate-pulse">Chargement...</div>}>
        <LoginForm />
      </Suspense>

      {/* Footer */}
      <div className="absolute bottom-6 text-center">
        <p className="text-[10px] text-neutral-600">
          Vectora Digital &copy; {new Date().getFullYear()} — Tous droits reserves
        </p>
      </div>
    </div>
  );
}
