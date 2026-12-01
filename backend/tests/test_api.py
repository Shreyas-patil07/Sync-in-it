# SPDX-License-Identifier: Apache-2.0
from fastapi.testclient import TestClient

from app.livekit_media import PCM_CHUNK_BYTES, encode_indexed_pcm_packet
from app.main import create_app


def test_session_lifecycle_and_device_auth(tmp_path):
    client = TestClient(create_app(tmp_path / "test.sqlite3"))

    created = client.post(
        "/api/v1/sessions",
        json={"host_name": "Host A", "protocol_version": 1, "max_speakers": 2},
    )
    assert created.status_code == 201
    host = created.json()
    assert len(host["join_code"]) == 8
    assert len(host["host_token"]) >= 32

    joined = client.post(
        "/api/v1/sessions/join",
        json={
            "join_code": host["join_code"].lower(),
            "device_name": "Speaker A",
            "platform": "android",
            "protocol_version": 1,
        },
    )
    assert joined.status_code == 201
    device = joined.json()
    assert device["session_id"] == host["session_id"]

    host_headers = {"Authorization": f"Bearer {host['host_token']}"}
    device_headers = {"Authorization": f"Bearer {device['device_token']}"}
    listed = client.get(
        f"/api/v1/sessions/{host['session_id']}/devices",
        headers=host_headers,
    )
    assert listed.status_code == 200
    assert listed.json()["devices"][0]["device_name"] == "Speaker A"
    assert listed.json()["devices"][0]["online"] is True

    state = client.patch(
        f"/api/v1/sessions/{host['session_id']}/devices/me/state",
        headers=device_headers,
        json={"state": "syncing", "detail": "clock acquisition"},
    )
    assert state.status_code == 200
    assert state.json()["state"] == "syncing"

    heartbeat = client.post(
        f"/api/v1/sessions/{host['session_id']}/devices/me/heartbeat",
        headers=device_headers,
    )
    assert heartbeat.status_code == 200

    assert client.get(
        f"/api/v1/sessions/{host['session_id']}/devices",
        headers=device_headers,
    ).status_code == 401


def test_speaker_can_leave_own_session(tmp_path):
    client = TestClient(create_app(tmp_path / "test.sqlite3"))
    host = client.post("/api/v1/sessions", json={"max_speakers": 1}).json()
    joined = client.post(
        "/api/v1/sessions/join",
        json={"join_code": host["join_code"], "device_name": "Speaker A"},
    )
    assert joined.status_code == 201
    device = joined.json()
    device_headers = {"Authorization": f"Bearer {device['device_token']}"}
    host_headers = {"Authorization": f"Bearer {host['host_token']}"}
    devices_url = f"/api/v1/sessions/{host['session_id']}/devices"

    assert len(client.get(devices_url, headers=host_headers).json()["devices"]) == 1
    left = client.delete(
        f"/api/v1/sessions/{host['session_id']}/devices/me",
        headers=device_headers,
    )
    assert left.status_code == 204
    assert client.get(devices_url, headers=host_headers).json()["devices"] == []
    assert client.delete(
        f"/api/v1/sessions/{host['session_id']}/devices/me",
        headers=device_headers,
    ).status_code == 401


def test_protocol_mismatch_and_capacity_are_rejected(tmp_path):
    client = TestClient(create_app(tmp_path / "test.sqlite3"))
    host = client.post(
        "/api/v1/sessions",
        json={"max_speakers": 1, "protocol_version": 2},
    ).json()

    mismatch = client.post(
        "/api/v1/sessions/join",
        json={
            "join_code": host["join_code"],
            "device_name": "Wrong protocol",
            "protocol_version": 1,
        },
    )
    assert mismatch.status_code == 409
    assert mismatch.json()["detail"] == "protocol_version_mismatch"

    first = client.post(
        "/api/v1/sessions/join",
        json={
            "join_code": host["join_code"],
            "device_name": "Speaker 1",
            "protocol_version": 2,
        },
    )
    assert first.status_code == 201

    full = client.post(
        "/api/v1/sessions/join",
        json={
            "join_code": host["join_code"],
            "device_name": "Speaker 2",
            "protocol_version": 2,
        },
    )
    assert full.status_code == 409
    assert full.json()["detail"] == "session_full"


def test_host_can_close_session_and_tokens_are_not_returned_again(tmp_path):
    client = TestClient(create_app(tmp_path / "test.sqlite3"))
    host = client.post("/api/v1/sessions", json={}).json()
    headers = {"Authorization": f"Bearer {host['host_token']}"}

    closed = client.delete(
        f"/api/v1/sessions/{host['session_id']}",
        headers=headers,
    )
    assert closed.status_code == 204

    joined = client.post(
        "/api/v1/sessions/join",
        json={"join_code": host["join_code"], "device_name": "Late Speaker"},
    )
    assert joined.status_code == 404


