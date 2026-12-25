import Link from "next/link";
import { AppShell } from "@/components/layout/AppShell";

export function UnavailableModule({
  title,
  message,
  href,
  hrefLabel,
}: {
  title: string;
  message: string;
  href: string;
  hrefLabel: string;
}) {
  return (
    <AppShell>
      <div className="max-w-xl mx-auto mt-10 rounded-2xl border border-neutral-800 bg-neutral-900/70 p-6 space-y-3">
        <h1 className="text-xl font-bold text-neutral-100">{title}</h1>
        <p className="text-sm text-neutral-400 leading-relaxed">{message}</p>
        <Link
          href={href}
          className="inline-flex items-center px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold"
        >
          {hrefLabel}
        </Link>
      </div>
    </AppShell>
  );
}
