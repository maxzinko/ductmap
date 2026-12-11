import type { ReactNode } from "react";
import { shapePath } from "@/lib/shapes";
import { Icon } from "@/components/ui/Icon";
import { BrokenPath } from "./BrokenPath";
import s from "./NotFound.module.css";

export { s as notFoundStyles };

/** 4 0 4, where the 0 is a slowly turning cookie with eyes that look around and blink. */
function Big404() {
  return (
    <div className={s.n404} role="img" aria-label="404">
      <span aria-hidden="true">4</span>
      <span className={s.zero} aria-hidden="true">
        <svg viewBox="0 0 100 100">
          <path d={shapePath("cookie12")} />
        </svg>
        <span className={s.eyes}>
          <i />
          <i />
        </span>
      </span>
      <span aria-hidden="true">4</span>
    </div>
  );
}

/** The body of every 404: the number, what happened, the address that missed, and ways back. */
export function NotFoundBody({ lede, actions, onBoard }: { lede: string; actions: ReactNode; onBoard?: boolean }) {
  return (
    <div className={`${s.big} ${onBoard ? s.onBoard : ""}`}>
      <div className={s.in}>
        <Big404 />
        <h1 tabIndex={-1}>This page wandered off</h1>
        <p className={s.lede}>{lede}</p>
        <BrokenPath className={s.path} emptyClassName={s.pathEmpty}>
          <Icon name="link_off" />
        </BrokenPath>
        <div className={s.row}>{actions}</div>
      </div>
    </div>
  );
}
