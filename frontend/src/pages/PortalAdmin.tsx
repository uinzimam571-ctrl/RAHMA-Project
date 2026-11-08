import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Link, Navigate } from "react-router-dom";
import { Plus, X } from "lucide-react";
import { api } from "../api";
import { useAuth } from "../auth";
import { Button, Field, Notice } from "../components";
import {
  NeedChoices,
  Pagination,
  Select,
  TextArea,
} from "../relief-components";
import type { ContentKind, Page, PortalContent } from "../relief";
import { dateTime } from "../relief";

const labels = {
  announcements: "Announcements",
  camps: "Relief camps",
  areas: "Affected areas",
};
function localInput(iso?: string) {
  if (!iso) return "";
  const date = new Date(iso);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}

function ContentEditor({
  kind,
  item,
  close,
  saved,
}: {
  kind: ContentKind;
  item: PortalContent | null;
  close: () => void;
  saved: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const announcement = item?.kind === "announcements" ? item : null;
  const camp = item?.kind === "camps" ? item : null;
  const area = item?.kind === "areas" ? item : null;
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const form = new FormData(event.currentTarget);
    const data: Record<string, unknown> = Object.fromEntries(form);
    data.published = form.has("published");
    if (kind === "camps") {
      data.services = form.getAll("services");
      data.capacity = Number(form.get("capacity"));
      data.occupancy = Number(form.get("occupancy"));
      data.location = {
        latitude: Number(form.get("latitude")),
        longitude: Number(form.get("longitude")),
      };
      delete data.latitude;
      delete data.longitude;
    }
    try {
      for (const name of ["starts_at", "expires_at", "reported_at"])
        if (data[name]) data[name] = new Date(String(data[name])).toISOString();
      await api(`/admin/portal/${kind}${item ? `/${item.id}` : ""}`, {
        method: item ? "PATCH" : "POST",
        body: JSON.stringify({
          data,
          ...(item ? { version: item.version } : {}),
        }),
      });
      saved();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      onCancel={(event) => {
        if (busy) event.preventDefault();
        else close();
      }}
      className="access-dialog max-w-2xl!"
      aria-labelledby="content-editor-title"
    >
      <div className="flex items-center justify-between border-b border-line p-6">
        <h2 id="content-editor-title" className="text-lg font-semibold">
          {item ? "Edit" : "Create"} {labels[kind].toLowerCase()}
        </h2>
        <button aria-label="Close editor" disabled={busy} onClick={close}>
          <X size={20} />
        </button>
      </div>
      <form onSubmit={submit} className="grid gap-5 p-6">
        <fieldset disabled={busy} className="grid gap-5">
          {kind === "announcements" ? (
            <>
              <Field
                name="title"
                label="Announcement title"
                defaultValue={announcement?.title}
                required
                minLength={5}
                maxLength={160}
              />
              <TextArea
                name="body"
                label="Announcement"
                defaultValue={announcement?.body}
                required
                minLength={10}
                maxLength={4000}
              />
              <Select
                name="severity"
                label="Severity"
                defaultValue={announcement?.severity || "information"}
              >
                <option value="information">Information</option>
                <option value="warning">Warning</option>
                <option value="critical">Critical</option>
              </Select>
            </>
          ) : (
            <Field
              name="name"
              label={kind === "camps" ? "Camp name" : "Area name"}
              defaultValue={camp?.name || area?.name}
              required
              minLength={2}
              maxLength={100}
            />
          )}
          <div className="grid gap-5 sm:grid-cols-2">
            {kind !== "announcements" && (
              <Field
                name="province"
                label="Province / territory"
                defaultValue={camp?.province || area?.province}
                required
                minLength={2}
                maxLength={100}
              />
            )}
            <Field
              name="district"
              label={
                kind === "announcements"
                  ? "District (leave blank for all districts)"
                  : "District"
              }
              defaultValue={item?.district}
              required={kind !== "announcements"}
              minLength={kind === "announcements" ? undefined : 2}
              maxLength={100}
            />
          </div>
          {kind === "camps" && (
            <>
              <Field
                name="address"
                label="Camp address"
                defaultValue={camp?.address}
                required
                minLength={5}
                maxLength={500}
              />
              <div className="grid gap-5 sm:grid-cols-2">
                <Field
                  name="latitude"
                  label="Latitude"
                  type="number"
                  step="any"
                  min={-90}
                  max={90}
                  defaultValue={camp?.location.latitude}
                  required
                />
                <Field
                  name="longitude"
                  label="Longitude"
                  type="number"
                  step="any"
                  min={-180}
                  max={180}
                  defaultValue={camp?.location.longitude}
                  required
                />
              </div>
              <Field
                name="contact"
                label="Public camp contact"
                defaultValue={camp?.contact}
                required
                minLength={7}
                maxLength={100}
              />
              <NeedChoices
                name="services"
                label="Available services (select at least one)"
                selected={camp?.services}
              />
              <div className="grid gap-5 sm:grid-cols-3">
                <Field
                  name="capacity"
                  label="Capacity (people)"
                  type="number"
                  min={1}
                  max={100000}
                  defaultValue={camp?.capacity}
                  required
                />
                <Field
                  name="occupancy"
                  label="Current occupancy"
                  type="number"
                  min={0}
                  max={100000}
                  defaultValue={camp?.occupancy ?? 0}
                  required
                />
                <Select
                  name="status"
                  label="Camp status"
                  defaultValue={camp?.status || "open"}
                >
                  <option value="open">Open</option>
                  <option value="full">Full</option>
                  <option value="closed">Closed</option>
                </Select>
              </div>
              <TextArea
                name="notes"
                label="Access and availability notes"
                defaultValue={camp?.notes}
                maxLength={2000}
              />
            </>
          )}
          {kind === "areas" && (
            <>
              <Select
                name="severity"
                label="Area severity"
                defaultValue={area?.severity || "watch"}
              >
                <option value="watch">Watch</option>
                <option value="warning">Warning</option>
                <option value="severe">Severe</option>
              </Select>
              <TextArea
                name="summary"
                label="Affected area summary"
                defaultValue={area?.summary}
                required
                minLength={10}
                maxLength={3000}
              />
              <TextArea
                name="guidance"
                label="Public guidance"
                defaultValue={area?.guidance}
                required
                minLength={10}
                maxLength={3000}
              />
            </>
          )}
          {kind !== "camps" && (
            <div>
              <p className="mb-3 text-xs text-muted">
                Enter times in your device's local timezone. Public updates
                display Pakistan time.
              </p>
              <div className="grid gap-5 sm:grid-cols-2">
                <Field
                  name={kind === "areas" ? "reported_at" : "starts_at"}
                  label={kind === "areas" ? "Report time" : "Publish from"}
                  type="datetime-local"
                  defaultValue={localInput(
                    announcement?.starts_at || area?.reported_at,
                  )}
                  required
                />
                <Field
                  name="expires_at"
                  label="Valid until"
                  type="datetime-local"
                  defaultValue={localInput(
                    announcement?.expires_at || area?.expires_at,
                  )}
                  required
                />
              </div>
            </div>
          )}
          <Field
            name="source"
            label="Information source / issuing organization"
            defaultValue={item?.source}
            required
            minLength={2}
            maxLength={200}
          />
          <Field
            name="source_url"
            label="Source link (optional, HTTPS)"
            type="url"
            pattern="https://.*"
            defaultValue={item?.source_url}
            maxLength={1000}
          />
          <label className="flex items-start gap-3 rounded-lg bg-paper p-4 text-sm">
            <input
              type="checkbox"
              name="published"
              defaultChecked={item?.published}
              className="mt-1 accent-brand"
            />
            <span>
              <strong>Publish on the public portal</strong>
              <span className="mt-1 block text-xs leading-6 text-muted">
                Only publish information checked with the named source.
                Announcements and area reports appear within their publication
                window. Clear this to withdraw an update.
              </span>
            </span>
          </label>
        </fieldset>
        <Notice error={error} />
        <div className="flex justify-end gap-3">
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={close}
          >
            Cancel
          </Button>
          <Button type="submit" busy={busy}>
            Save information
          </Button>
        </div>
      </form>
    </dialog>
  );
}

export default function PortalAdmin() {
  const { user } = useAuth();
  const [kind, setKind] = useState<ContentKind>("announcements");
  const [data, setData] = useState<Page<PortalContent> | null>(null);
  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<PortalContent | "new" | null>(null);
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (user?.role !== "Admin") return;
    let ignore = false;
    setLoading(true);
    setError(null);
    api<Page<PortalContent>>(`/admin/portal/${kind}?page=${page}&page_size=10`)
      .then((result) => {
        if (!ignore) setData(result);
      })
      .catch((e) => {
        if (!ignore) {
          setError(e);
          setData(null);
        }
      })
      .finally(() => {
        if (!ignore) setLoading(false);
      });
    return () => {
      ignore = true;
    };
  }, [user?.role, kind, page, reload]);
  if (user?.role !== "Admin") return <Navigate to="/workspace" replace />;
  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="eyebrow text-brand">Public information</p>
          <h1 className="mt-2 text-3xl font-semibold">Portal publishing</h1>
          <p className="mt-3 text-sm text-muted">
            Keep community information current, sourced, and clearly dated.
          </p>
        </div>
        <Link to="/" className="button button-secondary">
          View public portal
        </Link>
      </div>
      <Notice error={error} />
      {message && <Notice>{message}</Notice>}
      <section className="card p-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <Select
            label="Content type"
            value={kind}
            onChange={(e) => {
              setKind(e.target.value as ContentKind);
              setPage(1);
              setData(null);
              setMessage("");
            }}
          >
            {Object.entries(labels).map(([value, label]) => (
              <option value={value} key={value}>
                {label}
              </option>
            ))}
          </Select>
          <div className="flex gap-2">
            <Button
              variant="secondary"
              onClick={() => setReload((value) => value + 1)}
              busy={loading}
            >
              Refresh
            </Button>
            <Button
              onClick={() => {
                setMessage("");
                setEditing("new");
              }}
            >
              <Plus size={16} />
              Create update
            </Button>
          </div>
        </div>
        <div className="mt-5 divide-y divide-line">
          {loading ? (
            <p className="py-14 text-center text-muted" role="status">
              Loading information…
            </p>
          ) : data?.items.length ? (
            data.items.map((item) => (
              <article
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-4 py-5"
              >
                <div className="min-w-0">
                  <h2 className="font-semibold">
                    {item.kind === "announcements" ? item.title : item.name}
                  </h2>
                  <p className="mt-2 text-xs text-muted">
                    {item.district || "All districts"} ·{" "}
                    {item.published
                      ? "Publication enabled"
                      : "Draft / withdrawn"}
                  </p>
                  <p className="mt-2 text-xs text-muted">
                    Updated {dateTime(item.updated_at)}
                  </p>
                  {item.kind !== "camps" && (
                    <p className="mt-2 text-xs text-muted">
                      Public window:{" "}
                      {dateTime(
                        item.kind === "announcements"
                          ? item.starts_at
                          : item.reported_at,
                      )}{" "}
                      — {dateTime(item.expires_at)}
                    </p>
                  )}
                </div>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setMessage("");
                    setEditing(item);
                  }}
                >
                  Edit information
                </Button>
              </article>
            ))
          ) : (
            !error && (
              <p className="py-14 text-center text-muted">
                No {labels[kind].toLowerCase()} yet. Create the first sourced
                update.
              </p>
            )
          )}
        </div>
        {data && (
          <Pagination
            page={page}
            total={data.total}
            size={10}
            loading={loading}
            change={setPage}
          />
        )}
      </section>
      {editing && (
        <ContentEditor
          kind={kind}
          item={editing === "new" ? null : editing}
          close={() => setEditing(null)}
          saved={() => {
            setEditing(null);
            setReload((value) => value + 1);
            setMessage(
              "Information saved. Public visibility follows its publication setting and dates.",
            );
          }}
        />
      )}
    </div>
  );
}
