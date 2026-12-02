"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { api, ApiError } from "@/lib/api";
import { windowsNotes, type WindowsSummary } from "@/lib/output-level";
import {
  AlertCircle,
  CalendarRange,
  CheckCircle2,
  Loader2,
  Trash2,
  Upload,
} from "lucide-react";

const WINDOW_COLUMNS: { name: string; desc: string }[] = [
  { name: "pid", desc: "Participant identifier, spelled as in the cohort (or PATID)" },
  { name: "window", desc: "A label for the window, unique within a participant: T1, 2017, prediagnosis" },
  { name: "startDate", desc: "First day of the window (same date format as the cohort)" },
  { name: "endDate", desc: "Last day of the window, included" },
];

interface WindowsBlockProps {
  /** The task the windows belong to: null until the cohort file is uploaded
   *  and validated, which is what creates the task. */
  taskId: string | null;
  /** The task's uploaded windows, or null when it has none. */
  summary: WindowsSummary | null;
  onChange: (summary: WindowsSummary | null) => void;
}

/** Optional part of the upload step: a table of exposure windows. With one,
 *  the result has one row per participant and window instead of one row per
 *  participant. The server checks the table against the cohort, so the upload
 *  itself waits for the cohort; what the windows are and the format of the
 *  file are shown from the start, so that both files can be prepared together. */
export function WindowsBlock({ taskId, summary, onChange }: WindowsBlockProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const upload = async (file: File) => {
    if (!taskId) return;
    setError(null);
    if (!file.name.toLowerCase().endsWith(".csv")) {
      setError("Please upload a CSV file.");
      return;
    }
    setBusy(true);
    try {
      onChange(await api.uploadWindows(taskId, file));
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : "The windows file could not be uploaded.");
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const remove = async () => {
    if (!taskId) return;
    setError(null);
    setBusy(true);
    try {
      await api.deleteWindows(taskId);
      onChange(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : "The windows file could not be removed.");
    } finally {
      setBusy(false);
    }
  };

  const notes = summary ? windowsNotes(summary) : [];

  return (
    <section aria-label="Exposure windows" className="space-y-3 rounded-lg border bg-muted/10 p-4">
      <div className="flex items-center gap-2">
        <CalendarRange className="size-4 text-primary" />
        <p className="text-sm font-medium text-foreground">
          Exposure windows <span className="font-normal text-muted-foreground">(optional)</span>
        </p>
      </div>
      <p className="text-xs leading-relaxed text-muted-foreground">
        By default each exposure is averaged over all of a participant&apos;s location
        episodes. To get values for specific periods instead (each trimester of a
        pregnancy, the year before a diagnosis, each calendar year), upload a CSV with
        one row per participant and window. The result then has{" "}
        <span className="font-medium text-foreground">one row per participant and window</span>,
        each value averaged over the location episodes within that window. Windows of
        one participant may overlap.
      </p>

      {!summary && (
        <div className="overflow-x-auto rounded-md border bg-background">
          <table className="w-full text-xs">
            <thead className="bg-muted/50">
              <tr className="border-b">
                <th className="px-3 py-2 text-left font-medium">Column</th>
                <th className="px-3 py-2 text-left font-medium">Description</th>
              </tr>
            </thead>
            <tbody>
              {WINDOW_COLUMNS.map((c) => (
                <tr key={c.name} className="border-b last:border-b-0">
                  <td className="px-3 py-2 font-mono font-medium text-foreground">{c.name}</td>
                  <td className="px-3 py-2 text-muted-foreground">{c.desc}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {summary && (
        <div className="space-y-2">
          <div className="flex items-start gap-2.5 rounded-lg border border-green-500/30 bg-green-500/5 p-3 text-sm text-green-700 dark:text-green-400">
            <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
            <p>
              <span className="font-medium">{summary.filename}</span>:{" "}
              {summary.row_count.toLocaleString("en-US")} window
              {summary.row_count === 1 ? "" : "s"} for{" "}
              {summary.participants.toLocaleString("en-US")} participant
              {summary.participants === 1 ? "" : "s"}
              {summary.date_range?.min && summary.date_range?.max
                ? `, ${summary.date_range.min} to ${summary.date_range.max}`
                : ""}
              . The result will have one row per window.
            </p>
          </div>
          {notes.map((note) => (
            <div
              key={note}
              className="flex items-start gap-2.5 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-amber-700 dark:text-amber-400"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              <p>{note}</p>
            </div>
          ))}
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2.5 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <p>{error}</p>
        </div>
      )}

      <input
        ref={inputRef}
        type="file"
        accept=".csv"
        className="hidden"
        aria-label="Exposure windows CSV"
        disabled={!taskId}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void upload(f);
        }}
      />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy || !taskId}
          aria-describedby={taskId ? undefined : "windows-cohort-first"}
          onClick={() => inputRef.current?.click()}
        >
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
          {summary ? "Replace windows file" : "Upload windows CSV"}
        </Button>
        {summary && (
          <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={remove}>
            <Trash2 className="size-4" />
            Remove
          </Button>
        )}
        {!taskId && (
          <p id="windows-cohort-first" className="text-xs text-muted-foreground">
            Upload and validate your cohort file first. The windows file is checked against it.
          </p>
        )}
      </div>
    </section>
  );
}
