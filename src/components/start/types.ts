import type { Draft } from "@/lib/signup";
import type { Tone } from "@/lib/view";

/** What /start hands the onboarding flow. No secrets. */
export type StartData = {
  /** The draft being built, or null before the first save. */
  draftId: string | null;
  draft: Draft;
  /** Boards live at <slug>.<rootDomain>. */
  rootDomain: string;
  /** Signed in already (a second board, or back after a sign-in). */
  user: { name: string; email: string; boards: number } | null;
  methods: { github: boolean; google: boolean };
  /** With billing on, the new board's trial: its length, and whether the founding price is offered. Null otherwise. */
  trial: { days: number; founding: boolean } | null;
  linkMinutes: number;
  /** The draft was started in another browser (it came from a link), so "Put it live" warns before it's pressed. */
  elsewhere: boolean;
  /** A sentence about what went wrong when finishing, and the step it's about. */
  notice: { text: string; step: "website" | "link" | "account" | null } | null;
  /** Set once the board is made: the live step. */
  live: {
    name: string;
    url: string;
    host: string;
    requestsUrl: string;
    sections: Draft["sections"];
    statuses: { kind: "backlog" | "planned" | "progress" | "done"; label: string; color: Tone; hidden: boolean }[];
  } | null;
};
