import { Badge } from "@/components/ui/badge";
import { eventOutcome } from "@/lib/labels";
import type { ExecutionEvent } from "@/lib/types";

export function EventStatus({ event }: { event: Pick<ExecutionEvent, "stage" | "status"> }) {
  const { label, tone } = eventOutcome(event);
  return <Badge variant={tone}>{label}</Badge>;
}
