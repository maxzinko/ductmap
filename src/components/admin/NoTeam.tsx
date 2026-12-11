import { signOut } from "@/app/sign-in/actions";
import { buttonClass } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Deco, ShapeIcon } from "@/components/ui/Shapes";
import s from "./NoTeam.module.css";

/** Signed in, but not a member of any board here (removed from the team, or the board was deleted). */
export function NoTeam({ email }: { email: string }) {
  return (
    <div className={s.page}>
      <section className={s.lone} data-tone="violet" data-morph="">
        <Deco shape={["cookie9", "flower"]} className={s.loneDeco} />
        <span className={s.shp} aria-hidden="true">
          <ShapeIcon shape={["cookie7", "cookie9"]} />
          <Icon name="group_off" fill />
        </span>
        <h1 tabIndex={-1}>You’re not on a team here</h1>
        <p>
          You’re signed in as <b>{email}</b>, but that account isn’t on any board on this server. Ask the owner to invite you, or sign in
          with another address.
        </p>
        <form action={signOut} className={s.loneActs}>
          <button type="submit" className={buttonClass("filled")}>
            <Icon name="logout" />
            Sign out
          </button>
        </form>
      </section>
    </div>
  );
}
