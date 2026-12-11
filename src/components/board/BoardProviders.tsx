"use client";

import type { ReactNode } from "react";
import type { BoardSettingsView } from "@/lib/view";
import { SnackbarProvider } from "../ui/Snackbar";
import { VisitorProvider } from "../visitor/VisitorProvider";
import { SubmitProvider } from "./Submit";
import styles from "./Footer.module.css";

/**
 * What every public board page shares on the client: the snackbar, the visitor (votes, the email ask) and the
 * "Suggest a feature" dialog. Used by the board's layout, its 404 and the visitor's email pages (/v/…).
 */
export function BoardProviders({
  boardName,
  settings,
  children,
}: {
  boardName: string;
  settings: Pick<BoardSettingsView, "suggestDuplicates" | "showVotes">;
  children: ReactNode;
}) {
  return (
    <SnackbarProvider className={styles.snack}>
      <VisitorProvider boardName={boardName}>
        <SubmitProvider boardName={boardName} suggestDuplicates={settings.suggestDuplicates} showVotes={settings.showVotes}>
          {children}
        </SubmitProvider>
      </VisitorProvider>
    </SnackbarProvider>
  );
}
