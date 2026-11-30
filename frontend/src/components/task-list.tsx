"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { api, type Task } from "@/lib/api";
import { catalogVariableKeys } from "@/lib/datasets";
import { useVariableCatalog } from "@/lib/use-variable-catalog";
import { OUTPUT_LEVEL_INFO, WINDOW_INFO, isOutputLevel } from "@/lib/output-level";
import { StatusBadge } from "@/components/status-badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Plus,
  Eye,
  Settings2,
  AlertCircle,
  Activity,
  Inbox,
  Trash2,
  Pencil,
} from "lucide-react";
import { cn } from "@/lib/utils";

function formatDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function ActionButton({ task }: { task: Task }) {
  switch (task.status) {
    case "finished":
      return (
        <Link
          href={`/dashboard/task/${task.id}/results`}
          className={cn(buttonVariants({ variant: "outline", size: "sm" }), "gap-1.5")}
        >
          <Eye className="size-3.5" />
          View Results
        </Link>
      );
    case "queued":
    case "running":
      return (
        <Link
          href={`/dashboard/task/${task.id}`}
          className={cn(buttonVariants({ variant: "outline", size: "sm" }), "gap-1.5")}
        >
          <Activity className="size-3.5" />
          View Progress
        </Link>
      );
    case "error":
      return (
        <Link
          href={`/dashboard/task/${task.id}`}
          className={cn(buttonVariants({ variant: "destructive", size: "sm" }), "gap-1.5")}
        >
          <AlertCircle className="size-3.5" />
          View Error
        </Link>
      );
    case "not_started":
    default:
      return (
        <Link
          href={`/dashboard/task/${task.id}`}
          className={cn(buttonVariants({ variant: "outline", size: "sm" }), "gap-1.5")}
        >
          <Settings2 className="size-3.5" />
          Open
        </Link>
      );
  }
}

