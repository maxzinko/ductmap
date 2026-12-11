import { AuthShell } from "@/components/auth/AuthShell";
import { Ripples } from "@/components/ui/Ripples";
import { brandCss, DEFAULT_BRAND } from "@/lib/palette";

/** The sign-in screens share one frame (prototypes/38-auth.html, Split layout) in Ductmap's own colours. */
export default function SignInLayout({ children }: LayoutProps<"/sign-in">) {
  return (
    <>
      <style>{brandCss(DEFAULT_BRAND)}</style>
      <AuthShell>{children}</AuthShell>
      <Ripples />
    </>
  );
}
