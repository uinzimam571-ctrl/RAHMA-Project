import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  BellRing,
  MapPin,
  Search,
  ShieldCheck,
} from "lucide-react";
import { api } from "../api";
import { useAuth } from "../auth";
import { Brand, Button, Field, Notice } from "../components";
import { Pagination, Select, StatusBadge } from "../relief-components";
import type {
  ContentKind,
  Page,
  PortalContent,
  TrackingResult,
} from "../relief";
import { dateTime, needs, statusDescriptions, statusLabels } from "../relief";

export function InformationCard({ item }: { item: PortalContent }) {
  return (
    <article className="card flex h-full flex-col p-6">
      <div className="mb-4 flex flex-wrap gap-2">
        <span className="badge">
          {item.kind === "camps" ? item.status : item.severity}
        </span>
        <span className="text-xs text-muted self-center">
          {item.district || "All districts"}
        </span>
      </div>
      <h3 className="text-lg font-semibold">
        {item.kind === "announcements" ? item.title : item.name}
      </h3>
      {item.kind === "announcements" && (
        <>
          <p className="mt-3 whitespace-pre-wrap text-sm leading-7">
            {item.body}
          </p>
          <p className="mt-4 text-xs text-muted">
            Valid until {dateTime(item.expires_at)}
          </p>
        </>
      )}
      {item.kind === "areas" && (
        <>
          <p className="mt-3 whitespace-pre-wrap text-sm leading-7">
            {item.summary}
          </p>
          <div className="mt-4 rounded-lg bg-paper p-4">
            <p className="eyebrow text-brand">Local guidance</p>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-6">
              {item.guidance}
            </p>
          </div>
          <p className="mt-4 text-xs text-muted">
            Reported {dateTime(item.reported_at)} · Valid until{" "}
            {dateTime(item.expires_at)}
          </p>
        </>
      )}
      {item.kind === "camps" && (
        <>
          <p className="mt-3 text-sm leading-6">
            {item.address}, {item.district}, {item.province}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {item.services.map((service) => (
              <span
                key={service}
                className="rounded bg-paper px-2 py-1 text-xs capitalize"
              >
                {service}
              </span>
            ))}
          </div>
          <p className="mt-4 text-sm">
            <strong>{item.available_places}</strong> reported places available ·{" "}
            {item.occupancy} / {item.capacity} occupied
          </p>
          <p className="mt-2 text-sm">Contact: {item.contact}</p>
          {item.notes && (
            <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-muted">
              {item.notes}
            </p>
          )}
          <a
            className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-brand"
            target="_blank"
            rel="noopener noreferrer"
            href={`https://www.openstreetmap.org/?mlat=${item.location.latitude}&mlon=${item.location.longitude}#map=16/${item.location.latitude}/${item.location.longitude}`}
          >
            <MapPin size={16} />
            View camp location
            <span className="sr-only"> (opens a new tab)</span>
          </a>
        </>
      )}
      <div className="mt-auto pt-5 text-xs leading-6 text-muted">
        <p>
          Source:{" "}
          {item.source_url ? (
            <a
              href={item.source_url}
              target="_blank"
              rel="noopener noreferrer"
              className="underline"
            >
              {item.source}
            </a>
          ) : (
            item.source
          )}
        </p>
        <p>Updated {dateTime(item.updated_at)}</p>
      </div>
    </article>
  );
}

