export type ContentKind = "announcements" | "camps" | "areas";
export type Need = "food" | "water" | "medical" | "shelter" | "hygiene";
export const needs: Need[] = ["food", "water", "medical", "shelter", "hygiene"];
export type HouseholdStatus =
  "submitted" | "under_review" | "needs_changes" | "verified" | "rejected";
export const statusLabels: Record<HouseholdStatus, string> = {
  submitted: "Submitted",
  under_review: "Under review",
  needs_changes: "Changes requested",
  verified: "Verified",
  rejected: "Rejected",
};
export const statusDescriptions: Record<HouseholdStatus, string> = {
  submitted: "Your household registration is waiting for review.",
  under_review: "An administrator is reviewing your household registration.",
  needs_changes:
    "Sign in and open your household record to read the requested corrections.",
  verified:
    "Your household registration has been verified. This does not confirm an aid allocation or delivery.",
  rejected:
    "Your registration was not approved. Sign in to read the review note.",
};
export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
}
export interface Coordinates {
  latitude: number;
  longitude: number;
}
interface Publication {
  id: string;
  version: number;
  kind: ContentKind;
  published: boolean;
  source: string;
  source_url: string;
  created_at: string;
  updated_at: string;
}
export interface Announcement extends Publication {
  kind: "announcements";
  title: string;
  body: string;
  district: string;
  severity: "information" | "warning" | "critical";
  starts_at: string;
  expires_at: string;
}
export interface Camp extends Publication {
  kind: "camps";
  name: string;
  province: string;
  district: string;
  address: string;
  location: Coordinates;
  contact: string;
  services: Need[];
  status: "open" | "full" | "closed";
  capacity: number;
  occupancy: number;
  available_places: number;
  notes: string;
}
export interface AffectedArea extends Publication {
  kind: "areas";
  name: string;
  province: string;
  district: string;
  severity: "watch" | "warning" | "severe";
  summary: string;
  guidance: string;
  reported_at: string;
  expires_at: string;
}
export type PortalContent = Announcement | Camp | AffectedArea;
export interface Assessment {
  policy_version: string;
  vulnerability_score: number;
  factors: { factor: string; points: number }[];
  damage_severity: string;
  damage_basis: string;
  advisory: boolean;
}
export interface HouseholdFields {
  head_name: string;
  phone: string;
  province: string;
  district: string;
  address: string;
  location: Coordinates | null;
  family_size: number;
  young_children: number;
  elderly_members: number;
  disabled_members: number;
  pregnant_members: number;
  urgent_medical: boolean;
  water_entered_home: boolean;
  structural_damage: boolean;
  home_destroyed: boolean;
  displaced: boolean;
  incident_date: string;
  damage_details: string;
  required_items: Need[];
  request_details: string;
}
export interface Household extends HouseholdFields {
  id: string;
  version: number;
  cnic_masked: string;
  status: HouseholdStatus;
  created_at: string;
  updated_at: string;
  tracking_reference: string;
  assessment: Assessment;
  history: {
    status: HouseholdStatus;
    note: string;
    at: string;
    version: number;
  }[];
  duplicate_candidates?: {
    total: number;
    items: {
      id: string;
      head_name: string;
      cnic_masked: string;
      district: string;
      status: HouseholdStatus;
      reason: string;
    }[];
  };
}
export interface TrackingResult {
  status: HouseholdStatus;
  created_at: string;
  updated_at: string;
  history: { status: HouseholdStatus; at: string }[];
}
export type HouseholdSummary = Pick<
  Household,
  | "id"
  | "head_name"
  | "district"
  | "family_size"
  | "cnic_masked"
  | "status"
  | "version"
  | "created_at"
  | "updated_at"
>;
export function dateTime(value: string) {
  return (
    new Intl.DateTimeFormat("en-PK", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Asia/Karachi",
    }).format(new Date(value)) + " PKT"
  );
}
