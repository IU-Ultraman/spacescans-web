"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Pill } from "@/components/ui/chip";
import { api, ApiError } from "@/lib/api";
import { useVariableCatalog } from "@/lib/use-variable-catalog";
import { groupByExperiment } from "@/lib/variable-grouping";
import {
  OUTPUT_LEVEL_INFO,
  WINDOW_INFO,
  countLabel,
  type OutputLevel,
  type WindowsSummary,
} from "@/lib/output-level";
import type { RegisteredDataset } from "@/lib/datasets";
import { DatasetBadges } from "@/components/datasets/dataset-badges";
import {
  ArrowLeft,
  Clock,
  FileSpreadsheet,
  Loader2,
  Play,
  Rows3,
  Shapes,
  Tags,
  Target,
} from "lucide-react";
import type { DataSummary } from "./upload-step";
import type { BufferConfig } from "./buffer-step";
import { VariableCoveragePanel } from "./variable-coverage-panel";

// Helper — heuristic runtime estimate
function estimateRuntime(nRows: number, bufferM: number, nVariables: number): string {
  // Base C3 boundary_overlap_fast on BG (~218k boundaries): from /loop testing:
  //   100k patients × 270m × 25m raster = ~4 min
  //   scales roughly linearly with patients
  //   scales with buffer area ~ (bufferM/270)^1.5 (raster cost)
  //   C4 steps add ~30s each
  const c3MinutesBase = 4.0 * (nRows / 100000) * Math.pow(bufferM / 270, 1.5);
  const c4Minutes = 0.5 * nVariables;
  const totalMin = c3MinutesBase + c4Minutes;
  if (totalMin < 1) return "<1 min";
  if (totalMin < 5) return `~${Math.ceil(totalMin)} min`;
  return `~${Math.round(totalMin)} min`;
}

interface ReviewStepProps {
  taskId: string;
  dataSummary: DataSummary;
  bufferConfig: BufferConfig;
  outputLevel: OutputLevel;
  /** The task's exposure windows, when it has any. */
  windows?: WindowsSummary | null;
  /** Catalog variable keys. */
  selectedVariables: string[];
  /** The user's registered datasets (sent by id). */
  selectedDatasets?: RegisteredDataset[];
  onBack: () => void;
}

