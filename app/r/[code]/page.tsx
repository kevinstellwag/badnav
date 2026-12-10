import type { Metadata } from "next";
import OpenShared from "./OpenShared";
import { loadShared } from "./load";

/**
 * Korte deellink: laat in WhatsApp/iMessage een mooie voorvertoning zien (titel, samenvatting,
 * kaartje) en opent daarna de route in ViaVia.
 */

type Props = { params: Promise<{ code: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { code } = await params;
  const r = await loadShared(code);
  const title = r?.title ? `${r.title} · ViaVia` : "Route in ViaVia";
  const description = r?.summary || "Open deze route in ViaVia: de mooiste weg, met fijne plekken onderweg.";
  return {
    title,
    description,
    openGraph: { title, description, type: "website", siteName: "ViaVia" },
    twitter: { card: "summary_large_image", title, description },
    robots: { index: false },
  };
}

export default async function SharedRoutePage({ params }: Props) {
  const { code } = await params;
  const r = await loadShared(code);
  return <OpenShared to={r ? `/?${r.params}` : "/"} title={r?.title ?? ""} found={Boolean(r)} />;
}
