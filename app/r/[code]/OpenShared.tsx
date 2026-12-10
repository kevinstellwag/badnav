"use client";

import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";

/** Even "Route openen…" en dan door naar de app met de route. */
export default function OpenShared({ to, title, found }: { to: string; title: string; found: boolean }) {
  useEffect(() => {
    const id = setTimeout(() => window.location.replace(to), found ? 150 : 1500);
    return () => clearTimeout(id);
  }, [to, found]);
  // Taal pas na het laden bepalen (anders verschilt de servertekst van die in de browser).
  const [nl, setNl] = useState(true);
  useEffect(() => setNl(navigator.language.toLowerCase().startsWith("nl")), []);
  return (
    <main className="grid min-h-dvh place-items-center bg-[#f3f4f1] px-6 text-center text-ink-900 dark:bg-ink-900 dark:text-ink-50">
      <div>
        <Loader2 size={28} className="mx-auto animate-spin text-accent" />
        <p className="mt-4 text-[17px] font-semibold">{found ? (nl ? "Route openen in ViaVia…" : "Opening route in ViaVia…") : nl ? "Deze route bestaat niet (meer)." : "This route no longer exists."}</p>
        {title && <p className="mt-1 text-[14px] text-ink-500">{title}</p>}
      </div>
    </main>
  );
}