export function TaskList() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Task | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | Task["status"]>("all");
  const [renaming, setRenaming] = useState<Task | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [renameBusy, setRenameBusy] = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);
  const [cleaningStale, setCleaningStale] = useState(false);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const { catalog } = useVariableCatalog();

  function variableLabel(key: string): string {
    return catalog?.variables[key]?.label ?? key;
  }

  /** Registered datasets the task links, when the server reports them. */
  function datasetCount(task: Task): number {
    return Array.isArray(task.custom_datasets) ? task.custom_datasets.length : 0;
  }

  async function handleRename() {
    if (!renaming) return;
    const name = renameValue.trim();
    if (!name) {
      setRenameError("Task name is required");
      return;
    }
    setRenameBusy(true);
    setRenameError(null);
    try {
      const updated = await api.renameTask(renaming.id, name);
      setTasks((prev) =>
        prev.map((t) =>
          t.id === renaming.id ? { ...t, task_name: updated.task_name } : t,
        ),
      );
      setRenaming(null);
    } catch (err) {
      setRenameError(
        err instanceof Error ? err.message : "Failed to rename task",
      );
    } finally {
      setRenameBusy(false);
    }
  }

  async function handleDelete(task: Task) {
    setDeletingId(task.id);
    setDeleteError(null);
    try {
      await api.deleteTask(task.id);
      setTasks((prev) => prev.filter((t) => t.id !== task.id));
      setConfirmDelete(null);
    } catch (err) {
      setDeleteError(
        err instanceof Error ? err.message : "Failed to delete task"
      );
    } finally {
      setDeletingId(null);
    }
  }

  async function handleCleanStale() {
    setCleaningStale(true);
    setDeleteError(null);
    try {
      await api.deleteStaleTasks();
      setTasks(await api.listTasks());
    } catch (err) {
      setDeleteError(
        err instanceof Error ? err.message : "Failed to clean up stale tasks",
      );
    } finally {
      setCleaningStale(false);
    }
  }

  useEffect(() => {
    let cancelled = false;

    async function fetchTasks() {
      try {
        const data = await api.listTasks();
        if (!cancelled) {
          setTasks(data);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load tasks");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    fetchTasks();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    // Poll while anything is in flight — queued tasks need polling too so the
    // dashboard reflects promotion to "running" without a manual refresh.
    // #7: don't poll while the tab is hidden; refetch immediately on return.
    const anyActive = tasks.some(
      (t) => t.status === "running" || t.status === "queued",
    );

    const refresh = async () => {
      try {
        setTasks(await api.listTasks());
      } catch {
        // swallow polling errors; the next tick will retry
      }
    };
    const startPolling = () => {
      if (intervalRef.current) return;
      intervalRef.current = setInterval(refresh, 5000);
    };
    const stopPolling = () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    };

    if (!anyActive) {
      stopPolling();
      return;
    }

    const onVisibility = () => {
      if (document.hidden) {
        stopPolling();
      } else {
        refresh(); // immediate catch-up on return
        startPolling();
      }
    };

    if (!document.hidden) startPolling();
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      stopPolling();
    };
  }, [tasks]);

  if (loading) {
    return (
      <div className="space-y-6">
        <Header />
        <Card className="p-0">
          <div className="flex items-center justify-center py-20">
            <div className="flex flex-col items-center gap-3">
              <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
              <p className="text-sm text-muted-foreground">Loading tasks...</p>
            </div>
          </div>
        </Card>
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-6">
        <Header />
        <Card className="p-0">
          <div className="flex items-center justify-center py-20">
            <div className="flex flex-col items-center gap-3 text-center">
              <AlertCircle className="size-10 text-destructive" />
              <p className="text-sm text-muted-foreground">{error}</p>
              <Button
                variant="outline"
                size="sm"
                onClick={() => window.location.reload()}
              >
                Retry
              </Button>
            </div>
          </div>
        </Card>
      </div>
    );
  }

  if (tasks.length === 0) {
    return (
      <div className="space-y-6">
        <Header />
        <Card className="p-0">
          <div className="flex items-center justify-center py-20">
            <div className="flex flex-col items-center gap-4 text-center">
              <div className="flex size-14 items-center justify-center rounded-full bg-muted">
                <Inbox className="size-7 text-muted-foreground" />
              </div>
              <div>
                <p className="font-medium text-foreground">No tasks yet</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Create your first task to get started.
                </p>
              </div>
              <Link
                href="/dashboard/task/new"
                className={cn(buttonVariants({ size: "sm" }), "gap-1.5")}
              >
                <Plus className="size-4" />
                New Task
              </Link>
            </div>
          </div>
        </Card>
      </div>
    );
  }

  const visibleTasks = tasks
    .filter((t) => statusFilter === "all" || t.status === statusFilter)
    .filter((t) =>
      t.task_name.toLowerCase().includes(query.trim().toLowerCase()),
    )
    .sort(
      (a, b) =>
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
    );

  const staleCount = tasks.filter((t) => t.stale).length;

  return (
    <div className="space-y-6">
      <Header />

      {/* Search + status filter */}
      <div className="flex flex-wrap items-center gap-3">
        <Input
          placeholder="Search tasks by name…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="max-w-xs"
        />
        <select
          value={statusFilter}
          onChange={(e) =>
            setStatusFilter(e.target.value as "all" | Task["status"])
          }
          className="rounded-md border bg-background px-2 py-1.5 text-sm"
        >
          <option value="all">All statuses</option>
          <option value="queued">Queued</option>
          <option value="running">Running</option>
          <option value="finished">Finished</option>
          <option value="error">Error</option>
          <option value="not_started">Not started</option>
          <option value="cancelled">Cancelled</option>
        </select>
        <span className="text-xs text-muted-foreground tabular-nums">
          {visibleTasks.length} of {tasks.length}
        </span>
        {staleCount > 0 && (
          <Button
            variant="outline"
            size="sm"
            onClick={handleCleanStale}
            disabled={cleaningStale}
            className="ml-auto gap-1.5 text-amber-600 hover:text-amber-700 dark:text-amber-400"
          >
            <Trash2 className="size-3.5" />
            {cleaningStale ? "Cleaning…" : `Clean up ${staleCount} stale`}
          </Button>
        )}
      </div>

      <Card className="overflow-hidden p-0">
        {visibleTasks.length === 0 ? (
          <div className="py-16 text-center text-sm text-muted-foreground">
            No tasks match your search or filter.
          </div>
        ) : (
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-[22%] pl-6">Task Name</TableHead>
              <TableHead className="w-[25%]">Variables</TableHead>
              <TableHead className="w-[15%]">Created</TableHead>
              <TableHead className="w-[20%]">Status</TableHead>
              <TableHead className="w-[18%] text-right pr-6">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visibleTasks.map((task) => (
              <TableRow
                key={task.id}
                className="group transition-colors hover:bg-muted/40"
              >
                <TableCell className="pl-6">
                  <span className="font-medium text-foreground">
                    {task.task_name}
                  </span>
                </TableCell>
                <TableCell>
                  {catalogVariableKeys(task).length + datasetCount(task) > 0 ? (
                    <div className="flex flex-wrap gap-1">
                      {catalogVariableKeys(task).map((v) => (
                        <Chip key={v} className="text-[10px]">
                          {variableLabel(v)}
                        </Chip>
                      ))}
                      {datasetCount(task) > 0 && (
                        <Chip variant="outline" className="text-[10px]">
                          {datasetCount(task)} own dataset{datasetCount(task) === 1 ? "" : "s"}
                        </Chip>
                      )}
                    </div>
                  ) : (
                    <span className="text-xs text-muted-foreground italic">
                      not configured
                    </span>
                  )}
                  {isOutputLevel(task.output_level) && (
                    <div className="mt-1 text-[10px] text-muted-foreground">
                      {task.windows_summary
                        ? WINDOW_INFO.short
                        : OUTPUT_LEVEL_INFO[task.output_level].short}
                    </div>
                  )}
                </TableCell>
                <TableCell className="text-muted-foreground">
                  {formatDate(task.created_at)}
                </TableCell>
                <TableCell>
                  <div className="flex flex-col gap-2">
                    <StatusBadge
                      status={task.status}
                      progress={task.progress}
                    />
                    {task.status === "running" && task.progress != null && (
                      <Progress
                        value={task.progress * 100}
                        className="w-32"
                      />
                    )}
                    {task.status === "queued" && task.queue_position != null && (
                      <span className="text-xs text-muted-foreground">
                        #{task.queue_position} in queue
                      </span>
                    )}
                    {task.stale && (
                      <span className="inline-flex items-center gap-1 text-xs text-amber-600 dark:text-amber-400">
                        <AlertCircle className="size-3" /> Stale — never started
                      </span>
                    )}
                  </div>
                </TableCell>
                <TableCell className="text-right pr-6">
                  <div className="inline-flex items-center gap-1.5">
                    <ActionButton task={task} />
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setRenameError(null);
                        setRenameValue(task.task_name);
                        setRenaming(task);
                      }}
                      title="Rename task"
                      className="text-muted-foreground hover:text-foreground"
                    >
                      <Pencil className="size-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setDeleteError(null);
                        setConfirmDelete(task);
                      }}
                      title="Delete task"
                      className="text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        )}
      </Card>

      <Dialog
        open={confirmDelete !== null}
        onOpenChange={(open) => {
          if (!open) {
            setConfirmDelete(null);
            setDeleteError(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete task</DialogTitle>
            <DialogDescription>
              {confirmDelete?.status === "running" ? (
                <>
                  Task <span className="font-medium">{confirmDelete?.task_name}</span> is
                  currently running. Deleting will stop the pipeline and remove all
                  task files. This cannot be undone.
                </>
              ) : (
                <>
                  Are you sure you want to delete{" "}
                  <span className="font-medium">{confirmDelete?.task_name}</span>?
                  All task files (input, output, logs) will be permanently removed.
                  This cannot be undone.
                </>
              )}
            </DialogDescription>
          </DialogHeader>
          {deleteError && (
            <div className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
              {deleteError}
            </div>
          )}
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setConfirmDelete(null);
                setDeleteError(null);
              }}
              disabled={deletingId !== null}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => confirmDelete && handleDelete(confirmDelete)}
              disabled={deletingId !== null}
            >
              {deletingId !== null ? "Deleting..." : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={renaming !== null}
        onOpenChange={(open) => {
          if (!open) {
            setRenaming(null);
            setRenameError(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Rename task</DialogTitle>
            <DialogDescription>
              Give this task a new name. Names must be unique.
            </DialogDescription>
          </DialogHeader>
          <Input
            value={renameValue}
            onChange={(e) => setRenameValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleRename();
            }}
            placeholder="Task name"
            autoFocus
          />
          {renameError && (
            <div className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
              {renameError}
            </div>
          )}
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setRenaming(null);
                setRenameError(null);
              }}
              disabled={renameBusy}
            >
              Cancel
            </Button>
            <Button
              onClick={handleRename}
              disabled={renameBusy || !renameValue.trim()}
            >
              {renameBusy ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Header() {
  return (
    <div className="flex items-center justify-between">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">
          Tasks
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Manage and monitor your analysis tasks.
        </p>
      </div>
      <Link
        href="/dashboard/task/new"
        className={cn(buttonVariants(), "gap-1.5")}
      >
        <Plus className="size-4" />
        New Task
      </Link>
    </div>
  );
}
