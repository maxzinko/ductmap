"use client";

import { useState } from "react";
import Link from "next/link";
import type { Check } from "@/lib/server/checks";
import { iconButtonClass } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { bitsStyles as bs } from "./bits";
import { HealthPanel, type HealthInfo } from "./HealthPanel";
import s from "./Health.module.css";

/** /admin/health: the Instance health dialog's content as a card in the admin shell (the layout has the bar and ripples). */
export function HealthScreen({
  info,
  checks: initial,
  checkedAt: at0,
  recheck,
}: {
  info: HealthInfo;
  checks: Check[];
  checkedAt: number;
  recheck: () => Promise<{ ok: true; checks: Check[]; at: number } | { ok: false; error: string }>;
}) {
  const [checks, setChecks] = useState(initial);
  const [checkedAt, setCheckedAt] = useState(at0);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");

  return (
    <div className={`${bs.scope} ${s.page}`}>
      <section className={s.card} aria-labelledby="healthTitle">
        <HealthPanel
          info={info}
          checks={checks}
          checking={checking}
          checkedAt={checkedAt}
          headingLevel={1}
          titleId="healthTitle"
          onRecheck={async () => {
            setChecking(true);
            setError("");
            const r = await recheck();
            setChecking(false);
            if (!r.ok) return setError(r.error);
            setChecks(r.checks);
            setCheckedAt(r.at);
          }}
          end={
            <Link className={iconButtonClass()} href="/admin/requests" aria-label="Back to the admin" title="Back to the admin">
              <Icon name="close" />
            </Link>
          }
        />
        {error && (
          <p className={s.error} role="alert">
            {error}
          </p>
        )}
      </section>
    </div>
  );
}
