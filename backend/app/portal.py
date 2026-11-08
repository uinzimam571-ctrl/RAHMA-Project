"""Public, explicitly published relief information and administrator editing."""

import re
from typing import Literal
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.exceptions import RequestValidationError
from pydantic import ValidationError

from app.database import now
from app.relief_schemas import (
    AffectedArea,
    Announcement,
    Camp,
    ContentKind,
    ContentWrite,
)
from app.security import administrator

router = APIRouter(tags=["Public information portal"])
MODELS = {"announcements": Announcement, "camps": Camp, "areas": AffectedArea}


def public_content(row):
    fields = set(MODELS[row["kind"]].model_fields) | {
        "kind",
        "version",
        "created_at",
        "updated_at",
    }
    result = {key: row[key] for key in fields if key in row}
    result["id"] = row["_id"]
    if row["kind"] == "camps":
        result["available_places"] = (
            max(0, row["capacity"] - row["occupancy"]) if row["status"] == "open" else 0
        )
    return result


def content_query(kind, district, public):
    query = {"kind": kind}
    if district.strip():
        district_match = {
            "$regex": "^" + re.escape(district.strip()) + "$",
            "$options": "i",
        }
        if kind == "announcements":
            query["$or"] = [{"district": district_match}, {"district": ""}]
        else:
            query["district"] = district_match
    if public:
        query["published"] = True
        timestamp = now()
        if kind == "announcements":
            query.update(starts_at={"$lte": timestamp}, expires_at={"$gt": timestamp})
        elif kind == "areas":
            query.update(reported_at={"$lte": timestamp}, expires_at={"$gt": timestamp})
    return query


async def listing(
    request, kind, district, page, page_size, public, status=None, service=None
):
    query = content_query(kind, district, public)
    if kind == "camps":
        if status:
            query["status"] = status
        if service:
            query["services"] = service
    collection = request.app.state.db.portal_content
    rows = (
        await collection.find(query)
        .sort([("updated_at", -1), ("_id", 1)])
        .skip((page - 1) * page_size)
        .limit(page_size)
        .to_list()
    )
    return {
        "items": [public_content(row) for row in rows],
        "total": await collection.count_documents(query),
        "page": page,
        "page_size": page_size,
    }


@router.get("/public/{kind}")
async def public_list(
    kind: ContentKind,
    request: Request,
    district: str = Query("", max_length=100),
    page: int = Query(1, ge=1, le=10000),
    page_size: int = Query(12, ge=1, le=100),
    status: Literal["open", "full", "closed"] | None = None,
    service: Literal["food", "water", "medical", "shelter", "hygiene"] | None = None,
):
    return await listing(
        request, kind, district, page, page_size, True, status, service
    )


@router.get("/admin/portal/{kind}")
async def admin_list(
    kind: ContentKind,
    request: Request,
    district: str = Query("", max_length=100),
    page: int = Query(1, ge=1, le=10000),
    page_size: int = Query(12, ge=1, le=100),
    actor=Depends(administrator),
):
    return await listing(request, kind, district, page, page_size, False)


def validated(kind, body):
    try:
        return MODELS[kind].model_validate(body.data).model_dump()
    except ValidationError as error:
        raise RequestValidationError(
            [{**item, "loc": ("body", "data", *item["loc"])} for item in error.errors()]
        ) from None


@router.post("/admin/portal/{kind}", status_code=201)
async def create_content(
    kind: ContentKind,
    body: ContentWrite,
    request: Request,
    actor=Depends(administrator),
):
    if body.version is not None:
        raise HTTPException(422, "New content must not include an existing version.")
    data = validated(kind, body)
    timestamp = now()
    row = data | {
        "_id": str(uuid4()),
        "kind": kind,
        "version": 1,
        "created_at": timestamp,
        "updated_at": timestamp,
        "created_by": actor["_id"],
        "updated_by": actor["_id"],
        "history": [
            {
                "action": "created",
                "actor_id": actor["_id"],
                "at": timestamp,
                "version": 1,
                "published": data["published"],
            }
        ],
    }
    await request.app.state.db.portal_content.insert_one(row)
    return public_content(row)


@router.patch("/admin/portal/{kind}/{content_id}")
async def update_content(
    kind: ContentKind,
    content_id: str,
    body: ContentWrite,
    request: Request,
    actor=Depends(administrator),
):
    if body.version is None:
        raise HTTPException(422, "The content version is required.")
    data = validated(kind, body)
    timestamp = now()
    row = await request.app.state.db.portal_content.find_one_and_update(
        {"_id": content_id, "kind": kind, "version": body.version},
        {
            "$set": data | {"updated_at": timestamp, "updated_by": actor["_id"]},
            "$inc": {"version": 1},
            "$push": {
                "history": {
                    "action": "updated",
                    "actor_id": actor["_id"],
                    "at": timestamp,
                    "version": body.version + 1,
                    "published": data["published"],
                }
            },
        },
        return_document=True,
    )
    if not row:
        if not await request.app.state.db.portal_content.find_one(
            {"_id": content_id, "kind": kind}, {"_id": 1}
        ):
            raise HTTPException(404, "Content not found.")
        raise HTTPException(409, "This content changed. Reload before saving again.")
    return public_content(row)
