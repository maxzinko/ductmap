import type { ReactNode } from "react";
import s from "./AdminPage.module.css";

export { s as adminPageStyles };

/**
 * The frame for an admin screen's content: the page column (max width, gutters, room at the bottom for the
 * snackbar), and a head with the title, an optional lede and an optional toolbar.
 *
 *   <AdminPage
 *     title="Requests"
 *     lede={<><b>15</b> new requests, <b>173</b> people waiting to hear back.</>}
 *     toolbar={<Segmented … />}
 *     quietTitle
 *   >
 *     …the screen…
 *   </AdminPage>
 *
 * On phones the head stacks and the toolbar goes full width. `quietTitle` hides the h1 visually on phones (the
 * selected tab already says it), as 30 and 32 do. Works in server and client components.
 */
export function AdminPage({
  title,
  lede,
  toolbar,
  quietTitle,
  className,
  headClassName,
  children,
}: {
  title: ReactNode;
  lede?: ReactNode;
  toolbar?: ReactNode;
  quietTitle?: boolean;
  /** Extra class on the page column. */
  className?: string;
  /** Extra class on the head, e.g. to line it up with a two-column layout below. */
  headClassName?: string;
  children?: ReactNode;
}) {
  return (
    <div className={className ? `${s.page} ${className}` : s.page}>
      <header className={[s.head, quietTitle && s.quiet, headClassName].filter(Boolean).join(" ")}>
        <div className={s.titles}>
          <h1 tabIndex={-1}>{title}</h1>
          {lede && <p className={s.lede}>{lede}</p>}
        </div>
        {toolbar && <div className={s.tools}>{toolbar}</div>}
      </header>
      {children}
    </div>
  );
}
