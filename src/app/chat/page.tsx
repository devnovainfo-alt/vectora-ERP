import { redirect } from "next/navigation";

/** Le chat d'équipe a été supprimé : redirection vers le tableau de bord. */
export default function ChatPage() {
  redirect("/dashboard");
}
