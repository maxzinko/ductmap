import Link from "next/link";
import { buttonClass } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Deco } from "@/components/ui/Shapes";
import s from "./Site.module.css";

/** The violet call to action at the end of each page: Start free, or self-host. */
export function Cta({ title, lede }: { title: string; lede: string }) {
  return (
    <section className={s.wrap} aria-labelledby="cta-h">
      <div className={s.cta} data-tone="violet" data-morph="">
        <Deco shape={["flower", "clover8"]} className={s.ctaD1} />
        <Deco shape={["cookie9", "cookie12"]} className={s.ctaD2} />
        <div>
          <h2 id="cta-h">{title}</h2>
          <p>{lede}</p>
        </div>
        <div className={s.ctaB}>
          <Link className={buttonClass("filled", "lg")} href="/start">
            Start free
            <Icon name="arrow_forward" className={s.arrow} />
          </Link>
          <Link className={buttonClass("outlined", "lg", s.onFill)} href="/#self-host">
            <Icon name="dns" />
            Self-host it
          </Link>
        </div>
      </div>
    </section>
  );
}
