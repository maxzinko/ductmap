"use client";

import { signOut } from "@/app/sign-in/actions";
import { Menu, MenuItem, MenuSeparator } from "../ui/Menu";
import { Avatar } from "./Avatar";
import s from "./Shell.module.css";

/**
 * The avatar in the top bar and its menu: who you are and your role, Server health for the owner of a self-hosted
 * instance, Sign out.
 */
export function AccountMenu({
  name,
  email,
  image,
  role,
  health,
}: {
  name: string;
  email: string;
  image?: string | null;
  role: string | null;
  /** Show the Server health link (the owner of a self-hosted instance). */
  health?: boolean;
}) {
  const display = name || email;
  return (
    <Menu
      label="Account"
      trigger={(p) => (
        <button {...p} type="button" className={`${s.meBtn} sl`} aria-label={`Account: ${display}`}>
          <Avatar name={display} image={image} size={32} />
        </button>
      )}
    >
      <div className={s.menuHead}>
        <Avatar name={display} image={image} size={40} />
        <div>
          <b>{display}</b>
          {name && <small>{email}</small>}
          {role && <span className={s.role}>{role}</span>}
        </div>
      </div>
      <MenuSeparator />
      {health && (
        <>
          <MenuItem icon="monitor_heart" tone="violet" href="/admin/health">
            Server health
          </MenuItem>
          <MenuSeparator />
        </>
      )}
      <form action={signOut}>
        <MenuItem icon="logout" tone="violet" type="submit">
          Sign out
        </MenuItem>
      </form>
    </Menu>
  );
}
