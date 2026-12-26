import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { DisplayScaleSettings } from "@/components/settings/DisplayScaleSettings";

export default async function DisplaySettingsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  return (
    <div className="max-w-3xl space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-neutral-100">Affichage</h1>
        <p className="text-sm text-neutral-400 mt-1">Personnalisez l&apos;affichage de tout l&apos;ERP.</p>
      </div>
      <DisplayScaleSettings />
    </div>
  );
}
