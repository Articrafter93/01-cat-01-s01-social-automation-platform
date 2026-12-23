import type { ExecutionEvent } from "@/lib/types";
import { getSupabaseServerClient, hasSupabaseServerConfig } from "@/lib/supabase/server";
import { getVisitorId } from "@/server/demo/visitor";
import { computeDashboardMetrics } from "@/server/repositories/demo-seed";
import { getDemoDashboardData, listDemoExecutions } from "@/server/repositories/demo-store";

type ExecutionEventRow = {
  id: string;
  task_id: string;
  stage: string;
  status: "ok" | "needs_approval" | "retryable_error" | "fatal_error" | "skipped";
  message: string;
  created_at: string;
  latency_ms: number;
  estimated_cost_usd: number;
};

type TaskStatusRow = {
  status: "draft" | "processing" | "needs_approval" | "approved" | "publishing" | "partially_published" | "published" | "failed";
};

function assertNoError(error: { message: string } | null) {
  if (error) {
    throw new Error(error.message);
  }
}

export async function listExecutions(): Promise<ExecutionEvent[]> {
  if (!hasSupabaseServerConfig()) {
    return listDemoExecutions(await getVisitorId());
  }

  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase.from("execution_events").select("*").order("created_at", { ascending: false });
  assertNoError(error);

  return ((data as ExecutionEventRow[]) ?? []).map((event) => ({
    id: event.id,
    taskId: event.task_id,
    stage: event.stage,
    status: event.status,
    message: event.message,
    createdAt: event.created_at,
    latencyMs: event.latency_ms,
    estimatedCostUsd: event.estimated_cost_usd,
  }));
}

export async function getDashboardData() {
  if (!hasSupabaseServerConfig()) {
    return getDemoDashboardData(await getVisitorId());
  }

  const supabase = getSupabaseServerClient();
  const [{ data: tasks, error: taskError }, { data: recentEvents, error: eventError }] = await Promise.all([
    supabase.from("publication_tasks").select("status"),
    supabase.from("execution_events").select("*").order("created_at", { ascending: false }).limit(6),
  ]);

  assertNoError(taskError);
  assertNoError(eventError);

  return {
    metrics: computeDashboardMetrics((tasks as TaskStatusRow[]) ?? []),
    recentEvents: ((recentEvents as ExecutionEventRow[]) ?? []).map((event) => ({
      id: event.id,
      taskId: event.task_id,
      stage: event.stage,
      status: event.status,
      message: event.message,
      createdAt: event.created_at,
      latencyMs: event.latency_ms,
      estimatedCostUsd: event.estimated_cost_usd,
    })),
  };
}


