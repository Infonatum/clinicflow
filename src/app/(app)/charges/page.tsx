import { redirect } from "next/navigation";

/** Outstanding balances now live on the Overview page; keep old links working. */
export default function ChargesPage() {
  redirect("/dashboard#outstanding");
}
