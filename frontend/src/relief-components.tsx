import type {
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from "react";
import { Button } from "./components";
import type { HouseholdStatus, Need } from "./relief";
import { needs, statusLabels } from "./relief";

export function Select({
  label,
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <select {...props} className="input">
        {children}
      </select>
    </label>
  );
}
export function TextArea({
  label,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string }) {
  return (
    <label className="field">
      <span>{label}</span>
      <textarea {...props} className="input min-h-28" />
    </label>
  );
}
export function NeedChoices({
  label,
  name,
  selected = [],
}: {
  label: string;
  name: string;
  selected?: Need[];
}) {
  return (
    <fieldset>
      <legend className="field mb-3">{label}</legend>
      <div className="flex flex-wrap gap-3">
        {needs.map((need) => (
          <label
            className="flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-sm capitalize"
            key={need}
          >
            <input
              type="checkbox"
              name={name}
              value={need}
              defaultChecked={selected.includes(need)}
              className="accent-brand"
            />
            {need}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
export function StatusBadge({ status }: { status: HouseholdStatus }) {
  return (
    <span
      className={`inline-flex rounded-full px-3 py-1.5 text-xs font-semibold ${status === "verified" ? "bg-mint text-brand" : status === "rejected" ? "bg-red-50 text-red-800" : "bg-amber-50 text-amber-900"}`}
    >
      {statusLabels[status]}
    </span>
  );
}
export function Pagination({
  page,
  total,
  size,
  loading,
  change,
}: {
  page: number;
  total: number;
  size: number;
  loading: boolean;
  change: (page: number) => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 py-4 text-xs text-muted">
      <p>
        Page {page} of {Math.max(1, Math.ceil(total / size))} · {total} results
      </p>
      <div className="flex gap-2">
        <Button
          variant="secondary"
          disabled={loading || page <= 1}
          onClick={() => change(page - 1)}
        >
          Previous
        </Button>
        <Button
          variant="secondary"
          disabled={loading || page * size >= total}
          onClick={() => change(page + 1)}
        >
          Next
        </Button>
      </div>
    </div>
  );
}
