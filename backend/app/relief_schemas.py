"""Validated inputs for proposal modules 2 and 3."""

import re
from datetime import date, timedelta, timezone
from typing import Annotated, Literal

from pydantic import (
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    field_validator,
    model_validator,
)

from app.database import now

Text = Annotated[str, Field(min_length=2, max_length=100)]
Count = Annotated[int, Field(strict=True, ge=0, le=100)]
Need = Literal["food", "water", "medical", "shelter", "hygiene"]
Status = Literal["submitted", "under_review", "needs_changes", "verified", "rejected"]
ContentKind = Literal["announcements", "camps", "areas"]


class ReliefInput(BaseModel):
    model_config = ConfigDict(
        extra="forbid", str_strip_whitespace=True, allow_inf_nan=False
    )


class AssessmentPolicy(ReliefInput):
    version: Text = "household-v1"
    young_children: int = Field(15, ge=0, le=100)
    elderly_members: int = Field(15, ge=0, le=100)
    disabled_members: int = Field(25, ge=0, le=100)
    pregnant_members: int = Field(15, ge=0, le=100)
    urgent_medical: int = Field(30, ge=0, le=100)
    # Labels are configurable; precedence is destroyed > structural > water > none.
    destroyed_label: Text = "Destroyed"
    structural_label: Text = "Severe"
    water_label: Text = "Moderate"
    none_label: Text = "No reported housing damage"


class Coordinates(ReliefInput):
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)


class HouseholdInput(ReliefInput):
    head_name: Text
    cnic: str = Field(min_length=13, max_length=15)
    phone: str = Field(min_length=7, max_length=25)
    province: Text
    district: Text
    address: str = Field(min_length=5, max_length=500)
    location: Coordinates | None = None
    family_size: int = Field(strict=True, ge=1, le=100)
    young_children: Count = 0
    elderly_members: Count = 0
    disabled_members: Count = 0
    pregnant_members: Count = 0
    urgent_medical: bool = False
    water_entered_home: bool = False
    structural_damage: bool = False
    home_destroyed: bool = False
    displaced: bool = False
    incident_date: date
    damage_details: str = Field(min_length=10, max_length=2000)
    required_items: list[Need] = Field(min_length=1, max_length=5)
    request_details: str = Field(default="", max_length=2000)

    @field_validator("cnic")
    @classmethod
    def validate_cnic(cls, value):
        if value is None:
            return value
        if not re.fullmatch(r"(?:[0-9]{13}|[0-9]{5}-[0-9]{7}-[0-9])", value):
            raise ValueError(
                "Use 13 CNIC digits, optionally separated into groups of 5, 7 and 1 by hyphens."
            )
        value = value.replace("-", "")
        if len(set(value)) == 1:
            raise ValueError("Enter a valid CNIC format.")
        return value

    @field_validator("phone")
    @classmethod
    def validate_phone(cls, value):
        if not re.fullmatch(r"\+?[0-9 ()-]+", value):
            raise ValueError("Enter a valid contact number.")
        digits = re.sub(r"[^0-9]", "", value)
        if not 7 <= len(digits) <= 15:
            raise ValueError("Contact numbers must contain 7 to 15 digits.")
        # Normalize Pakistan's local/international prefixes for duplicate checks.
        if digits.startswith("0092"):
            digits = digits[2:]
        elif digits.startswith("0") and len(digits) == 11:
            digits = "92" + digits[1:]
        return "+" + digits

    @field_validator("incident_date")
    @classmethod
    def not_future(cls, value):
        if value > now().astimezone(timezone(timedelta(hours=5))).date():
            raise ValueError("The incident date cannot be in the future.")
        return value

    @model_validator(mode="after")
    def validate_members(self):
        for field in (
            "young_children",
            "elderly_members",
            "disabled_members",
            "pregnant_members",
        ):
            if getattr(self, field) > self.family_size:
                raise ValueError(
                    f"{field.replace('_', ' ')} cannot exceed family size."
                )
        if self.young_children + self.elderly_members > self.family_size:
            raise ValueError(
                "Children under 5 and adults aged 60+ cannot exceed family size together."
            )
        if len(set(self.required_items)) != len(self.required_items):
            raise ValueError("Select each relief item only once.")
        return self


class HouseholdEdit(HouseholdInput):
    # Empty CNIC is deliberately not accepted; omission preserves the existing identity.
    cnic: str | None = Field(default=None, min_length=13, max_length=15)
    version: int = Field(strict=True, ge=1)


class Review(ReliefInput):
    version: int = Field(strict=True, ge=1)
    status: Status
    note: str = Field(min_length=5, max_length=2000)
    duplicates_reviewed: bool = False


class TrackingInput(ReliefInput):
    reference: str = Field(
        min_length=36, max_length=36, pattern=r"^RHM-[A-Fa-f0-9]{32}$"
    )


class Publication(ReliefInput):
    published: bool = False
    source: str = Field(min_length=2, max_length=200)
    source_url: str = Field(default="", max_length=1000)

    @field_validator("source_url")
    @classmethod
    def safe_source(cls, value):
        from urllib.parse import urlsplit

        if value:
            parsed = urlsplit(value)
            if (
                parsed.scheme != "https"
                or not parsed.hostname
                or parsed.username
                or parsed.password
            ):
                raise ValueError("Source links must be HTTPS URLs without credentials.")
        return value


class Announcement(Publication):
    title: str = Field(min_length=5, max_length=160)
    body: str = Field(min_length=10, max_length=4000)
    district: str = Field(default="", max_length=100)
    severity: Literal["information", "warning", "critical"] = "information"
    starts_at: AwareDatetime
    expires_at: AwareDatetime

    @model_validator(mode="after")
    def dates(self):
        if self.expires_at <= self.starts_at:
            raise ValueError("Expiry must be after the announcement start.")
        return self


class Camp(Publication):
    name: Text
    province: Text
    district: Text
    address: str = Field(min_length=5, max_length=500)
    location: Coordinates
    contact: str = Field(min_length=7, max_length=100)
    services: list[Need] = Field(min_length=1, max_length=5)
    status: Literal["open", "full", "closed"] = "open"
    capacity: int = Field(strict=True, ge=1, le=100000)
    occupancy: int = Field(strict=True, ge=0, le=100000)
    notes: str = Field(default="", max_length=2000)

    @model_validator(mode="after")
    def valid_capacity(self):
        if self.occupancy > self.capacity:
            raise ValueError("Occupancy cannot exceed capacity.")
        if len(set(self.services)) != len(self.services):
            raise ValueError("Select each service only once.")
        return self


class AffectedArea(Publication):
    name: Text
    province: Text
    district: Text
    severity: Literal["watch", "warning", "severe"]
    summary: str = Field(min_length=10, max_length=3000)
    guidance: str = Field(min_length=10, max_length=3000)
    reported_at: AwareDatetime
    expires_at: AwareDatetime

    @model_validator(mode="after")
    def dates(self):
        if self.expires_at <= self.reported_at:
            raise ValueError("Expiry must be after the report time.")
        return self


class ContentWrite(ReliefInput):
    version: int | None = Field(default=None, strict=True, ge=1)
    data: dict
