import asyncio
from datetime import timedelta

import pytest
from test_auth import login, register

from app.database import now
from app.households import assess
from app.relief_schemas import AssessmentPolicy


def household(**changes):
    return {
        "head_name": "Amina Khan",
        "cnic": "12345-1234567-1",
        "phone": "0300 1234567",
        "province": "Sindh",
        "district": "Dadu",
        "address": "Village one, Dadu district",
        "family_size": 6,
        "young_children": 2,
        "elderly_members": 1,
        "disabled_members": 1,
        "pregnant_members": 0,
        "urgent_medical": True,
        "water_entered_home": True,
        "structural_damage": True,
        "home_destroyed": False,
        "displaced": True,
        "incident_date": "2026-01-01",
        "damage_details": "Floodwater damaged the walls and displaced the household.",
        "required_items": ["food", "water", "shelter"],
        "request_details": "Temporary shelter needed.",
    } | changes


async def admin_login(app, client):
    user, _ = await register(app, client, email="admin@example.com")
    await app.state.db.users.update_one(
        {"_id": user["_id"]}, {"$set": {"role": "Admin"}}
    )
    return await login(client, email="admin@example.com")


async def create(app, client, **changes):
    await register(app, client)
    headers = await login(client)
    response = await client.post(
        "/api/v1/households", json=household(**changes), headers=headers
    )
    assert response.status_code == 201, response.text
    return headers, response.json()


async def test_registration_scoring_and_private_tracking(context):
    app, client = context
    _, record = await create(app, client)
    assert record["status"] == "submitted" and record["version"] == 1
    assert record["assessment"]["vulnerability_score"] == 85
    assert record["assessment"]["damage_severity"] == "Severe"
    assert record["assessment"]["advisory"] is True
    assert record["phone"] == "+923001234567"
    stored = await app.state.db.households.find_one({"_id": record["id"]})
    assert "cnic" not in stored and len(stored["cnic_hash"]) == 64
    assert "cnic_hash" not in record and "name_key" not in record
    listing = (await client.get("/api/v1/households")).json()
    assert listing["total"] == 1
    assert "tracking_reference" not in listing["items"][0]
    client.cookies.clear()
    response = await client.post(
        "/api/v1/public/track", json={"reference": record["tracking_reference"]}
    )
    assert response.status_code == 200
    assert set(response.json()) == {"status", "created_at", "updated_at", "history"}
    for sensitive in (
        "Amina",
        "1234567",
        "address",
        "phone",
        "actor_id",
        "note",
        "assessment",
    ):
        assert sensitive not in response.text
    assert (await client.get(f"/api/v1/households/{record['id']}")).status_code == 401


async def test_exact_duplicates_are_normalized_and_race_safe(context):
    app, client = context
    await register(app, client)
    headers = await login(client)
    responses = await asyncio.gather(
        *[
            client.post(
                "/api/v1/households", headers=headers, json=household(cnic=cnic)
            )
            for cnic in ("12345-1234567-1", "1234512345671")
        ]
    )
    assert sorted(response.status_code for response in responses) == [201, 409]
    assert await app.state.db.households.count_documents({}) == 1
    assert (
        "Amina"
        not in next(
            response for response in responses if response.status_code == 409
        ).text
    )


@pytest.mark.parametrize(
    "changes",
    [
        {"cnic": "12345-123456-1"},
        {"cnic": "1111111111111"},
        {"cnic": "１２３４５１２３４５６７１"},
        {"head_name": "  "},
        {"family_size": 0},
        {"family_size": 1.5},
        {"family_size": 2, "young_children": 2, "elderly_members": 1},
        {"disabled_members": 7},
        {"phone": "++923001234567"},
        {"phone": "123"},
        {"required_items": []},
        {"required_items": ["food", "food"]},
        {"status": "verified"},
        {"created_by": "someone-else"},
        {"location": {"latitude": 100, "longitude": 72}},
        {"location": {"latitude": 33}},
        {"incident_date": (now().date() + timedelta(days=2)).isoformat()},
    ],
)
async def test_invalid_records_are_rejected_without_echoing_sensitive_inputs(
    context, changes
):
    app, client = context
    await register(app, client)
    headers = await login(client)
    response = await client.post(
        "/api/v1/households", json=household(**changes), headers=headers
    )
    assert response.status_code == 422, response.text
    assert "12345-1234567-1" not in response.text
    assert await app.state.db.households.count_documents({}) == 0


async def test_record_ownership_roles_and_csrf(context):
    app, client = context
    headers, record = await create(app, client)
    path = f"/api/v1/households/{record['id']}"
    assert (await client.patch(path, json=household(version=1))).status_code == 403
    assert (
        await client.post(
            path + "/review",
            headers=headers,
            json={"version": 1, "status": "under_review", "note": "Starting review"},
        )
    ).status_code == 403
    await register(app, client, email="second@example.com", role="Volunteer")
    other_headers = await login(client, email="second@example.com")
    assert (await client.get(path)).status_code == 404
    assert (await client.get("/api/v1/households")).json()["total"] == 0
    assert (
        await client.patch(path, headers=other_headers, json=household(version=1))
    ).status_code == 404
    await register(app, client, email="donor@example.com", role="Donor")
    donor_headers = await login(client, email="donor@example.com")
    assert (await client.get("/api/v1/households")).status_code == 403
    assert (
        await client.post("/api/v1/households", headers=donor_headers, json=household())
    ).status_code == 403


