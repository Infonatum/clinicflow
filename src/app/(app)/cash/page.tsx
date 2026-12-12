import { redirect } from "next/navigation";

/** Recording transactions now happens on the Overview; keep old links working. */
export default function CashPage() {
  redirect("/dashboard");
}
