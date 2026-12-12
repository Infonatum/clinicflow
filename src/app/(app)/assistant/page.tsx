import { getTranslations } from "next-intl/server";
import { AssistantChat } from "@/components/AssistantChat";
import { PageHeader } from "@/components/ui";

export default async function AssistantPage() {
  const t = await getTranslations("assistant");
  return (
    <>
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      <AssistantChat />
    </>
  );
}
