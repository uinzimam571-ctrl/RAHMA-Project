"""Household registration, advisory assessment, private tracking and human review."""

import hashlib
import hmac
import re
import secrets
import unicodedata
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pymongo.errors import DuplicateKeyError

from app.database import now
from app.relief_schemas import (
    HouseholdEdit,
    HouseholdInput,
    Review,
    Status,
    TrackingInput,
)
from app.security import administrator, current_user, rate_limit

router = APIRouter(tags=["Household registration"])
TRANSITIONS = {
    "submitted": {"under_review"},
    "under_review": {"verified", "rejected", "needs_changes"},
    "verified": {"under_review"},
    "rejected": {"under_review"},
    "needs_changes": {"under_review"},
}


def normalized(value):
    return " ".join(unicodedata.normalize("NFKC", value).casefold().split())


def cnic_hash(request, cnic):
    # A keyed digest prevents offline enumeration of the 13-digit identity space.
    settings = request.app.state.settings
    secret = (
        (settings.household_identity_key or settings.jwt_secret)
        .get_secret_value()
        .encode()
    )
    return hmac.new(
        secret, ("household-cnic:" + cnic).encode(), hashlib.sha256
    ).hexdigest()


def assess(data, policy):
    factors = []
    for field in (
        "young_children",
        "elderly_members",
        "disabled_members",
        "pregnant_members",
        "urgent_medical",
    ):
        if data[field]:
            factors.append({"factor": field, "points": getattr(policy, field)})
    if data["home_destroyed"]:
        damage, basis = policy.destroyed_label, "home_destroyed"
    elif data["structural_damage"]:
        damage, basis = policy.structural_label, "structural_damage"
    elif data["water_entered_home"]:
        damage, basis = policy.water_label, "water_entered_home"
    else:
        damage, basis = policy.none_label, "none"
    return {
        "policy_version": policy.version,
        "policy": policy.model_dump(),
        "vulnerability_score": min(100, sum(item["points"] for item in factors)),
        "factors": factors,
        "damage_severity": damage,
        "damage_basis": basis,
        "advisory": True,
    }


def registration_data(body, request):
    data = body.model_dump(exclude={"version"})
    cnic = data.pop("cnic", None)
    # Store an ISO date: BSON does not encode datetime.date.
    data["incident_date"] = data["incident_date"].isoformat()
    data["name_key"] = normalized(data["head_name"])
    data["district_key"] = normalized(data["district"])
    if cnic:
        data["cnic_hash"] = cnic_hash(request, cnic)
        data["cnic_masked"] = "*****-***" + cnic[-5:-1] + "-*"
    data["assessment"] = assess(data, request.app.state.settings.household_policy)
    return data


def visible(row, detail=False):
    fields = {
        "head_name",
        "district",
        "family_size",
        "cnic_masked",
        "status",
        "version",
        "created_at",
        "updated_at",
    }
    if detail:
        fields |= (set(HouseholdInput.model_fields) - {"cnic"}) | {
            "assessment",
            "tracking_reference",
        }
    result = {key: row[key] for key in fields if key in row} | {"id": row["_id"]}
    if detail:
        # Internal review evidence can contain other household identifiers.
        # Only administrator-specific duplicate responses may expose those IDs.
        result["history"] = [
            {key: event[key] for key in ("status", "note", "at", "version")}
            for event in row["history"]
        ]
    return result


async def registrar(actor=Depends(current_user)):
    if actor["role"] not in {"Household", "Volunteer", "Admin"}:
        raise HTTPException(
            403, "Household, volunteer or administrator access is required."
        )
    return actor


async def owned_record(request, record_id, actor):
    query = {"_id": record_id}
    if actor["role"] != "Admin":
        query["created_by"] = actor["_id"]
    row = await request.app.state.db.households.find_one(query)
    if not row:
        raise HTTPException(404, "Household record not found.")
    return row


async def candidates(request, row):
    # Shared phone OR exact normalized name + family size within the district.
    # This flags possible duplicates for human review; it never merges records.
    query = {
        "_id": {"$ne": row["_id"]},
        "district_key": row["district_key"],
        "$or": [
            {"phone": row["phone"]},
            {"name_key": row["name_key"], "family_size": row["family_size"]},
        ],
    }
    collection = request.app.state.db.households
    rows = (
        await collection.find(
            query,
            {
                "_id": 1,
                "head_name": 1,
                "cnic_masked": 1,
                "district": 1,
                "status": 1,
                "phone": 1,
            },
        )
        .sort("_id", 1)
        .limit(20)
        .to_list()
    )
    return {
        "total": await collection.count_documents(query),
        "items": [
            {
                "id": item["_id"],
                "head_name": item["head_name"],
                "cnic_masked": item["cnic_masked"],
                "district": item["district"],
                "status": item["status"],
                "reason": "Shared contact number in the same district"
                if item["phone"] == row["phone"]
                else "Matching name and family size in the same district",
            }
            for item in rows
        ],
    }


@router.get("/households/policy")
async def policy(request: Request, actor=Depends(registrar)):
    return request.app.state.settings.household_policy.model_dump()


