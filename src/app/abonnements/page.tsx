import { redirect } from "next/navigation";
import { getSubscriptionsRedirect } from "@/lib/subscriptionsRedirect";

export default async function AbonnementsPage() {
  redirect(await getSubscriptionsRedirect());
}
