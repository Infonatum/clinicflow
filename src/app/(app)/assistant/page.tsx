import { redirect } from "next/navigation";

/** The assistant now lives in the floating "Ask AI" drawer; keep old links working. */
export default function AssistantPage() {
  redirect("/dashboard#ask-ai");
}