@router.post("/households", status_code=201)
async def create_household(
    body: HouseholdInput, request: Request, actor=Depends(registrar)
):
    await rate_limit(request, "household-create", actor["_id"], 30)
    data = registration_data(body, request)
    timestamp = now()
    row = data | {
        "_id": str(uuid4()),
        "created_by": actor["_id"],
        "submitter_role": actor["role"],
        "status": "submitted",
        "version": 1,
        "created_at": timestamp,
        "updated_at": timestamp,
        "tracking_reference": "RHM-" + secrets.token_hex(16),
        "history": [
            {
                "status": "submitted",
                "note": "Household registration submitted.",
                "actor_id": actor["_id"],
                "at": timestamp,
                "version": 1,
            }
        ],
    }
    try:
        await request.app.state.db.households.insert_one(row)
    except DuplicateKeyError:
        raise HTTPException(
            409,
            "A household record already exists for this CNIC. Use your existing record or contact an administrator.",
        ) from None
    return visible(row, True)


@router.get("/households")
async def list_households(
    request: Request,
    status: Status | None = None,
    district: str = Query("", max_length=100),
    search: str = Query("", max_length=100),
    page: int = Query(1, ge=1, le=10000),
    page_size: int = Query(10, ge=1, le=100),
    actor=Depends(registrar),
):
    query = {} if actor["role"] == "Admin" else {"created_by": actor["_id"]}
    if status:
        query["status"] = status
    if district.strip():
        query["district_key"] = normalized(district)
    if search.strip():
        query["head_name"] = {"$regex": re.escape(search.strip()), "$options": "i"}
    collection = request.app.state.db.households
    rows = (
        await collection.find(query)
        .sort([("created_at", -1), ("_id", 1)])
        .skip((page - 1) * page_size)
        .limit(page_size)
        .to_list()
    )
    return {
        "items": [visible(row) for row in rows],
        "total": await collection.count_documents(query),
        "page": page,
        "page_size": page_size,
    }


@router.get("/households/{record_id}")
async def get_household(record_id: str, request: Request, actor=Depends(registrar)):
    row = await owned_record(request, record_id, actor)
    result = visible(row, True)
    if actor["role"] == "Admin":
        result["duplicate_candidates"] = await candidates(request, row)
    return result


@router.patch("/households/{record_id}")
async def edit_household(
    record_id: str, body: HouseholdEdit, request: Request, actor=Depends(registrar)
):
    row = await owned_record(request, record_id, actor)
    if row["status"] not in {"submitted", "needs_changes"}:
        raise HTTPException(
            409, "Only submitted records or records returned for changes can be edited."
        )
    data = registration_data(body, request)
    timestamp = now()
    try:
        updated = await request.app.state.db.households.find_one_and_update(
            {"_id": record_id, "version": body.version, "status": row["status"]},
            {
                "$set": data | {"status": "submitted", "updated_at": timestamp},
                "$inc": {"version": 1},
                "$push": {
                    "history": {
                        "status": "submitted",
                        "note": "Household details updated and submitted for verification.",
                        "actor_id": actor["_id"],
                        "at": timestamp,
                        "version": body.version + 1,
                    }
                },
            },
            return_document=True,
        )
    except DuplicateKeyError:
        raise HTTPException(
            409, "A household record already exists for this CNIC."
        ) from None
    if not updated:
        raise HTTPException(409, "This record changed. Reload before saving again.")
    return visible(updated, True)


@router.post("/households/{record_id}/review")
async def review_household(
    record_id: str, body: Review, request: Request, actor=Depends(administrator)
):
    row = await owned_record(request, record_id, actor)
    if body.status not in TRANSITIONS[row["status"]]:
        raise HTTPException(
            409,
            "Invalid verification transition. Start or reopen review before making a decision.",
        )
    matches = await candidates(request, row)
    if body.status == "verified" and matches["total"] and not body.duplicates_reviewed:
        raise HTTPException(
            409,
            "Review the potential duplicate records and acknowledge your findings before verification.",
        )
    timestamp = now()
    event = {
        "status": body.status,
        "note": body.note,
        "actor_id": actor["_id"],
        "at": timestamp,
        "version": body.version + 1,
        "duplicates_reviewed": body.duplicates_reviewed,
        "duplicate_candidate_ids": [item["id"] for item in matches["items"]],
        "duplicate_candidate_count": matches["total"],
    }
    updated = await request.app.state.db.households.find_one_and_update(
        {"_id": record_id, "version": body.version, "status": row["status"]},
        {
            "$set": {"status": body.status, "updated_at": timestamp},
            "$inc": {"version": 1},
            "$push": {"history": event},
        },
        return_document=True,
    )
    if not updated:
        raise HTTPException(409, "This record changed. Reload before reviewing again.")
    result = visible(updated, True)
    result["duplicate_candidates"] = matches
    return result


@router.post("/public/track")
async def track(body: TrackingInput, request: Request):
    await rate_limit(
        request,
        "public-tracking",
        request.client.host if request.client else "unknown",
        30,
    )
    row = await request.app.state.db.households.find_one(
        {"tracking_reference": "RHM-" + body.reference[4:].lower()}
    )
    if not row:
        raise HTTPException(404, "No request matches this tracking reference.")
    # The opaque reference grants status-only access. Never expose identity,
    # addresses, vulnerability data, reviewer notes or related households.
    return {
        "status": row["status"],
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
        "history": [
            {"status": event["status"], "at": event["at"]} for event in row["history"]
        ],
    }
