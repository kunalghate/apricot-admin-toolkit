// The files found in a location: how many, their types and sizes, and which will be skipped and why.
import { FileIcon, RefreshCw } from "lucide-react";
import { Badge, Button, Callout, Card, formatBytes, plural } from "../../components/ui";
import type { FileItem } from "../../lib/files";
import { fileExtension, fileTypeRisk, isImageFile, MAX_UPLOAD_BYTES, MAX_UPLOAD_LABEL } from "../../../shared/fields";

export function FileSummary({
  files,
  label,
  truncated,
  imageOnly,
  fieldLabel,
  onChange,
}: {
  files: FileItem[];
  label: string;
  truncated: boolean;
  imageOnly: boolean;
  fieldLabel: string;
  onChange: () => void;
}) {
  const total = files.reduce((n, f) => n + (f.size ?? 0), 0);
  const blocked = files.filter((f) => fileTypeRisk(f.name) === "blocked");
  const unusual = files.filter((f) => fileTypeRisk(f.name) === "unusual");
  const large = files.filter((f) => (f.size ?? 0) > MAX_UPLOAD_BYTES);
  const notImages = imageOnly ? files.filter((f) => !isImageFile(f.name)) : [];
  const types = [...new Set(files.map((f) => fileExtension(f.name) || "no extension"))];
  return (
    <>
      <Card className="overflow-hidden">
        <div className="flex items-center justify-between gap-4 px-5 py-3 border-b border-stone-100">
          <div className="text-sm min-w-0">
            <div className="font-medium">{plural(files.length, "file")} <span className="font-normal text-stone-500">· {formatBytes(total)} · {types.slice(0, 6).join(", ")}{types.length > 6 ? "…" : ""}</span></div>
            <div className="text-xs text-stone-500 truncate" title={label}>From {label}</div>
          </div>
          <Button variant="ghost" size="sm" icon={<RefreshCw className="size-3.5" />} onClick={onChange}>Choose different files</Button>
        </div>
        <div className="max-h-72 overflow-y-auto divide-y divide-stone-100">
          {files.slice(0, 300).map((f) => {
            const risk = fileTypeRisk(f.name);
            return (
              <div key={f.id} className="flex items-center gap-3 px-5 py-2 text-sm">
                <FileIcon className="size-4 text-stone-400 shrink-0" />
                <span className="flex-1 min-w-0 truncate" title={f.path}>{f.path}</span>
                {risk === "blocked" && <Badge tone="red">Unsafe file type</Badge>}
                {risk === "unusual" && <Badge tone="amber">Unusual file type</Badge>}
                {(f.size ?? 0) > MAX_UPLOAD_BYTES && <Badge tone="red">More than {MAX_UPLOAD_LABEL}</Badge>}
                {f.size != null && <span className="text-stone-400 tabular-nums w-16 text-right">{formatBytes(f.size)}</span>}
              </div>
            );
          })}
          {files.length > 300 && <div className="px-5 py-2 text-sm text-stone-500">…and {(files.length - 300).toLocaleString()} more</div>}
        </div>
      </Card>
      <div className="space-y-2 mt-4">
        {truncated && <Callout tone="amber" title="This folder is very large">Only the first 100,000 files are included. Choose a smaller folder to include them all.</Callout>}
        {blocked.length > 0 && <Callout tone="red" title={`${plural(blocked.length, "program file")} will be skipped`}>You can't attach program files, for example .exe files, to Apricot records.</Callout>}
        {notImages.length > 0 && <Callout tone="red" title={`${plural(notImages.length, "file")} will be skipped because ${notImages.length === 1 ? "it isn't an image" : "they aren't images"}`}>"{fieldLabel}" is an image field. It accepts only images, for example .jpg, .png or .gif files.</Callout>}
        {unusual.length > 0 && !imageOnly && (
          <Callout tone="amber" title={`${plural(unusual.length, "file")} with an unusual file type`}>
            Each Apricot organization sets the file types that it accepts. The toolkit will try to upload these files. If Apricot rejects a file type, the toolkit doesn't upload the other files of that type.
          </Callout>
        )}
        {large.length > 0 && <Callout tone="red" title={`${plural(large.length, "file")} over ${MAX_UPLOAD_LABEL} will be skipped`}>The Apricot API accepts files up to {MAX_UPLOAD_LABEL}. Make these files smaller, or attach them in Apricot.</Callout>}
      </div>
    </>
  );
}
