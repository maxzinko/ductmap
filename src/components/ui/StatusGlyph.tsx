import type { RequestStatus, StatusKind } from "@/lib/view";

/** Small status glyphs in the icons' rounded weight: dashed ring / open ring / half ring / check. */
export function StatusGlyph({ kind, className, size = 16 }: { kind: StatusKind; className?: string; size?: number }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
      {kind === "backlog" && (
        <circle cx="8" cy="8" r="5.9" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeDasharray=".9 3.73" transform="rotate(-80 8 8)" />
      )}
      {kind === "planned" && <circle cx="8" cy="8" r="5.9" fill="none" stroke="currentColor" strokeWidth="1.9" />}
      {kind === "progress" && (
        <>
          <circle cx="8" cy="8" r="5.9" fill="none" stroke="currentColor" strokeWidth="1.9" />
          <path d="M8 4.4a3.6 3.6 0 0 1 0 7.2z" fill="currentColor" />
        </>
      )}
      {kind === "done" && (
        <>
          <circle cx="8" cy="8" r="7" fill="currentColor" />
          <path d="M5 8.2 7.1 10.2 11 6.1" fill="none" stroke="var(--fill, #fff)" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
    </svg>
  );
}

/** Request status glyphs: open ring, half ring, check, cross. */
export function RequestGlyph({ status, className, size = 16 }: { status: RequestStatus; className?: string; size?: number }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      width={size}
      height={size}
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {status === "open" && <circle cx="12" cy="12" r="8" />}
      {status === "review" && (
        <>
          <circle cx="12" cy="12" r="8" />
          <path d="M12 7a5 5 0 0 1 0 10z" fill="currentColor" stroke="none" />
        </>
      )}
      {status === "accepted" && <path d="M5 12.5 10 17 19 7.5" />}
      {status === "declined" && <path d="M7 7l10 10M17 7 7 17" />}
    </svg>
  );
}
