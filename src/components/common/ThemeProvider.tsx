"use client";

import React, { createContext, useContext, useEffect, useState } from "react";

export type ThemeCategory = "light" | "dark" | "glass";

export type ThemeName = "light" | "dark" | "glass";

export interface ThemeConfig {
  id: ThemeName;
  name: string;
  subtitle: string;
  description: string;
  category: ThemeCategory;
  mode: "light" | "dark";
  dotColor: string;
  gradient: string;
  badgeColor: string;
  previewBg: string;
  primaryHex: string;
  bgHex: string;
}

export const THEMES: Record<ThemeName, ThemeConfig> = {
  // ==================== 1. THÈME CLAIR VECTORA (PAR DÉFAUT) ====================
  light: {
    id: "light",
    name: "Vectora Clair",
    subtitle: "Palette Officielle Vectora Digital",
    description: "Interface lumineuse et haute précision aux couleurs du logo Vectora Digital : bleu électrique, cyan et violet.",
    category: "light",
    mode: "light",
    dotColor: "bg-[#0066ff]",
    gradient: "from-[#0284c7] via-[#0066ff] to-[#6d28d9]",
    badgeColor: "bg-blue-100 text-[#0052cc] border-blue-200",
    previewBg: "bg-[#f3f6fc]",
    primaryHex: "#0066ff",
    bgHex: "#f3f6fc",
  },

  // ==================== 2. THÈME SOMBRE ====================
  dark: {
    id: "dark",
    name: "Sombre Élégant",
    subtitle: "Mode Nuit Profond",
    description: "Nuit profonde, contrastes sombres feutrés et reposants pour soulager la fatigue visuelle.",
    category: "dark",
    mode: "dark",
    dotColor: "bg-blue-500",
    gradient: "from-blue-600 to-indigo-600",
    badgeColor: "bg-blue-500/20 text-blue-300 border-blue-500/30",
    previewBg: "bg-[#080b11]",
    primaryHex: "#3b82f6",
    bgHex: "#080b11",
  },

  // ==================== 3. GLASSMORPHISM SOFT ====================
  glass: {
    id: "glass",
    name: "Glassmorphism Soft",
    subtitle: "Verre dépoli lumineux",
    description: "Surfaces translucides, flou doux, bordures claires et fond pastel. Style par défaut de l'ERP.",
    category: "glass",
    mode: "light",
    dotColor: "bg-[#4f7cff]",
    gradient: "from-[#8eb0ff] via-[#4f7cff] to-[#8b7cf6]",
    badgeColor: "bg-white/70 text-[#1d3f9a] border-white",
    previewBg: "bg-[#e7eefc]",
    primaryHex: "#4f7cff",
    bgHex: "#e7eefc",
  },
};

interface ThemeContextType {
  theme: ThemeName;
  setTheme: (theme: ThemeName) => void;
  themes: Record<ThemeName, ThemeConfig>;
  isModalOpen: boolean;
  setIsModalOpen: (open: boolean) => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeName>("glass");
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    const migrated = localStorage.getItem("boostera-theme-soft");
    const saved = localStorage.getItem("boostera-theme") as ThemeName | null;
    if (!migrated) {
      localStorage.setItem("boostera-theme-soft", "1");
      applyTheme("glass");
    } else if (saved && THEMES[saved]) {
      applyTheme(saved);
    } else {
      applyTheme("glass");
    }
  }, []);

  const applyTheme = (newTheme: ThemeName) => {
    const config = THEMES[newTheme] || THEMES.light;
    setThemeState(newTheme);
    if (typeof window !== "undefined") {
      localStorage.setItem("boostera-theme", newTheme);
      document.documentElement.setAttribute("data-theme", newTheme);
      document.documentElement.setAttribute("data-theme-mode", config.mode);

      document.documentElement.classList.remove("light", "dark", "glass");
      if (newTheme === "glass") {
        document.documentElement.classList.add("glass", "light");
      } else {
        document.documentElement.classList.add(config.mode);
      }

      if (config.mode === "light") {
        document.documentElement.classList.remove("dark");
        document.documentElement.style.colorScheme = "light";
      } else {
        document.documentElement.classList.add("dark");
        document.documentElement.style.colorScheme = "dark";
      }

      document.cookie = `boostera-theme=${newTheme}; path=/; max-age=31536000; SameSite=Lax`;
      const metaTheme = document.querySelectorAll('meta[name="theme-color"]');
      const nextColor = newTheme === "glass" ? "#e7eefc" : config.mode === "light" ? "#f3f6fc" : "#080b11";
      metaTheme.forEach((el) => el.setAttribute("content", nextColor));
    }
  };

  const setTheme = (newTheme: ThemeName) => {
    applyTheme(newTheme);
  };

  return (
    <ThemeContext.Provider
      value={{
        theme,
        setTheme,
        themes: THEMES,
        isModalOpen,
        setIsModalOpen,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error("useTheme must be used within a ThemeProvider");
  }
  return context;
}