def test_health_supports_get_and_head(tmp_path):
    client = TestClient(create_app(tmp_path / "test.sqlite3"))

    get_response = client.get("/healthz")
    assert get_response.status_code == 200
    assert get_response.json()["status"] == "ok"

    head_response = client.head("/healthz")
    assert head_response.status_code == 200
    assert head_response.content == b""


def test_unauthorized_session_access_is_rejected(tmp_path):
    client = TestClient(create_app(tmp_path / "test.sqlite3"))
    assert client.get("/api/v1/sessions/anything").status_code == 401


def test_session_clock_requires_valid_session_credentials(tmp_path):
    client = TestClient(create_app(tmp_path / "clock.sqlite3"))
    host = client.post("/api/v1/sessions", json={}).json()
    joined = client.post(
        "/api/v1/sessions/join",
        json={"join_code": host["join_code"], "device_name": "Speaker"},
    ).json()

    host_clock = client.get(
        f"/api/v1/sessions/{host['session_id']}/clock",
        headers={"Authorization": f"Bearer {host['host_token']}"},
    )
    speaker_clock = client.get(
        f"/api/v1/sessions/{host['session_id']}/clock",
        headers={"Authorization": f"Bearer {joined['device_token']}"},
    )
    invalid_clock = client.get(
        f"/api/v1/sessions/{host['session_id']}/clock",
        headers={"Authorization": "Bearer " + "x" * 40},
    )

    assert host_clock.status_code == 200
    assert host_clock.json()["server_monotonic_ns"] > 0
    assert speaker_clock.status_code == 200
    assert speaker_clock.json()["server_monotonic_ns"] > 0
    assert invalid_clock.status_code == 401


def test_playback_starts_with_first_ready_speaker_and_late_speaker_joins_current_sample(
    tmp_path, monkeypatch
):
    monkeypatch.setenv("LIVEKIT_URL", "wss://syncinit.livekit.cloud")
    monkeypatch.setenv("LIVEKIT_API_KEY", "test-api-key")
    monkeypatch.setenv("LIVEKIT_API_SECRET", "test-api-secret")
    published_frames = []

    class FakePublisher:
        def __init__(self, room_name: str, identity: str):
            assert room_name.startswith("syncinit-")
            assert identity.startswith("media-")

        async def start(self):
            return None

        async def publish_indexed_pcm(self, sample_index: int, pcm: bytes):
            published_frames.append((sample_index, pcm))

        async def close(self):
            return None

    monkeypatch.setattr("app.main.LiveKitPcmPublisher", FakePublisher)
    client = TestClient(create_app(tmp_path / "playback-schedule.sqlite3"))
    host = client.post(
        "/api/v1/sessions",
        json={"host_name": "Host", "max_speakers": 3},
    ).json()
    first = client.post(
        "/api/v1/sessions/join",
        json={"join_code": host["join_code"], "device_name": "Speaker 1"},
    ).json()
    host_headers = {"Authorization": f"Bearer {host['host_token']}"}
    first_headers = {"Authorization": f"Bearer {first['device_token']}"}
    schedule_url = f"/api/v1/sessions/{host['session_id']}/playback/schedule"
    state_url = f"/api/v1/sessions/{host['session_id']}/devices/me/state"

    with client.websocket_connect(
        f"/api/v1/sessions/{host['session_id']}/ws"
    ) as first_socket:
        first_socket.send_json(
            {"type": "authenticate", "token": first["device_token"]}
        )
        assert first_socket.receive_json()["type"] == "authenticated"
        assert first_socket.receive_json()["type"] == "session.snapshot"

        with client.websocket_connect(
            f"/api/v1/sessions/{host['session_id']}/media/host"
        ) as media_socket:
            media_socket.send_json(
                {"type": "authenticate", "token": host["host_token"]}
            )
            media_ready = media_socket.receive_json()
            assert media_ready["type"] == "media.ready"
            assert media_ready["sample_indexed"] is True

            not_ready = client.post(schedule_url, headers=host_headers)
            assert not_ready.status_code == 409
            assert not_ready.json()["detail"] == "speakers_not_ready"

            ready = client.patch(
                state_url,
                headers=first_headers,
                json={"state": "ready", "detail": "PCM receiver and shared clock ready"},
            )
            assert ready.status_code == 200

            scheduled = client.post(schedule_url, headers=host_headers)
            assert scheduled.status_code == 200
            first_schedule = scheduled.json()
            assert first_schedule["speaker_count"] == 1
            assert first_schedule["start_at_server_monotonic_ns"] > 0
            assert first_schedule["start_at_sample_index"] == 0

            first_event = first_socket.receive_json()
            assert first_event["type"] == "playback.scheduled"
            assert first_event["start_at_server_monotonic_ns"] == first_schedule[
                "start_at_server_monotonic_ns"
            ]
            assert first_event["start_at_sample_index"] == 0

            repeated = client.post(schedule_url, headers=host_headers)
            assert repeated.status_code == 409
            assert repeated.json()["detail"] == "playback_already_scheduled"

            # The stream advances while Speaker 1 plays from a 4.5 s playout buffer.
            # A late Speaker scheduled now must start at this source head when the
            # same 4.5 s delay elapses.
            pcm = bytes(PCM_CHUNK_BYTES)
            for sample_index in (0, 960, 1920):
                media_socket.send_bytes(encode_indexed_pcm_packet(sample_index, pcm))
            assert [index for index, _ in published_frames] == [0, 960, 1920]

            # Joining after the start boundary is now permitted.
            late = client.post(
                "/api/v1/sessions/join",
                json={"join_code": host["join_code"], "device_name": "Late Speaker"},
            )
            assert late.status_code == 201
            late_device = late.json()
            late_headers = {"Authorization": f"Bearer {late_device['device_token']}"}

            # LiveKit credentials are also issued after playback has begun.
            livekit_token = client.post(
                f"/api/v1/sessions/{host['session_id']}/livekit-token",
                headers=late_headers,
            )
            assert livekit_token.status_code == 200

            with client.websocket_connect(
                f"/api/v1/sessions/{host['session_id']}/ws"
            ) as late_socket:
                late_socket.send_json(
                    {"type": "authenticate", "token": late_device["device_token"]}
                )
                assert late_socket.receive_json()["type"] == "authenticated"
                assert late_socket.receive_json()["type"] == "session.snapshot"

                late_ready = client.patch(
                    state_url,
                    headers=late_headers,
                    json={"state": "ready", "detail": "late Speaker receiver ready"},
                )
                assert late_ready.status_code == 200
                late_event = late_socket.receive_json()
                assert late_event["type"] == "playback.scheduled"
                assert late_event["start_at_server_monotonic_ns"] > first_schedule[
                    "start_at_server_monotonic_ns"
                ]
                assert late_event["start_at_sample_index"] == 2880


