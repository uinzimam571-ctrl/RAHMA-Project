from datetime import timedelta

import pytest
from test_auth import login, register
from test_households import admin_login

from app.database import now


def announcement(**changes):
    return {
        "title": "District relief update",
        "body": "Verified district coordination information.",
        "district": "Dadu",
        "severity": "warning",
        "source": "District relief office",
        "source_url": "https://example.org/update",
        "published": True,
        "starts_at": (now() - timedelta(hours=1)).isoformat(),
        "expires_at": (now() + timedelta(hours=1)).isoformat(),
    } | changes


def camp(**changes):
    return {
        "name": "District relief camp",
        "province": "Sindh",
        "district": "Dadu",
        "address": "District community centre",
        "location": {"latitude": 26.73, "longitude": 67.78},
        "contact": "+92 300 1234567",
        "services": ["water", "shelter"],
        "status": "open",
        "capacity": 100,
        "occupancy": 40,
        "notes": "Use the main entrance.",
        "source": "Camp coordinator",
        "published": True,
    } | changes


def area(**changes):
    return {
        "name": "River settlement",
        "province": "Sindh",
        "district": "Dadu",
        "severity": "warning",
        "summary": "Access roads have reported flood damage.",
        "guidance": "Confirm local access with the district office.",
        "reported_at": (now() - timedelta(hours=1)).isoformat(),
        "expires_at": (now() + timedelta(hours=2)).isoformat(),
        "source": "District office",
        "published": True,
    } | changes


async def test_publication_windows_filtering_pagination_and_projection(context):
    app, client = context
    headers = await admin_login(app, client)
    rows = [
        announcement(),
        announcement(district=""),
        announcement(district="Swat"),
        announcement(published=False),
        announcement(expires_at=(now() - timedelta(minutes=1)).isoformat()),
        announcement(starts_at=(now() + timedelta(minutes=10)).isoformat()),
    ]
    for row in rows:
        response = await client.post(
            "/api/v1/admin/portal/announcements", headers=headers, json={"data": row}
        )
        assert response.status_code == 201, response.text
    assert (await client.get("/api/v1/admin/portal/announcements")).json()["total"] == 6
    client.cookies.clear()
    response = await client.get(
        "/api/v1/public/announcements?district=dadu&page_size=1"
    )
    assert response.status_code == 200
    assert response.json()["total"] == 2 and len(response.json()["items"]) == 1
    assert "history" not in response.text and "created_by" not in response.text
    second = (
        await client.get(
            "/api/v1/public/announcements?district=dadu&page_size=1&page=2"
        )
    ).json()
    assert second["items"][0]["id"] != response.json()["items"][0]["id"]
    assert (await client.get("/api/v1/public/announcements")).json()["total"] == 3


async def test_camp_finder_and_area_visibility(context):
    app, client = context
    headers = await admin_login(app, client)
    for row in (
        camp(),
        camp(status="closed"),
        camp(status="full", occupancy=100),
        camp(district="Swat"),
    ):
        assert (
            await client.post(
                "/api/v1/admin/portal/camps", headers=headers, json={"data": row}
            )
        ).status_code == 201
    response = (
        await client.get("/api/v1/public/camps?district=Dadu&status=open&service=water")
    ).json()
    assert response["total"] == 1 and response["items"][0]["available_places"] == 60
    full = (await client.get("/api/v1/public/camps?status=full")).json()
    assert full["items"][0]["available_places"] == 0
    closed = (await client.get("/api/v1/public/camps?status=closed")).json()
    assert closed["items"][0]["available_places"] == 0
    assert (await client.get("/api/v1/public/camps?service=medical")).json()[
        "total"
    ] == 0
    for row in (
        area(),
        area(published=False),
        area(expires_at=(now() - timedelta(minutes=1)).isoformat()),
    ):
        assert (
            await client.post(
                "/api/v1/admin/portal/areas", headers=headers, json={"data": row}
            )
        ).status_code == 201
    assert (await client.get("/api/v1/public/areas")).json()["total"] == 1


async def test_withdrawal_stale_edits_and_admin_only_writes(context):
    app, client = context
    assert (await client.get("/api/v1/admin/portal/camps")).status_code == 401
    await register(app, client)
    member_headers = await login(client)
    assert (
        await client.post(
            "/api/v1/admin/portal/camps", headers=member_headers, json={"data": camp()}
        )
    ).status_code == 403
    headers = await admin_login(app, client)
    assert (
        await client.post("/api/v1/admin/portal/camps", json={"data": camp()})
    ).status_code == 403
    created = (
        await client.post(
            "/api/v1/admin/portal/camps", headers=headers, json={"data": camp()}
        )
    ).json()
    path = f"/api/v1/admin/portal/camps/{created['id']}"
    changed = {"version": 1, "data": camp(published=False)}
    assert (await client.patch(path, headers=headers, json=changed)).status_code == 200
    assert (await client.patch(path, headers=headers, json=changed)).status_code == 409
    assert (await client.get("/api/v1/public/camps")).json()["total"] == 0
    stored = await app.state.db.portal_content.find_one({"_id": created["id"]})
    assert stored["version"] == 2 and len(stored["history"]) == 2
    assert (
        await client.patch(path, headers=headers, json={"data": camp()})
    ).status_code == 422


@pytest.mark.parametrize(
    "kind,data",
    [
        ("camps", camp(capacity=10, occupancy=11)),
        ("camps", camp(services=[])),
        ("camps", camp(location={"latitude": 91, "longitude": 0})),
        ("announcements", announcement(source_url="javascript:alert(1)")),
        ("announcements", announcement(source=" ")),
        ("announcements", announcement(starts_at="2026-01-01T00:00:00")),
        (
            "areas",
            area(reported_at="2026-02-01T00:00:00Z", expires_at="2026-01-01T00:00:00Z"),
        ),
        ("camps", camp(created_by="intruder")),
    ],
)
async def test_invalid_content_is_rejected(context, kind, data):
    app, client = context
    headers = await admin_login(app, client)
    response = await client.post(
        f"/api/v1/admin/portal/{kind}", headers=headers, json={"data": data}
    )
    assert response.status_code == 422, response.text
    assert await app.state.db.portal_content.count_documents({}) == 0
