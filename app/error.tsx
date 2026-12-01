"use client";

import { useEffect } from "react";
import { PageHead } from "../components/Ui";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Unhandled error:", error);
  }, [error]);

  return (
    <div className="pb-12" role="alert">
      <PageHead
        title="Qualcosa è andato storto"
        lead="Errore imprevisto. L'ho registrato in automatico."
        action={<button type="button" onClick={reset} className="act-primary">Riprova</button>}
      />
    </div>
  );
}