def test_one_ready_speaker_is_not_blocked_by_another_joined_device(tmp_path):
    client = TestClient(create_app(tmp_path / "playback-first-ready.sqlite3"))
    host = client.post(
        "/api/v1/sessions",
        json={"host_name": "Host", "max_speakers": 2},
    ).json()
    first = client.post(
        "/api/v1/sessions/join",
        json={"join_code": host["join_code"], "device_name": "Ready Speaker"},
    ).json()
    # This device has joined the session, but has not connected or become READY.
    client.post(
        "/api/v1/sessions/join",
        json={"join_code": host["join_code"], "device_name": "Slow Speaker"},
    )
    host_headers = {"Authorization": f"Bearer {host['host_token']}"}
    speaker_headers = {"Authorization": f"Bearer {first['device_token']}"}
    schedule_url = f"/api/v1/sessions/{host['session_id']}/playback/schedule"

    with client.websocket_connect(
        f"/api/v1/sessions/{host['session_id']}/ws"
    ) as speaker_socket:
        speaker_socket.send_json(
            {"type": "authenticate", "token": first["device_token"]}
        )
        assert speaker_socket.receive_json()["type"] == "authenticated"
        assert speaker_socket.receive_json()["type"] == "session.snapshot"

        ready = client.patch(
            f"/api/v1/sessions/{host['session_id']}/devices/me/state",
            headers=speaker_headers,
            json={"state": "ready", "detail": "audio receiver ready"},
        )
        assert ready.status_code == 200

        with client.websocket_connect(
            f"/api/v1/sessions/{host['session_id']}/ws"
        ) as host_socket:
            host_socket.send_json(
                {"type": "authenticate", "token": host["host_token"]}
            )
            assert host_socket.receive_json()["type"] == "authenticated"
            assert host_socket.receive_json()["type"] == "session.snapshot"
            assert speaker_socket.receive_json()["type"] == "session.host_connected"

            scheduled = client.post(schedule_url, headers=host_headers)
            assert scheduled.status_code == 200
            assert scheduled.json()["speaker_count"] == 1
            assert speaker_socket.receive_json()["type"] == "playback.scheduled"
