// "Files": attach files to records, or download the files on records.
import { ArrowRight, HardDriveDownload, Paperclip } from "lucide-react";
import { Card, PageHeader } from "../components/ui";

export function FilesPage({ go }: { go: (r: string) => void }) {
  const choices = [
    {
      to: "attach",
      icon: Paperclip,
      title: "Attach files to records",
      body: "Attach many files to the right records at once. The files can come from a folder, a file server, or a spreadsheet.",
    },
    {
      to: "download",
      icon: HardDriveDownload,
      title: "Download files from records",
      body: "Save the files on a form's records to a folder on this computer or a file server, with a folder for each record.",
    },
  ];
  return (
    <div className="animate-fade-up">
      <PageHeader title="Files" subtitle="Which way are the files going?" />
      <div className="grid sm:grid-cols-2 gap-4 max-w-3xl">
        {choices.map((c) => (
          <button key={c.to} onClick={() => go(c.to)} className="text-left group cursor-pointer">
            <Card className="p-6 h-full transition group-hover:ring-brand-300 group-hover:shadow-md">
              <div className="size-11 rounded-xl bg-brand-100 text-brand-700 grid place-items-center mb-4">
                <c.icon className="size-5" />
              </div>
              <div className="font-semibold text-stone-900 flex items-center gap-2">
                {c.title}
                <ArrowRight className="size-4 opacity-0 -translate-x-1 transition group-hover:opacity-100 group-hover:translate-x-0" />
              </div>
              <p className="text-sm text-stone-500 mt-1.5 leading-relaxed">{c.body}</p>
            </Card>
          </button>
        ))}
      </div>
    </div>
  );
}