async def test_review_corrections_reopening_and_optimistic_locking(context):
    app, client = context
    _, record = await create(app, client)
    path = f"/api/v1/households/{record['id']}"
    headers = await admin_login(app, client)

    async def review(version, status):
        return await client.post(
            path + "/review",
            headers=headers,
            json={
                "version": version,
                "status": status,
                "note": "Checked the household details.",
            },
        )

    assert (await review(1, "verified")).status_code == 409
    assert (await review(1, "under_review")).status_code == 200
    assert (
        await client.patch(path, headers=headers, json=household(version=2))
    ).status_code == 409
    assert (await review(1, "verified")).status_code == 409
    returned = await review(2, "needs_changes")
    assert returned.status_code == 200
    owner_headers = await login(client)
    changed = household(version=3, address="Updated village address, Dadu district")
    del changed["cnic"]
    updated = await client.patch(path, headers=owner_headers, json=changed)
    assert updated.status_code == 200, updated.text
    assert updated.json()["version"] == 4 and updated.json()["status"] == "submitted"
    assert updated.json()["cnic_masked"] == record["cnic_masked"]
    assert (
        await client.patch(path, headers=owner_headers, json=changed)
    ).status_code == 409
    headers = await login(client, email="admin@example.com")
    assert (await review(4, "under_review")).status_code == 200
    decisions = await asyncio.gather(review(5, "verified"), review(5, "rejected"))
    assert sorted(result.status_code for result in decisions) == [200, 409]
    assert (await review(6, "under_review")).status_code == 200
    final = (await client.get(path)).json()
    assert len(final["history"]) == 7
    assert len({entry["version"] for entry in final["history"]}) == 7


async def test_duplicate_candidates_require_human_acknowledgment(context):
    app, client = context
    headers, first = await create(app, client)
    second = await client.post(
        "/api/v1/households",
        headers=headers,
        json=household(
            cnic="54321-7654321-2", head_name="Different Name", phone="+92 300 1234567"
        ),
    )
    assert second.status_code == 201
    path = f"/api/v1/households/{second.json()['id']}"
    assert "duplicate_candidates" not in (await client.get(path)).json()
    admin_headers = await admin_login(app, client)
    detail = (await client.get(path)).json()
    assert detail["duplicate_candidates"]["items"][0]["id"] == first["id"]
    assert "Shared contact" in detail["duplicate_candidates"]["items"][0]["reason"]
    assert (
        await client.post(
            path + "/review",
            headers=admin_headers,
            json={
                "version": 1,
                "status": "under_review",
                "note": "Reviewing possible duplicate.",
            },
        )
    ).status_code == 200
    decision = {
        "version": 2,
        "status": "verified",
        "note": "Separate households sharing an emergency contact.",
    }
    assert (
        await client.post(path + "/review", headers=admin_headers, json=decision)
    ).status_code == 409
    assert (
        await client.post(
            path + "/review",
            headers=admin_headers,
            json=decision | {"duplicates_reviewed": True},
        )
    ).status_code == 200
    await login(client)
    own_detail = await client.get(path)
    assert "duplicate_candidate_ids" not in own_detail.text
    assert first["id"] not in own_detail.text


async def test_edit_conflicting_cnic_is_atomic_and_null_preserves_identity(context):
    app, client = context
    headers, first = await create(app, client)
    second = (
        await client.post(
            "/api/v1/households",
            headers=headers,
            json=household(cnic="54321-7654321-2"),
        )
    ).json()
    path = f"/api/v1/households/{second['id']}"
    assert (
        await client.patch(path, headers=headers, json=household(version=1))
    ).status_code == 409
    unchanged = (await client.get(path)).json()
    assert (
        unchanged["version"] == 1 and unchanged["cnic_masked"] != first["cnic_masked"]
    )
    assert (
        await client.patch(path, headers=headers, json=household(cnic=None, version=1))
    ).status_code == 200


async def test_tracking_invalid_references_and_rate_limit(context):
    _, client = context
    assert (
        await client.post("/api/v1/public/track", json={"reference": "guess"})
    ).status_code == 422
    for _ in range(30):
        assert (
            await client.post(
                "/api/v1/public/track", json={"reference": "RHM-" + "0" * 32}
            )
        ).status_code == 404
    response = await client.post(
        "/api/v1/public/track", json={"reference": "RHM-" + "0" * 32}
    )
    assert response.status_code == 429 and "retry-after" in response.headers


def test_assessment_rules_are_configurable_and_damage_has_precedence():
    policy = AssessmentPolicy(
        young_children=90, urgent_medical=90, destroyed_label="Complete loss"
    )
    data = household(home_destroyed=True)
    result = assess(data, policy)
    assert result["vulnerability_score"] == 100
    assert result["damage_severity"] == "Complete loss"
    assert result["damage_basis"] == "home_destroyed"
    assert result["policy"]["young_children"] == 90
    clean = household(
        young_children=0,
        elderly_members=0,
        disabled_members=0,
        pregnant_members=0,
        urgent_medical=False,
        structural_damage=False,
        water_entered_home=False,
    )
    assert assess(clean, policy)["vulnerability_score"] == 0
    assert assess(clean, policy)["damage_basis"] == "none"
    assert (
        assess(clean | {"water_entered_home": True}, policy)["damage_severity"]
        == "Moderate"
    )