export function ReviewStep({
  taskId,
  dataSummary,
  bufferConfig,
  outputLevel,
  windows = null,
  selectedVariables,
  selectedDatasets = [],
  onBack,
}: ReviewStepProps) {
  const router = useRouter();
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { catalog } = useVariableCatalog();
  const exposureCount = selectedVariables.length + selectedDatasets.length;

  const handleStart = async () => {
    setStarting(true);
    setError(null);

    try {
      await api.saveConfig(taskId, {
        buffer: bufferConfig,
        variables: selectedVariables,
        output_level: outputLevel,
        custom_datasets: selectedDatasets.map((d) => d.id),
      });
      await api.startTask(taskId);
      router.push(`/dashboard/task/${taskId}`);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.detail);
      } else {
        setError("Failed to start the task. Please try again.");
      }
      setStarting(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Review & Run</CardTitle>
        <CardDescription>
          Review your configuration before starting the task.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {/* Data summary */}
        <SummarySection
          icon={<FileSpreadsheet className="size-4" />}
          title="Uploaded Data"
        >
          <div className="grid gap-2 sm:grid-cols-2">
            <InfoItem label="File" value={dataSummary.filename} />
            <InfoItem
              label="Rows (location episodes)"
              value={dataSummary.row_count.toLocaleString()}
            />
            <InfoItem
              label="Columns"
              value={dataSummary.columns.length.toString()}
            />
            {dataSummary.date_range && (
              <InfoItem
                label="Date Range"
                value={`${dataSummary.date_range.min} - ${dataSummary.date_range.max}`}
              />
            )}
          </div>
        </SummarySection>

        {/* Buffer */}
        <SummarySection
          icon={<Shapes className="size-4" />}
          title="Buffer Settings"
        >
          <div className="grid gap-2 sm:grid-cols-2">
            <InfoItem
              label="Shape"
              value="Circle"
            />
            <InfoItem
              label="Radius"
              value={`${bufferConfig.size.toLocaleString()} meters`}
            />
          </div>
        </SummarySection>

        {/* Output level */}
        <SummarySection icon={<Rows3 className="size-4" />} title="Output">
          {windows ? (
            <>
              <p className="text-sm font-medium">{WINDOW_INFO.label}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {WINDOW_INFO.explain} {countLabel("window", windows.row_count)} for{" "}
                {countLabel("participant", windows.participants)} from {windows.filename}.
                Change the windows in the upload step.
              </p>
            </>
          ) : (
            <>
              <p className="text-sm font-medium">{OUTPUT_LEVEL_INFO[outputLevel].label}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {OUTPUT_LEVEL_INFO[outputLevel].explain} Change it in Settings.
              </p>
            </>
          )}
        </SummarySection>

        {/* Estimated Runtime */}
        <SummarySection icon={<Clock className="size-4" />} title="Estimated Runtime">
          <p className="text-sm">
            {estimateRuntime(dataSummary.row_count, bufferConfig.size, exposureCount)}
          </p>
          <p className="text-xs text-muted-foreground mt-1">
            Based on {dataSummary.row_count.toLocaleString()} location episodes × {bufferConfig.size} m buffer × {exposureCount} exposure{exposureCount !== 1 ? "s" : ""}. Actual runtime varies.
          </p>
        </SummarySection>

        {/* Variables */}
        <SummarySection
          icon={<Tags className="size-4" />}
          title={`Selected Exposures (${exposureCount})`}
        >
          {selectedVariables.length === 0 ? null : catalog ? (
            <div className="space-y-3">
              {Object.entries(
                groupByExperiment(selectedVariables, catalog),
              ).map(([expKey, varKeys]) => (
                <div key={expKey}>
                  <div className="text-xs uppercase tracking-wide text-muted-foreground mb-1.5">
                    {expKey}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {varKeys.map((k) => (
                      <Pill key={k}>
                        {catalog.variables[k]?.label ?? k}
                      </Pill>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {selectedVariables.map((id) => (
                <Pill key={id}>{id}</Pill>
              ))}
            </div>
          )}
          {selectedDatasets.length > 0 && (
            <div className={selectedVariables.length > 0 ? "mt-3" : undefined}>
              <div className="text-xs uppercase tracking-wide text-muted-foreground mb-1.5">
                Your datasets
              </div>
              <div className="space-y-1.5">
                {selectedDatasets.map((d) => (
                  <div key={d.id} className="flex flex-wrap items-center gap-2">
                    <Pill>{d.name}</Pill>
                    <DatasetBadges dataset={d} />
                  </div>
                ))}
              </div>
            </div>
          )}
        </SummarySection>

        {/* Cohort coverage — pre-flight against the uploaded data */}
        {selectedVariables.length > 0 && (
          <SummarySection
            icon={<Target className="size-4" />}
            title="Cohort Coverage"
          >
            <p className="mb-3 text-xs text-muted-foreground">
              How many of your uploaded location episodes each catalog exposure
              can cover, from their dates and locations. If a value looks low, go
              back to step 1 and adjust your selection.
              {selectedDatasets.length > 0 &&
                " Your own datasets are not checked here; their linkage rates show on the results page."}
            </p>
            <div className="space-y-3">
              {selectedVariables.map((key) => (
                <div key={key}>
                  <div className="text-xs font-medium text-foreground">
                    {catalog?.variables[key]?.label ?? key}
                  </div>
                  <VariableCoveragePanel taskId={taskId} variableKey={key} />
                </div>
              ))}
            </div>
          </SummarySection>
        )}

        {/* Error */}
        {error && (
          <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
            {error}
          </div>
        )}

        {/* Navigation */}
        <div className="flex justify-between pt-2">
          <Button
            variant="outline"
            onClick={onBack}
            disabled={starting}
            size="lg"
          >
            <ArrowLeft className="size-4" />
            Back
          </Button>
          <Button
            onClick={handleStart}
            disabled={starting}
            size="lg"
            className="min-w-[140px]"
          >
            {starting ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                Starting...
              </>
            ) : (
              <>
                <Play className="size-4" />
                Start Task
              </>
            )}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function SummarySection({
  icon,
  title,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-lg border border-border bg-muted/10 p-4">
      <div className="mb-3 flex items-center gap-2 text-sm font-medium text-foreground">
        <span className="text-primary">{icon}</span>
        {title}
      </div>
      {children}
    </div>
  );
}

function InfoItem({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-sm font-medium">{value}</p>
    </div>
  );
}
