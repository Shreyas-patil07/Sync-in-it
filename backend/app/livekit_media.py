# SPDX-License-Identifier: Apache-2.0
"""LiveKit token issuance and server-side PCM publisher for Sync In It."""

from __future__ import annotations

import os
from datetime import timedelta

from livekit import api, rtc

SAMPLE_RATE_HZ = 48_000
CHANNELS = 2
CHUNK_FRAMES = 960
PCM_CHUNK_BYTES = CHUNK_FRAMES * CHANNELS * 2
INDEXED_PCM_MAGIC = b"SYPC"
INDEXED_PCM_VERSION = 1
INDEXED_PCM_TOPIC = "syncinit.pcm.v1"
INDEXED_PCM_HEADER = __import__("struct").Struct("<4sHHQ")
INDEXED_PCM_PACKET_BYTES = INDEXED_PCM_HEADER.size + PCM_CHUNK_BYTES


def encode_indexed_pcm_packet(first_sample_index: int, pcm16le: bytes) -> bytes:
    if first_sample_index < 0 or first_sample_index % CHUNK_FRAMES:
        raise ValueError("invalid_first_sample_index")
    if len(pcm16le) != PCM_CHUNK_BYTES:
        raise ValueError("invalid_pcm_chunk_size")
    return INDEXED_PCM_HEADER.pack(
        INDEXED_PCM_MAGIC, INDEXED_PCM_VERSION, CHUNK_FRAMES, first_sample_index
    ) + pcm16le


def decode_indexed_pcm_packet(packet: bytes) -> tuple[int, bytes]:
    if len(packet) != INDEXED_PCM_PACKET_BYTES:
        raise ValueError("invalid_indexed_pcm_packet_size")
    magic, version, frame_count, first_sample_index = INDEXED_PCM_HEADER.unpack_from(packet)
    if magic != INDEXED_PCM_MAGIC:
        raise ValueError("invalid_indexed_pcm_magic")
    if version != INDEXED_PCM_VERSION:
        raise ValueError("unsupported_indexed_pcm_version")
    if frame_count != CHUNK_FRAMES:
        raise ValueError("invalid_indexed_pcm_frame_count")
    if first_sample_index % CHUNK_FRAMES:
        raise ValueError("invalid_first_sample_index")
    return first_sample_index, packet[INDEXED_PCM_HEADER.size:]


class LiveKitNotConfigured(RuntimeError):
    pass


def livekit_settings() -> tuple[str, str, str]:
    server_url = os.getenv("LIVEKIT_URL", "").strip()
    api_key = os.getenv("LIVEKIT_API_KEY", "").strip()
    api_secret = os.getenv("LIVEKIT_API_SECRET", "").strip()
    if not server_url or not api_key or not api_secret:
        raise LiveKitNotConfigured("livekit_not_configured")
    if not server_url.startswith(("wss://", "ws://")):
        raise LiveKitNotConfigured("livekit_url_must_use_websocket_scheme")
    return server_url, api_key, api_secret


def create_participant_token(
    *,
    room_name: str,
    identity: str,
    role: str,
    ttl_seconds: int,
) -> str:
    _, api_key, api_secret = livekit_settings()
    if role not in {"host", "speaker"}:
        raise ValueError("unsupported_livekit_role")
    if ttl_seconds < 60:
        raise ValueError("livekit_token_ttl_too_short")

    grants = api.VideoGrants(
        room_join=True,
        room=room_name,
        can_publish=role == "host",
        can_subscribe=True,
        can_publish_data=role == "host",
    )
    return (
        api.AccessToken(api_key, api_secret)
        .with_identity(identity)
        .with_name("Sync In It Host" if role == "host" else "Sync In It Speaker")
        .with_ttl(timedelta(seconds=ttl_seconds))
        .with_grants(grants)
        .to_jwt()
    )


class LiveKitPcmPublisher:
    """One authenticated LiveKit publisher that accepts fixed 20 ms PCM16 frames."""

    def __init__(self, room_name: str, identity: str):
        server_url, api_key, api_secret = livekit_settings()
        self._server_url = server_url
        self._token = (
            api.AccessToken(api_key, api_secret)
            .with_identity(identity)
            .with_name("Sync In It Media Publisher")
            .with_ttl(timedelta(hours=2))
            .with_grants(
                api.VideoGrants(
                    room_join=True,
                    room=room_name,
                    can_publish=True,
                    can_subscribe=False,
                    can_publish_data=True,
                )
            )
            .to_jwt()
        )
        self._room = rtc.Room()
        self._source: rtc.AudioSource | None = None
        self._track: rtc.LocalAudioTrack | None = None
        self._started = False
        self._connected = False
        self._published = False

    async def start(self) -> None:
        if self._started:
            raise RuntimeError("publisher_already_started")
        await self._room.connect(
            self._server_url,
            self._token,
            options=rtc.RoomOptions(auto_subscribe=False),
        )
        self._connected = True
        self._source = rtc.AudioSource(
            sample_rate=SAMPLE_RATE_HZ,
            num_channels=CHANNELS,
            queue_size_ms=100,
        )
        self._track = rtc.LocalAudioTrack.create_audio_track(
            "sync-in-it-audio",
            self._source,
        )
        await self._room.local_participant.publish_track(
            self._track,
            rtc.TrackPublishOptions(source=rtc.TrackSource.SOURCE_MICROPHONE),
        )
        self._published = True
        self._started = True

    async def publish_indexed_pcm(self, first_sample_index: int, pcm16le: bytes) -> None:
        if not self._started or self._source is None:
            raise RuntimeError("publisher_not_started")
        packet = encode_indexed_pcm_packet(first_sample_index, pcm16le)
        publish_result = await self._room.local_participant.publish_data(
            packet,
            reliable=True,
            topic=INDEXED_PCM_TOPIC,
        )
        if publish_result is not None and hasattr(publish_result, "is_failure"):
            if publish_result.is_failure:
                raise RuntimeError("livekit_indexed_pcm_publish_failed")
        frame = rtc.AudioFrame(
            data=pcm16le,
            sample_rate=SAMPLE_RATE_HZ,
            num_channels=CHANNELS,
            samples_per_channel=CHUNK_FRAMES,
        )
        await self._source.capture_frame(frame)

    async def publish(self, pcm16le: bytes) -> None:
        if not self._started or self._source is None:
            raise RuntimeError("publisher_not_started")
        if len(pcm16le) != PCM_CHUNK_BYTES:
            raise ValueError("invalid_pcm_chunk_size")
        frame = rtc.AudioFrame(
            data=pcm16le,
            sample_rate=SAMPLE_RATE_HZ,
            num_channels=CHANNELS,
            samples_per_channel=CHUNK_FRAMES,
        )
        await self._source.capture_frame(frame)

    async def close(self) -> None:
        source, self._source = self._source, None
        track, self._track = self._track, None
        if track is not None and self._published:
            try:
                await self._room.local_participant.unpublish_track(track.sid)
            except Exception:
                pass
        self._published = False
        if source is not None:
            try:
                await source.aclose()
            except Exception:
                pass
        if self._connected:
            try:
                await self._room.disconnect()
            finally:
                self._connected = False
                self._started = False
