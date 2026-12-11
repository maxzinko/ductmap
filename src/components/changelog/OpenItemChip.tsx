"use client";

import type { StatusView } from "@/lib/view";
import { useDetail } from "../detail/DetailProvider";
import { StatusChipButton } from "../ui/Chips";

/** A shipped roadmap item linked from a release; opens its detail. */
export function OpenItemChip({ id, title, status }: { id: string; title: string; status: StatusView }) {
  const { openItem } = useDetail();
  return <StatusChipButton status={status} label={title} arrow="arrow_forward" onClick={() => openItem(id)} />;
}
