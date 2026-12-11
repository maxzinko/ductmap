import type { ReactNode } from "react";
import s from "./Site.module.css";
import g from "./Legal.module.css";

export type LegalSection = { id: string; title: string; body: ReactNode };

/**
 * A long-form page of Ductmap's own site (privacy, terms): title, last-updated date and a short lede, a table of
 * contents that stays beside the text on wide screens, then the sections at a comfortable reading width.
 */
export function LegalPage({ title, updated, lede, sections }: { title: string; updated: { iso: string; label: string }; lede: ReactNode; sections: LegalSection[] }) {
  return (
    <div className={`${s.wrap} ${g.page}`}>
      <header className={g.head}>
        <span className={s.eyebrow}>Legal</span>
        <h1 id="legal-h">{title}</h1>
        <p className={g.updated}>
          Last updated <time dateTime={updated.iso}>{updated.label}</time>
        </p>
        <p className={g.lede}>{lede}</p>
      </header>
      <div className={g.grid}>
        <nav className={g.toc} aria-labelledby="toc-h">
          <h2 id="toc-h">On this page</h2>
          <ol>
            {sections.map((x) => (
              <li key={x.id}>
                <a href={`#${x.id}`}>{x.title}</a>
              </li>
            ))}
          </ol>
        </nav>
        <article className={g.prose} aria-labelledby="legal-h">
          {sections.map((x) => (
            <section key={x.id} id={x.id} aria-labelledby={`${x.id}-h`}>
              <h2 id={`${x.id}-h`}>{x.title}</h2>
              {x.body}
            </section>
          ))}
        </article>
      </div>
    </div>
  );
}

/** A small table inside the prose (the cookies). Scrolls sideways on its own if a phone is too narrow. */
export function LegalTable({ caption, head, rows }: { caption: string; head: string[]; rows: ReactNode[][] }) {
  return (
    <div className={g.tableWrap}>
      <table className={g.table}>
        <caption className="sr">{caption}</caption>
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, k) => (
            <tr key={k}>
              {r.map((c, i) =>
                i === 0 ? (
                  <th key={i} scope="row">
                    {c}
                  </th>
                ) : (
                  <td key={i}>{c}</td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
