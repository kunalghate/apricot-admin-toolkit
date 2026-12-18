import { ArrowRight, ArrowRightLeft, FilePlus2, Files, HeartPulse, LayoutTemplate } from "lucide-react";
import { Card, PageHeader } from "../components/ui";
import { RunCard } from "./jobs/JobsList";
import type { Connection, JobSummary } from "../../shared/types";

export function HomePage({ go, connection, runs }: { go: (r: string) => void; connection: Connection; runs: JobSummary[] }) {
  const needsYou = runs.filter((r) => r.state === "running" || r.state === "interrupted" || r.state === "paused");
  return (
    <div className="animate-fade-up">
      <PageHeader title="What would you like to do?" subtitle={`Connected to ${connection.name}`} />
      {needsYou.length > 0 && (
        <div className="mb-8 space-y-3">
          <div className="text-sm font-medium text-stone-700">{needsYou.some((r) => r.state === "running") ? "In progress" : "Waiting for you"}</div>
          {needsYou.slice(0, 3).map((r) => <RunCard key={r.id} run={r} onOpen={() => go(`runs/${r.id}`)} />)}
        </div>
      )}
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <button onClick={() => go("files")} className="text-left group cursor-pointer">
          <Card className="p-6 h-full transition group-hover:ring-brand-300 group-hover:shadow-md">
            <div className="size-11 rounded-xl bg-brand-100 text-brand-700 grid place-items-center mb-4">
              <Files className="size-5" />
            </div>
            <div className="font-semibold text-stone-900 flex items-center gap-2">
              Attach or download files
              <ArrowRight className="size-4 opacity-0 -translate-x-1 transition group-hover:opacity-100 group-hover:translate-x-0" />
            </div>
            <p className="text-sm text-stone-500 mt-1.5 leading-relaxed">
              Attach many files to the right records at once, or download the files on a form's records to a folder or file server.
            </p>
          </Card>
        </button>
        <button onClick={() => go("records")} className="text-left group cursor-pointer">
          <Card className="p-6 h-full transition group-hover:ring-brand-300 group-hover:shadow-md">
            <div className="size-11 rounded-xl bg-brand-100 text-brand-700 grid place-items-center mb-4">
              <FilePlus2 className="size-5" />
            </div>
            <div className="font-semibold text-stone-900 flex items-center gap-2">
              Create or update records
              <ArrowRight className="size-4 opacity-0 -translate-x-1 transition group-hover:opacity-100 group-hover:translate-x-0" />
            </div>
            <p className="text-sm text-stone-500 mt-1.5 leading-relaxed">
              Load a CSV file of historical data into a form as new records, or change existing records by record ID. Files can come along.
            </p>
          </Card>
        </button>
        <button onClick={() => go("forms")} className="text-left group cursor-pointer">
          <Card className="p-6 h-full transition group-hover:ring-brand-300 group-hover:shadow-md">
            <div className="size-11 rounded-xl bg-brand-100 text-brand-700 grid place-items-center mb-4">
              <LayoutTemplate className="size-5" />
            </div>
            <div className="font-semibold text-stone-900 flex items-center gap-2">
              Forms
              <span className="rounded-md bg-amber-100 text-amber-800 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide">Alpha</span>
              <ArrowRight className="size-4 opacity-0 -translate-x-1 transition group-hover:opacity-100 group-hover:translate-x-0" />
            </div>
            <p className="text-sm text-stone-500 mt-1.5 leading-relaxed">
              Design a form on a canvas, or start from a sample or a form in Apricot, and create it in your organization. Try it in a test
              organization first.
            </p>
          </Card>
        </button>
        <button onClick={() => go("penelope")} className="text-left group cursor-pointer">
          <Card className="p-6 h-full transition group-hover:ring-brand-300 group-hover:shadow-md">
            <div className="size-11 rounded-xl bg-brand-100 text-brand-700 grid place-items-center mb-4">
              <ArrowRightLeft className="size-5" />
            </div>
            <div className="font-semibold text-stone-900 flex items-center gap-2">
              Penelope to Apricot form migration
              <span className="rounded-md bg-amber-100 text-amber-800 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide">Alpha</span>
              <ArrowRight className="size-4 opacity-0 -translate-x-1 transition group-hover:opacity-100 group-hover:translate-x-0" />
            </div>
            <p className="text-sm text-stone-500 mt-1.5 leading-relaxed">
              Rebuild Penelope documents, custom ones included, as Apricot forms. Read one document or many, check each form on the canvas, then create it.
            </p>
          </Card>
        </button>
        {/* A placeholder: not built yet, so it can't be opened. */}
        <div aria-disabled="true">
          <Card className="p-6 h-full bg-stone-50/60">
            <div className="size-11 rounded-xl bg-stone-100 text-stone-400 grid place-items-center mb-4">
              <HeartPulse className="size-5" />
            </div>
            <div className="font-semibold text-stone-500 flex items-center gap-2">
              Apricot HealthCheck
              <span className="rounded-md bg-stone-200 text-stone-600 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide">Coming soon</span>
            </div>
            <p className="text-sm text-stone-400 mt-1.5 leading-relaxed">
              Check your organization's Apricot setup and get a report of what needs attention.
            </p>
          </Card>
        </div>
      </div>
    </div>
  );
}
