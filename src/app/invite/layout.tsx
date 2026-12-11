import { AuthShell } from "@/components/auth/AuthShell";
import { Ripples } from "@/components/ui/Ripples";
import { brandCss, DEFAULT_BRAND } from "@/lib/palette";

/** Team invites share the sign-in screens' frame (prototypes/38-auth.html#invite), in Ductmap's own colours. */
export default function InviteLayout({ children }: LayoutProps<"/invite">) {
  return (
    <>
      <style>{brandCss(DEFAULT_BRAND)}</style>
      <AuthShell>{children}</AuthShell>
      <Ripples />
    </>
  );
}
