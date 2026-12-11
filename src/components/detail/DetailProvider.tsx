"use client";

import { createContext, useCallback, useContext, useId, useMemo, useState, type ReactNode } from "react";
import type { DetailData } from "@/lib/view";
import { Dialog } from "../ui/Dialog";
import { ItemDetail } from "./ItemDetail";
import { RequestDetail } from "./RequestDetail";

type Open = { kind: "item" | "request"; id: string };
type Ctx = { openItem: (id: string) => void; openRequest: (id: string) => void; data: DetailData };

const DetailContext = createContext<Ctx | null>(null);

export function useDetail() {
  const ctx = useContext(DetailContext);
  if (!ctx) throw new Error("useDetail() needs a <DetailProvider>");
  return ctx;
}

/**
 * Item and request details open in a dialog over the page, as in prototype 29. The page hands over everything the
 * dialogs show (built on the server, see lib/view.ts), so opening one is instant.
 */
export function DetailProvider({ data, children }: { data: DetailData; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState<Open | null>(null);
  const titleId = useId();
  const close = useCallback(() => setOpen(false), []);
  const closed = useCallback(() => setCurrent(null), []);
  const ctx = useMemo<Ctx>(
    () => ({
      data,
      openItem: (id) => {
        if (!data.items[id]) return;
        setCurrent({ kind: "item", id });
        setOpen(true);
      },
      openRequest: (id) => {
        if (!data.requests[id]) return;
        setCurrent({ kind: "request", id });
        setOpen(true);
      },
    }),
    [data],
  );

  return (
    <DetailContext.Provider value={ctx}>
      {children}
      <Dialog open={open} onClose={close} onClosed={closed} labelledBy={titleId}>
        {current?.kind === "item" && <ItemDetail key={current.id} id={current.id} titleId={titleId} close={close} />}
        {current?.kind === "request" && <RequestDetail key={current.id} id={current.id} titleId={titleId} close={close} />}
      </Dialog>
    </DetailContext.Provider>
  );
}
