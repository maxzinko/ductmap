"use client";

import { useState, useTransition } from "react";
import { emailVerifyLink } from "@/app/admin/actions";
import { Button } from "@/components/ui/Button";
import { useSnackbar } from "@/components/ui/Snackbar";

/** "Email me a link" on the verify notice: a sign-in email to the person's own address; opening it confirms it. */
export function VerifyButton() {
  const [busy, start] = useTransition();
  const [sent, setSent] = useState(false);
  const snack = useSnackbar();
  return (
    <Button
      variant="tonal"
      disabled={busy || sent}
      aria-busy={busy || undefined}
      onClick={() =>
        start(async () => {
          const r = await emailVerifyLink();
          if (!r.ok) return snack.show({ message: r.error });
          setSent(true);
          snack.show({ message: "Sent. Open the link in the email to confirm it." });
        })
      }
    >
      {sent ? "Email sent" : "Email me a link"}
    </Button>
  );
}
