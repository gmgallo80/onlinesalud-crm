import { redirect } from "next/navigation";

/** The CRM has no public site: the root goes to the panel (login if needed). */
export default function HomePage() {
  redirect("/admin");
}
