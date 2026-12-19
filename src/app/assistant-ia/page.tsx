import { redirect } from "next/navigation";

/** L'assistant IA a été supprimé : redirection vers le tableau de bord. */
export default function AssistantIaPage() {
  redirect("/dashboard");
}
