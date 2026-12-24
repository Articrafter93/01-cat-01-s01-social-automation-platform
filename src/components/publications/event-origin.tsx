import Link from "next/link";
import type { ExecutionEvent, PublicationTask } from "@/lib/types";
import { formatShortDateTime } from "@/lib/utils";

/** When it happened and to which publication, for the lists that mix several. A template change belongs to none. */
export function EventOrigin({
  event,
  tasks,
}: {
  event: Pick<ExecutionEvent, "taskId" | "createdAt">;
  tasks: Pick<PublicationTask, "id" | "title">[];
}) {
  const task = tasks.find((entry) => entry.id === event.taskId);
  return (
    <p className="mt-2 text-xs leading-5 text-muted-foreground [overflow-wrap:anywhere]">
      <time dateTime={event.createdAt}>{formatShortDateTime(event.createdAt)}</time>
      {task ? (
        <>
          {" · "}
          <Link href={`/publications/${task.id}`} className="font-semibold text-primary underline underline-offset-4">
            {task.title}
          </Link>
        </>
      ) : null}
    </p>
  );
}
