import { Suspense, type ReactNode } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { AccountMenu } from "@/components/admin/AccountMenu";
import { AdminTabs, AdminTabsStatic } from "@/components/admin/AdminTabs";
import { BoardPin } from "@/components/admin/BoardPin";
import { BoardSwitcher, type BoardOption } from "@/components/admin/BoardSwitcher";
import { NoTeam } from "@/components/admin/NoTeam";
import { AdminNotices } from "@/components/admin/Notices";
import s from "@/components/admin/Shell.module.css";
import { ThemeToggle } from "@/components/board/ThemeToggle";
import { TopBar } from "@/components/board/TopBar";
import { DuctLockup } from "@/components/brand/DuctMark";
import { Badge } from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";
import { ConfirmProvider } from "@/components/ui/ConfirmDialog";
import { Icon } from "@/components/ui/Icon";
import { Ripples } from "@/components/ui/Ripples";
import { SnackbarProvider } from "@/components/ui/Snackbar";
import { boardInitial, publicHost } from "@/lib/board-switch";
import { brandCss, brandTokens, DEFAULT_BRAND } from "@/lib/palette";
import { inboxCount, publicUrl } from "@/lib/server/admin";
import { appUrl, mode } from "@/lib/server/instance";
import { runsInstance } from "@/lib/server/setup";
import { adminFrame } from "./context";

export const metadata: Metadata = { title: { template: "%s · Ductmap admin", default: "Ductmap admin" } };

const ROLE_LABEL = { owner: "Owner", admin: "Admin", editor: "Editor" } as const;

/**
 * The admin's frame (prototype 30's shell, shared by 32, 33, 34) in Ductmap's colours: the top app bar (Ductmap,
 * the board you're on and its switcher, the section tabs, its public page, the theme, your account), the content
 * area, and the snackbar and confirm dialog every screen uses (useSnackbar, useConfirm).
 *
 * The tabs and the theme switch are static, so they're in the first paint; everything that depends on who is
 * signed in streams into its own spot. The content waits for the session check: signed out goes to sign-in, on no
 * team shows the no-team screen. Every part reads the same per-request `adminFrame()`.
 */
export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <>
      <style>{brandCss(DEFAULT_BRAND)}</style>
      <SnackbarProvider>
        <ConfirmProvider>
          <TopBar>
            <div className={s.in}>
              <div className={s.lead}>
                <Link className={s.brand} href="/admin/requests">
                  <DuctLockup size={28} />
                  <span className="sr"> admin</span>
                </Link>
                <Suspense>
                  <BoardSwitch />
                </Suspense>
              </div>
              <Suspense fallback={<AdminTabsStatic />}>
                <AdminTabs
                  badge={
                    <Suspense>
                      <RequestsBadge />
                    </Suspense>
                  }
                />
              </Suspense>
              <div className={s.actions}>
                <Suspense fallback={<PublicLink hold />}>
                  <PublicPage />
                </Suspense>
                <ThemeToggle />
                <Suspense fallback={<span className={s.meHold} />}>
                  <Account />
                </Suspense>
              </div>
            </div>
          </TopBar>
          <main className={s.main}>
            <Suspense>
              <Gate>{children}</Gate>
            </Suspense>
          </main>
        </ConfirmProvider>
      </SnackbarProvider>
      <Ripples />
    </>
  );
}

/**
 * The page, or the no-team screen. Without a team the page still renders, hidden, so pages can rely on it rendering
 * (instant-navigation checks do): a page that finds `adminScope()` null should render nothing, not call notFound().
 */
async function Gate({ children }: { children: ReactNode }) {
  const { user, scope } = await adminFrame();
  if (scope) {
    return (
      <>
        <AdminNotices scope={scope} />
        <BoardPin id={scope.board.id}>{children}</BoardPin>
      </>
    );
  }
  return (
    <>
      <NoTeam email={user.email} />
      <div hidden>
        <BoardPin id="">{children}</BoardPin>
      </div>
    </>
  );
}

/**
 * The board you're on. In the cloud, or for someone on several boards, it opens "Your boards" to move between them
 * (and, in the cloud, make a new one). On a self-hosted instance with one board it's just the name.
 */
async function BoardSwitch() {
  const { scope } = await adminFrame();
  if (!scope) return null;
  const cloud = mode() === "cloud";
  if (!cloud && scope.boards.length < 2) return <span className={s.boardName}>{scope.board.name}</span>;
  const app = appUrl();
  const boards: BoardOption[] = scope.boards.map(({ board, role }) => {
    const { light, dark } = brandTokens(board.brandColor);
    return {
      id: board.id,
      name: board.name,
      host: publicHost(publicUrl(board), app),
      role: ROLE_LABEL[role],
      logoUrl: board.logoUrl,
      initial: boardInitial(board.name),
      tile: { light: [light["pri-c"], light["on-pri-c"]], dark: [dark["pri-c"], dark["on-pri-c"]] },
    };
  });
  return (
    <>
      <span className={s.sep} aria-hidden="true" />
      <BoardSwitcher boards={boards} currentId={scope.board.id} newBoard={cloud} />
    </>
  );
}

async function RequestsBadge() {
  const { scope } = await adminFrame();
  const n = scope ? await inboxCount(scope.board.id) : 0;
  return n > 0 && <Badge count={n} label="new" />;
}

async function PublicPage() {
  const { scope } = await adminFrame();
  return scope && <PublicLink href={publicUrl(scope.board)} />;
}

function PublicLink({ href, hold }: { href?: string; hold?: boolean }) {
  const inside = (
    <>
      <Icon name="open_in_new" />
      <span className={s.pubLabel}>View public page</span>
    </>
  );
  // While the session loads, an invisible stand-in keeps the theme switch and avatar from shifting.
  if (hold) return <span className={buttonClass("outlined", "md", `${s.pub} ${s.pubHold}`)} aria-hidden="true">{inside}</span>;
  return (
    <a className={buttonClass("outlined", "md", s.pub)} href={href} target="_blank" rel="noopener" title="View public page">
      {inside}
      <span className="sr"> (opens in a new tab)</span>
    </a>
  );
}

async function Account() {
  const { user, scope } = await adminFrame();
  return (
    <AccountMenu
      name={user.name}
      email={user.email}
      image={user.image}
      role={scope ? ROLE_LABEL[scope.role] : null}
      health={await runsInstance(user.id)}
    />
  );
}