function Tracking() {
  const [result, setResult] = useState<TrackingResult | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  async function track(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setResult(null);
    const reference = String(
      new FormData(event.currentTarget).get("reference") || "",
    ).trim();
    try {
      setResult(
        await api<TrackingResult>("/public/track", {
          method: "POST",
          body: JSON.stringify({ reference }),
        }),
      );
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section id="track" className="card scroll-mt-6 p-6 sm:p-8">
      <div className="grid gap-8 lg:grid-cols-2">
        <div>
          <p className="eyebrow text-brand">Follow your request</p>
          <h2 className="mt-3 text-2xl font-semibold">Help request tracking</h2>
          <p className="mt-3 text-sm leading-7 text-muted">
            Use the private reference from your household registration to check
            its verification progress. Sign in to view details or respond to
            requested changes.
          </p>
          <form className="mt-6 grid gap-4" onSubmit={track}>
            <Field
              name="reference"
              label="Private tracking reference"
              placeholder="RHM-…"
              minLength={36}
              maxLength={36}
              required
              autoComplete="off"
              spellCheck={false}
            />
            <Button type="submit" busy={busy}>
              <Search size={16} />
              Track request
            </Button>
          </form>
          <div className="mt-4">
            <Notice error={error} />
          </div>
        </div>
        <div className="rounded-xl bg-paper p-6" aria-live="polite">
          {result ? (
            <>
              <StatusBadge status={result.status} />
              <p className="mt-4 text-sm leading-6">
                {statusDescriptions[result.status]}
              </p>
              <ol className="mt-6 grid gap-4">
                {result.history.map((entry, index) => (
                  <li className="border-l-2 border-brand pl-4" key={index}>
                    <p className="text-sm font-semibold">
                      {statusLabels[entry.status]}
                    </p>
                    <time className="mt-1 block text-xs text-muted">
                      {dateTime(entry.at)}
                    </time>
                  </li>
                ))}
              </ol>
            </>
          ) : (
            <div className="grid h-full content-center gap-4">
              <ShieldCheck className="text-brand" size={32} />
              <p className="text-sm leading-7 text-muted">
                Your name, identity number, address, and medical information are
                kept out of public tracking results. Keep your reference
                private.
              </p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

export default function PublicPortal() {
  const { user } = useAuth();
  useEffect(() => { document.title = "Relief information · RAHMA"; }, []);
  const [kind, setKind] = useState<ContentKind>("announcements");
  const [district, setDistrict] = useState("");
  const [service, setService] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Page<PortalContent> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(
      () => setRefresh((value) => value + 1),
      60000,
    );
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    let ignore = false;
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({
      district,
      page: String(page),
      page_size: "6",
    });
    if (kind === "camps") {
      if (service) params.set("service", service);
      if (status) params.set("status", status);
    }
    api<Page<PortalContent>>(`/public/${kind}?${params}`)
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
  }, [kind, district, service, status, page, refresh]);
  return (
    <div className="min-h-screen bg-paper">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-5 px-5 py-5 sm:px-8">
          <Brand />
          <nav
            aria-label="Public navigation"
            className="flex flex-wrap items-center gap-5 text-sm"
          >
            <a href="#information">Relief information</a>
            <a href="#track">Track a request</a>
            <Link className="button" to={user ? "/workspace" : "/login"}>
              {user ? "My workspace" : "Sign in"}
              <ArrowRight size={15} />
            </Link>
          </nav>
        </div>
      </header>
      <main className="mx-auto grid max-w-7xl gap-10 px-5 py-8 sm:px-8">
        <section className="welcome-card">
          <div className="max-w-2xl">
            <p className="eyebrow text-emerald-200">
              RAHMA · Public information portal
            </p>
            <h1 className="mt-4 text-3xl font-semibold leading-tight text-white sm:text-5xl">
              Find support.
              <br />
              Stay informed.
            </h1>
            <p className="mt-5 text-sm leading-7 text-emerald-50/85">
              Emergency announcements, relief camp information, and updates for
              flood-affected communities across Pakistan.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <a
                href="#information"
                className="button bg-white! text-brand! border-white!"
              >
                Explore relief information
              </a>
              <Link
                to={
                  !user
                    ? "/signup"
                    : ["Household", "Volunteer", "Admin"].includes(user.role)
                      ? "/workspace/households/new"
                      : "/workspace"
                }
                className="inline-flex items-center gap-2 rounded-lg border border-white/30 px-5 py-3 text-xs font-semibold text-white"
              >
                {user &&
                !["Household", "Volunteer", "Admin"].includes(user.role)
                  ? "Open your workspace"
                  : "Register a household"}
                <ArrowRight size={15} />
              </Link>
            </div>
          </div>
          <BellRing
            size={90}
            strokeWidth={1}
            className="hidden shrink-0 text-emerald-200/60 md:block"
          />
        </section>
        <section id="information" className="scroll-mt-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="eyebrow text-brand">Community updates</p>
              <h2 className="mt-2 text-2xl font-semibold">
                Relief information
              </h2>
              <p className="mt-2 text-sm text-muted">
                Published by RAHMA administrators. Check each source and update
                time.
              </p>
            </div>
            <Button
              variant="secondary"
              busy={loading}
              onClick={() => setRefresh((value) => value + 1)}
            >
              Refresh updates
            </Button>
          </div>
          <div
            className="mt-6 flex flex-wrap gap-2"
            aria-label="Information categories"
          >
            {(
              [
                ["announcements", "Emergency announcements"],
                ["camps", "Relief camp finder"],
                ["areas", "Affected areas"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                onClick={() => {
                  setKind(value);
                  setPage(1);
                  setData(null);
                }}
                aria-pressed={kind === value}
                className={`rounded-lg border px-4 py-3 text-sm font-semibold ${kind === value ? "border-brand bg-brand text-white" : "border-line bg-white"}`}
              >
                {label}
              </button>
            ))}
          </div>
          <form
            className="my-5 flex flex-wrap items-end gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              setDistrict(
                String(
                  new FormData(event.currentTarget).get("district") || "",
                ).trim(),
              );
              setPage(1);
            }}
          >
            <div className="min-w-48 flex-1">
              <Field
                name="district"
                label="District"
                placeholder="All districts"
                maxLength={100}
              />
            </div>
            {kind === "camps" && (
              <>
                <Select
                  label="Service"
                  value={service}
                  onChange={(e) => {
                    setService(e.target.value);
                    setPage(1);
                  }}
                >
                  <option value="">All services</option>
                  {needs.map((need) => (
                    <option key={need} value={need}>
                      {need}
                    </option>
                  ))}
                </Select>
                <Select
                  label="Camp status"
                  value={status}
                  onChange={(e) => {
                    setStatus(e.target.value);
                    setPage(1);
                  }}
                >
                  <option value="">All statuses</option>
                  <option value="open">Open</option>
                  <option value="full">Full</option>
                  <option value="closed">Closed</option>
                </Select>
              </>
            )}
            <Button type="submit" variant="secondary">
              Find information
            </Button>
          </form>
          {kind === "camps" && (
            <p className="mb-5 text-xs leading-6 text-muted">
              Capacity figures are the latest published reports. Contact the
              camp to confirm availability before travelling.
            </p>
          )}
          <Notice error={error} />
          {loading ? (
            <p role="status" className="card py-16 text-center text-muted">
              Loading published information…
            </p>
          ) : data?.items.length ? (
            <div className="grid items-stretch gap-5 md:grid-cols-2 xl:grid-cols-3">
              {data.items.map((item) => (
                <InformationCard key={item.id} item={item} />
              ))}
            </div>
          ) : (
            !error && (
              <div className="card px-6 py-16 text-center">
                <MapPin className="mx-auto mb-4 text-brand" />
                <h3 className="font-semibold">
                  No published information matches these filters
                </h3>
                <p className="mt-3 text-sm text-muted">
                  Try another district or check back for updates. An empty
                  listing does not mean an area is safe.
                </p>
              </div>
            )
          )}
          {data && (
            <Pagination
              page={page}
              total={data.total}
              size={6}
              loading={loading}
              change={setPage}
            />
          )}
        </section>
        <Tracking />
      </main>
      <footer className="border-t border-line px-5 py-7 text-center text-xs text-muted">
        RAHMA · Intelligent Flood Response Network
      </footer>
    </div>
  );
}
