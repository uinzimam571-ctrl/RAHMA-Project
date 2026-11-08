import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, ClipboardList, Plus } from "lucide-react";
import { api } from "../api";
import { useAuth } from "../auth";
import { Button, Field, Notice } from "../components";
import {
  NeedChoices,
  Pagination,
  Select,
  StatusBadge,
  TextArea,
} from "../relief-components";
import type { Household, HouseholdSummary, Page } from "../relief";
import { dateTime, statusDescriptions, statusLabels } from "../relief";

const permitted = ["Household", "Volunteer", "Admin"];
const memberFields = [
  ["young_children", "Children under 5"],
  ["elderly_members", "Adults aged 60 or older"],
  ["disabled_members", "Members with disabilities"],
  ["pregnant_members", "Pregnant members"],
] as const;
const damageFields = [
  ["water_entered_home", "Floodwater entered the home"],
  ["structural_damage", "Structural damage to the home"],
  ["home_destroyed", "Home destroyed"],
  ["displaced", "Household displaced"],
] as const;

export default function Households() {
  const { user } = useAuth();
  const [data, setData] = useState<Page<HouseholdSummary> | null>(null);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    if (!user || !permitted.includes(user.role)) return;
    let ignore = false;
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({
      page: String(page),
      page_size: "10",
      search,
    });
    if (status) params.set("status", status);
    api<Page<HouseholdSummary>>(`/households?${params}`)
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
  }, [user, page, status, search, reload]);
  if (!user || !permitted.includes(user.role))
    return <Navigate to="/workspace" replace />;
  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="eyebrow text-brand">Household registration</p>
          <h1 className="mt-2 text-3xl font-semibold">
            {user.role === "Admin"
              ? "Household verification"
              : "Your household records"}
          </h1>
          <p className="mt-3 max-w-xl text-sm leading-6 text-muted">
            {user.role === "Admin"
              ? "Review household details, inspect potential duplicates, and record a verification decision."
              : "Register an affected household, follow its review, and respond to requested corrections."}
          </p>
        </div>
        <Link className="button" to="/workspace/households/new">
          <Plus size={16} />
          Register household
        </Link>
      </div>
      <Notice error={error} />
      <section className="card p-5">
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            setSearch(
              String(
                new FormData(event.currentTarget).get("search") || "",
              ).trim(),
            );
            setPage(1);
          }}
        >
          <div className="flex-1">
            <Field
              name="search"
              label="Search by household head"
              placeholder="Full name"
              maxLength={100}
            />
          </div>
          <Select
            label="Verification status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All statuses</option>
            {Object.entries(statusLabels).map(([value, label]) => (
              <option value={value} key={value}>
                {label}
              </option>
            ))}
          </Select>
          <Button type="submit" variant="secondary">
            Search
          </Button>
          <Button
            type="button"
            variant="secondary"
            busy={loading}
            onClick={() => setReload((value) => value + 1)}
          >
            Refresh
          </Button>
        </form>
        <div className="mt-6 divide-y divide-line">
          {loading ? (
            <p role="status" className="py-16 text-center text-muted">
              Loading household records…
            </p>
          ) : data?.items.length ? (
            data.items.map((item) => (
              <Link
                key={item.id}
                to={`/workspace/households/${item.id}`}
                className="flex flex-wrap items-center justify-between gap-4 py-5 hover:bg-paper"
              >
                <div className="flex items-center gap-4">
                  <span className="avatar">
                    <ClipboardList size={21} />
                  </span>
                  <div>
                    <h2 className="font-semibold">{item.head_name}</h2>
                    <p className="mt-2 text-xs text-muted">
                      {item.district} · {item.family_size} members · CNIC{" "}
                      {item.cnic_masked}
                    </p>
                    <p className="mt-2 text-xs text-muted">
                      Submitted {dateTime(item.created_at)}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-4">
                  <StatusBadge status={item.status} />
                  <ArrowRight size={16} />
                </div>
              </Link>
            ))
          ) : (
            !error && (
              <div className="py-16 text-center">
                <ClipboardList className="mx-auto mb-4 text-brand" size={32} />
                <h2 className="font-semibold">No matching household records</h2>
                <p className="mt-3 text-sm text-muted">
                  New registrations will appear here for tracking and review.
                </p>
              </div>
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
    </div>
  );
}

function RegistrationForm({ existing }: { existing?: Household }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const formRef = useRef<HTMLFormElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const steps = [
    "Identity & location",
    "Household members",
    "Damage & relief needs",
    "Review & submit",
  ];
  const [summary, setSummary] = useState<Record<string, FormDataEntryValue>>(
    {},
  );
  const [summaryNeeds, setSummaryNeeds] = useState<string[]>([]);
  function move(value: number) {
    setStep(value);
    setError(null);
    window.setTimeout(() => heading.current?.focus(), 0);
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = form.querySelectorAll<
      HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
    >(
      `[data-step="${step}"] input, [data-step="${step}"] select, [data-step="${step}"] textarea`,
    );
    for (const field of fields) if (!field.reportValidity()) return;
    const values = new FormData(form);
    setError(null);
    if (
      step === 0 &&
      Boolean(values.get("latitude")) !== Boolean(values.get("longitude"))
    ) {
      setError(
        new Error("Enter both location coordinates or leave both blank."),
      );
      return;
    }
    if (step === 1) {
      const size = Number(values.get("family_size"));
      if (
        memberFields.some(([name]) => Number(values.get(name)) > size) ||
        Number(values.get("young_children")) +
          Number(values.get("elderly_members")) >
          size
      ) {
        setError(
          new Error(
            "Member counts must fit within the household size. Children under 5 and adults aged 60+ are separate age groups.",
          ),
        );
        return;
      }
    }
    if (step === 2 && !values.getAll("required_items").length) {
      setError(new Error("Select at least one required relief item."));
      return;
    }
    if (step < 3) {
      setSummary(Object.fromEntries(values));
      setSummaryNeeds(values.getAll("required_items").map(String));
      move(step + 1);
      return;
    }
    const data: Record<string, unknown> = Object.fromEntries(values);
    data.required_items = values.getAll("required_items");
    for (const name of ["family_size", ...memberFields.map(([key]) => key)])
      data[name] = Number(values.get(name));
    for (const name of ["urgent_medical", ...damageFields.map(([key]) => key)])
      data[name] = values.has(name);
    data.location =
      values.get("latitude") !== "" && values.get("longitude") !== ""
        ? {
            latitude: Number(values.get("latitude")),
            longitude: Number(values.get("longitude")),
          }
        : null;
    delete data.latitude;
    delete data.longitude;
    if (existing) {
      data.version = existing.version;
      if (!data.cnic) delete data.cnic;
    }
    setBusy(true);
    try {
      const result = await api<Household>(
        `/households${existing ? `/${existing.id}` : ""}`,
        { method: existing ? "PATCH" : "POST", body: JSON.stringify(data) },
      );
      navigate(`/workspace/households/${result.id}`, { replace: true });
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="mx-auto grid max-w-4xl gap-6">
      <Link
        to={
          existing
            ? `/workspace/households/${existing.id}`
            : "/workspace/households"
        }
        className="inline-flex items-center gap-2 text-sm text-brand"
      >
        <ArrowLeft size={16} />
        Back to household records
      </Link>
      <div>
        <p className="eyebrow text-brand">Household registration</p>
        <h1 className="mt-2 text-3xl font-semibold">
          {existing
            ? "Update household details"
            : "Register an affected household"}
        </h1>
        <p className="mt-3 text-sm leading-6 text-muted">
          Provide accurate information so an administrator can verify your
          household and its needs.
        </p>
      </div>
      <ol className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {steps.map((label, index) => (
          <li
            key={label}
            aria-current={step === index ? "step" : undefined}
            className={`rounded-lg border p-3 text-xs ${step === index ? "border-brand bg-mint text-brand" : "border-line bg-white text-muted"}`}
          >
            <span className="mb-1 block font-semibold">Step {index + 1}</span>
            {label}
          </li>
        ))}
      </ol>
      <form
        ref={formRef}
        noValidate
        onSubmit={submit}
        className="card p-6 sm:p-8"
      >
        <h2
          ref={heading}
          tabIndex={-1}
          className="mb-6 text-xl font-semibold outline-none"
        >
          {steps[step]}
        </h2>
        <fieldset disabled={busy}>
          <fieldset
            data-step="0"
            hidden={step !== 0}
            className={step === 0 ? "grid gap-5" : "hidden"}
          >
            <legend className="sr-only">Identity and location</legend>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field
                name="head_name"
                label="Household head's full name"
                defaultValue={
                  existing?.head_name ||
                  (user?.role === "Household" ? user.name : "")
                }
                required
                minLength={2}
                maxLength={100}
                autoComplete="name"
              />
              <Field
                name="cnic"
                label={
                  existing
                    ? `CNIC (leave blank to keep ${existing.cnic_masked})`
                    : "Household head's CNIC"
                }
                required={!existing}
                minLength={13}
                maxLength={15}
                pattern="([0-9]{13}|[0-9]{5}-[0-9]{7}-[0-9])"
                placeholder="12345-1234567-1"
                autoComplete="off"
              />
            </div>
            <p className="text-xs leading-6 text-muted">
              CNIC format is checked for registration and duplicate detection.
              Government identity verification is not performed by this form.
            </p>
            <Field
              name="phone"
              label="Contact number"
              type="tel"
              required
              minLength={7}
              maxLength={25}
              defaultValue={
                existing?.phone ||
                (user?.role === "Household" ? user.phone : "")
              }
              autoComplete="tel"
            />
            <div className="grid gap-5 sm:grid-cols-2">
              <Field
                name="province"
                label="Province / territory"
                defaultValue={existing?.province}
                required
                minLength={2}
                maxLength={100}
                autoComplete="address-level1"
              />
              <Field
                name="district"
                label="District"
                defaultValue={
                  existing?.district ||
                  (user?.role === "Household" ? user.district : "")
                }
                required
                minLength={2}
                maxLength={100}
                autoComplete="address-level2"
              />
            </div>
            <TextArea
              name="address"
              label="Village / locality and address"
              defaultValue={existing?.address}
              required
              minLength={5}
              maxLength={500}
              autoComplete="street-address"
            />
            <div>
              <p className="mb-3 text-xs text-muted">
                Location coordinates are optional. Enter both if known.
              </p>
              <div className="grid gap-5 sm:grid-cols-2">
                <Field
                  name="latitude"
                  label="Latitude (optional)"
                  type="number"
                  min={-90}
                  max={90}
                  step="any"
                  defaultValue={existing?.location?.latitude}
                />
                <Field
                  name="longitude"
                  label="Longitude (optional)"
                  type="number"
                  min={-180}
                  max={180}
                  step="any"
                  defaultValue={existing?.location?.longitude}
                />
              </div>
            </div>
          </fieldset>
          <fieldset
            data-step="1"
            hidden={step !== 1}
            className={step === 1 ? "grid gap-5" : "hidden"}
          >
            <legend className="sr-only">Household members</legend>
            <Field
              name="family_size"
              label="Total household members, including the household head"
              type="number"
              min={1}
              max={100}
              required
              defaultValue={existing?.family_size}
            />
            <div className="grid gap-5 sm:grid-cols-2">
              {memberFields.map(([name, label]) => (
                <Field
                  key={name}
                  name={name}
                  label={label}
                  type="number"
                  min={0}
                  max={100}
                  required
                  defaultValue={existing?.[name] ?? 0}
                />
              ))}
            </div>
            <p className="text-xs leading-6 text-muted">
              Age groups are separate. Disability and pregnancy counts may
              overlap with age groups. Each count must be within the total
              household size.
            </p>
            <label className="flex items-center gap-3 rounded-lg bg-paper p-4 text-sm">
              <input
                type="checkbox"
                name="urgent_medical"
                defaultChecked={existing?.urgent_medical}
                className="accent-brand"
              />
              A household member has an urgent medical need
            </label>
            <p className="text-xs leading-6 text-muted">
              These factors contribute to an advisory vulnerability score.
              Registration is reviewed by an administrator.
            </p>
          </fieldset>
          <fieldset
            data-step="2"
            hidden={step !== 2}
            className={step === 2 ? "grid gap-5" : "hidden"}
          >
            <legend className="sr-only">Damage and relief needs</legend>
            <Field
              name="incident_date"
              label="Date of flood incident"
              type="date"
              required
              defaultValue={existing?.incident_date}
            />
            <div className="grid gap-3 sm:grid-cols-2">
              {damageFields.map(([name, label]) => (
                <label
                  key={name}
                  className="flex items-center gap-3 rounded-lg border border-line p-4 text-sm"
                >
                  <input
                    type="checkbox"
                    name={name}
                    defaultChecked={existing?.[name]}
                    className="accent-brand"
                  />
                  {label}
                </label>
              ))}
            </div>
            <TextArea
              name="damage_details"
              label="Describe the flood damage and current living conditions"
              defaultValue={existing?.damage_details}
              required
              minLength={10}
              maxLength={2000}
            />
            <NeedChoices
              name="required_items"
              label="Required relief items (select at least one)"
              selected={existing?.required_items}
            />
            <TextArea
              name="request_details"
              label="Additional relief request details (optional)"
              defaultValue={existing?.request_details}
              maxLength={2000}
            />
          </fieldset>
          {step === 3 && (
            <div className="grid gap-5">
              <p className="text-sm leading-7 text-muted">
                Check the information below. You can return to any earlier step
                before submitting. Your registration will enter administrator
                review.
              </p>
              <dl className="grid gap-5 rounded-xl bg-paper p-5 text-sm sm:grid-cols-2">
                {[
                  ["Household head", summary.head_name],
                  ["District", summary.district],
                  ["Province / territory", summary.province],
                  ["Household members", summary.family_size],
                  ...memberFields.map(([name, label]) => [
                    label,
                    summary[name],
                  ]),
                  [
                    "Urgent medical need",
                    summary.urgent_medical ? "Yes" : "No",
                  ],
                  ...damageFields.map(([name, label]) => [
                    label,
                    summary[name] ? "Yes" : "No",
                  ]),
                  ["Incident date", summary.incident_date],
                  ["Contact", summary.phone],
                  ["Address", summary.address],
                ].map(([label, value]) => (
                  <div key={String(label)}>
                    <dt className="text-xs text-muted">{String(label)}</dt>
                    <dd className="mt-2 break-words font-semibold">
                      {String(value || "—")}
                    </dd>
                  </div>
                ))}
              </dl>
              <div className="rounded-xl bg-paper p-5 text-sm leading-7">
                <h3 className="font-semibold">Damage and relief needs</h3>
                <p className="mt-2 whitespace-pre-wrap">
                  {String(summary.damage_details || "")}
                </p>
                <p className="mt-3 capitalize">
                  Required items: {summaryNeeds.join(", ")}
                </p>
                {summary.request_details && (
                  <p className="mt-3 whitespace-pre-wrap">
                    {String(summary.request_details)}
                  </p>
                )}
              </div>
              <p className="text-xs leading-6 text-muted">
                Your details are available to the submitting account and
                authorized administrators. A private tracking reference will be
                available after submission. Verification does not promise an aid
                allocation.
              </p>
            </div>
          )}
        </fieldset>
        <div className="mt-6">
          <Notice error={error} />
        </div>
        <div className="mt-6 flex flex-wrap justify-between gap-3 border-t border-line pt-6">
          <Button
            type="button"
            variant="secondary"
            disabled={step === 0 || busy}
            onClick={() => move(step - 1)}
          >
            Previous step
          </Button>
          <Button type="submit" busy={busy}>
            {step === 3 ? "Submit for verification" : "Continue"}
            <ArrowRight size={15} />
          </Button>
        </div>
      </form>
    </div>
  );
}

export function HouseholdRegistration() {
  const { user } = useAuth();
  if (!user || !permitted.includes(user.role))
    return <Navigate to="/workspace" replace />;
  return <RegistrationForm />;
}

function ReviewForm({
  record,
  saved,
}: {
  record: Household;
  saved: (record: Household) => void;
}) {
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const inReview = record.status === "under_review";
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const values = new FormData(event.currentTarget);
    try {
      saved(
        await api<Household>(`/households/${record.id}/review`, {
          method: "POST",
          body: JSON.stringify({
            version: record.version,
            status: inReview ? values.get("status") : "under_review",
            note: values.get("note"),
            duplicates_reviewed: values.has("duplicates_reviewed"),
          }),
        }),
      );
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="card p-6">
      <h2 className="text-lg font-semibold">Administrator verification</h2>
      <p className="mt-2 text-sm leading-6 text-muted">
        {inReview
          ? "Check the household information and any duplicate candidates before recording your decision."
          : "Start or reopen review to record a verification decision. The record is locked for edits while it is under review."}
      </p>
      <form className="mt-5 grid gap-5" onSubmit={submit}>
        <fieldset disabled={busy} className="grid gap-5">
          {inReview && (
            <Select name="status" label="Decision" defaultValue="needs_changes">
              <option value="needs_changes">Request corrections</option>
              <option value="verified">Verify household</option>
              <option value="rejected">Reject registration</option>
            </Select>
          )}
          <TextArea
            name="note"
            label="Review note (visible to the submitting account)"
            required
            minLength={5}
            maxLength={2000}
          />
          {inReview && Boolean(record.duplicate_candidates?.total) && (
            <label className="flex items-start gap-3 text-sm leading-6">
              <input
                type="checkbox"
                name="duplicates_reviewed"
                className="mt-1 accent-brand"
              />
              I reviewed the potential duplicate records and explained my
              findings in the note.
            </label>
          )}
        </fieldset>
        <Notice error={error} />
        <Button type="submit" busy={busy}>
          {inReview ? "Save verification decision" : "Start / reopen review"}
        </Button>
      </form>
    </section>
  );
}

export function HouseholdDetail({ edit = false }: { edit?: boolean }) {
  const { id } = useParams();
  const { user } = useAuth();
  const [record, setRecord] = useState<Household | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!user || !permitted.includes(user.role)) return;
    let ignore = false;
    setLoading(true);
    setError(null);
    setRecord(null);
    setCopied(false);
    api<Household>(`/households/${id}`)
      .then((result) => {
        if (!ignore) setRecord(result);
      })
      .catch((e) => {
        if (!ignore) setError(e);
      })
      .finally(() => {
        if (!ignore) setLoading(false);
      });
    return () => {
      ignore = true;
    };
  }, [id, user, reload, edit]);
  if (!user || !permitted.includes(user.role))
    return <Navigate to="/workspace" replace />;
  if (loading) return <p role="status">Loading household details…</p>;
  if (error || !record)
    return (
      <div className="grid gap-5">
        <Notice error={error || new Error("Household record not found.")} />
        <Button onClick={() => setReload((value) => value + 1)}>
          Try again
        </Button>
        <Link to="/workspace/households">Back to records</Link>
      </div>
    );
  const editable = ["submitted", "needs_changes"].includes(record.status);
  if (edit)
    return editable ? (
      <RegistrationForm
        key={`${record.id}-${record.version}`}
        existing={record}
      />
    ) : (
      <div className="grid gap-5">
        <Notice
          error={
            new Error(
              "This record is currently locked for review. Changes are allowed when submitted or returned for corrections.",
            )
          }
        />
        <Link to={`/workspace/households/${record.id}`} className="text-brand">
          Return to household details
        </Link>
      </div>
    );
  return (
    <div className="grid gap-6">
      <Link
        to="/workspace/households"
        className="inline-flex items-center gap-2 text-sm text-brand"
      >
        <ArrowLeft size={16} />
        All household records
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="eyebrow text-brand">Household record</p>
          <h1 className="mt-2 text-3xl font-semibold">{record.head_name}</h1>
          <p className="mt-3 text-sm text-muted">
            {record.district}, {record.province} · CNIC {record.cnic_masked}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <StatusBadge status={record.status} />
          <Button
            variant="secondary"
            onClick={() => setReload((value) => value + 1)}
          >
            Refresh
          </Button>
          {editable && (
            <Link
              className="button"
              to={`/workspace/households/${record.id}/edit`}
            >
              Edit household
            </Link>
          )}
        </div>
      </div>
      <Notice>{statusDescriptions[record.status]}</Notice>
      <section className="card p-6">
        <h2 className="font-semibold">Private request tracking</h2>
        <p className="mt-2 text-sm text-muted">
          Save this reference to check status on the public portal. Keep it
          private.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <code className="break-all rounded-lg bg-paper px-3 py-3 text-sm select-all">
            {record.tracking_reference}
          </code>
          <Button
            variant="secondary"
            onClick={() => {
              if (navigator.clipboard) {
                void navigator.clipboard
                  .writeText(record.tracking_reference)
                  .then(() => setCopied(true))
                  .catch(() => setCopied(false));
              }
            }}
          >
            {copied ? "Copied" : "Copy reference"}
          </Button>
          <Link to="/#track" className="text-sm font-semibold text-brand">
            Open public tracking
          </Link>
        </div>
      </section>
      <div className="grid items-start gap-6 xl:grid-cols-2">
        <section className="card p-6">
          <h2 className="text-lg font-semibold">Household information</h2>
          <dl className="mt-5 grid gap-5 text-sm sm:grid-cols-2">
            {[
              ["Contact number", record.phone],
              ["Family size", record.family_size],
              ...memberFields.map(([name, label]) => [label, record[name]]),
              ["Urgent medical need", record.urgent_medical ? "Yes" : "No"],
              ["Displaced", record.displaced ? "Yes" : "No"],
              ["Incident date", record.incident_date],
            ].map(([label, value]) => (
              <div key={String(label)}>
                <dt className="text-xs text-muted">{String(label)}</dt>
                <dd className="mt-2 font-semibold">{String(value)}</dd>
              </div>
            ))}
          </dl>
          <h3 className="mt-6 text-xs text-muted">Address</h3>
          <p className="mt-2 whitespace-pre-wrap text-sm leading-6">
            {record.address}
          </p>
          {record.location && (
            <p className="mt-3 text-xs text-muted">
              Coordinates: {record.location.latitude},{" "}
              {record.location.longitude}
            </p>
          )}
        </section>
        <section className="card p-6">
          <h2 className="text-lg font-semibold">Advisory assessment</h2>
          <p className="mt-3 text-sm leading-6 text-muted">
            A transparent registration assessment for human review. It does not
            determine aid allocation.
          </p>
          <div className="mt-5 grid grid-cols-2 gap-5">
            <div className="rounded-xl bg-mint p-5">
              <p className="text-xs text-brand">Vulnerability score</p>
              <p className="mt-2 text-3xl font-semibold text-brand">
                {record.assessment.vulnerability_score}
                <span className="text-sm"> / 100</span>
              </p>
            </div>
            <div className="rounded-xl bg-paper p-5">
              <p className="text-xs text-muted">Damage classification</p>
              <p className="mt-2 font-semibold">
                {record.assessment.damage_severity}
              </p>
            </div>
          </div>
          <ul className="mt-5 grid gap-3 text-sm">
            {record.assessment.factors.length ? (
              record.assessment.factors.map((factor) => (
                <li className="flex justify-between gap-3" key={factor.factor}>
                  <span className="capitalize">
                    {factor.factor.replaceAll("_", " ")}
                  </span>
                  <strong>+{factor.points}</strong>
                </li>
              ))
            ) : (
              <li className="text-muted">
                No scored vulnerability factors were reported.
              </li>
            )}
          </ul>
          <p className="mt-5 text-xs text-muted">
            Assessment policy: {record.assessment.policy_version}. Each reported
            factor contributes once; total capped at 100.
          </p>
          <p className="mt-3 text-xs text-muted">
            Damage basis: {record.assessment.damage_basis.replaceAll("_", " ")}.
          </p>
        </section>
      </div>
      <section className="card p-6">
        <h2 className="text-lg font-semibold">Damage and relief needs</h2>
        <div className="mt-4 flex flex-wrap gap-2">
          {damageFields.map(([name, label]) => (
            <span className="rounded-lg bg-paper px-3 py-2 text-xs" key={name}>
              {label}: {record[name] ? "Yes" : "No"}
            </span>
          ))}
        </div>
        <p className="mt-4 whitespace-pre-wrap text-sm leading-7">
          {record.damage_details}
        </p>
        <h3 className="mt-5 text-xs font-semibold text-muted">
          Required items
        </h3>
        <div className="mt-3 flex flex-wrap gap-2">
          {record.required_items.map((need) => (
            <span className="badge capitalize" key={need}>
              {need}
            </span>
          ))}
        </div>
        {record.request_details && (
          <p className="mt-4 whitespace-pre-wrap text-sm leading-7">
            {record.request_details}
          </p>
        )}
      </section>
      {user.role === "Admin" && (
        <section className="card p-6">
          <h2 className="text-lg font-semibold">Potential duplicate records</h2>
          <p className="mt-2 text-sm leading-6 text-muted">
            Shared contact details or matching name, family size, and district
            flag a record for review. Matches are not proof of duplicate
            registration.
          </p>
          {record.duplicate_candidates?.total ? (
            <>
              <p className="mt-4 text-sm font-semibold">
                {record.duplicate_candidates.total} potential matches (showing
                up to 20)
              </p>
              <ul className="mt-4 grid gap-3">
                {record.duplicate_candidates.items.map((item) => (
                  <li
                    key={item.id}
                    className="rounded-lg border border-amber-200 bg-amber-50 p-4"
                  >
                    <Link
                      to={`/workspace/households/${item.id}`}
                      className="text-sm font-semibold underline"
                    >
                      {item.head_name} · {item.cnic_masked}
                    </Link>
                    <p className="mt-2 text-xs">
                      {item.reason} · {statusLabels[item.status]}
                    </p>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="mt-4 text-sm text-brand">
              No potential matches found by the current checks.
            </p>
          )}
        </section>
      )}
      <div className="grid items-start gap-6 xl:grid-cols-2">
        <section className="card p-6">
          <h2 className="text-lg font-semibold">Verification history</h2>
          <ol className="mt-6 grid gap-6">
            {record.history.map((event) => (
              <li key={event.version} className="border-l-2 border-line pl-4">
                <StatusBadge status={event.status} />
                <p className="mt-3 whitespace-pre-wrap text-sm leading-6">
                  {event.note}
                </p>
                <p className="mt-2 text-xs text-muted">{dateTime(event.at)}</p>
              </li>
            ))}
          </ol>
        </section>
        {user.role === "Admin" && (
          <ReviewForm
            key={`${record.id}-${record.version}`}
            record={record}
            saved={setRecord}
          />
        )}
      </div>
    </div>
  );
}
