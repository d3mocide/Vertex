from datetime import datetime
from typing import Optional
from sqlalchemy import String, Float, DateTime, Text, JSON, ForeignKey, Index, Boolean, Integer, func, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship
from geoalchemy2 import Geometry

from db.session import Base


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    username: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(256))
    role: Mapped[str] = mapped_column(String(32), default="admin")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    last_login: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    api_key_hash: Mapped[Optional[str]] = mapped_column(String(128), nullable=True, unique=True, index=True)
    token_version: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")


class UserPreference(Base):
    __tablename__ = "user_preferences"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    username: Mapped[str] = mapped_column(String(64), index=True)
    key: Mapped[str] = mapped_column(String(128))
    value: Mapped[Optional[dict]] = mapped_column(JSON, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    __table_args__ = (Index("ix_user_preferences_username_key", "username", "key", unique=True),)


class Entity(Base):
    __tablename__ = "entities"

    entity_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    entity_type: Mapped[str] = mapped_column(String(32), index=True)
    source: Mapped[str] = mapped_column(String(32), index=True)
    display_name: Mapped[Optional[str]] = mapped_column(String(128))
    identity: Mapped[Optional[dict]] = mapped_column(JSON)
    tags: Mapped[Optional[list]] = mapped_column(JSON)
    first_seen: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    # Not indexed on purpose: it changes on almost every write, and an index on it would stop those updates being
    # done in place (see db/init/01_schema.sql). The poller sets fillfactor 70 on this table.
    last_seen: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    region_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True, index=True)

    observations: Mapped[list["Observation"]] = relationship(back_populates="entity")


class Observation(Base):
    __tablename__ = "observations"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    entity_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("entities.entity_id", ondelete="CASCADE"), index=True
    )
    ts: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    lat: Mapped[Optional[float]] = mapped_column(Float)
    lon: Mapped[Optional[float]] = mapped_column(Float)
    altitude: Mapped[Optional[float]] = mapped_column(Float)
    heading: Mapped[Optional[float]] = mapped_column(Float)
    speed: Mapped[Optional[float]] = mapped_column(Float)
    vertical_rate: Mapped[Optional[float]] = mapped_column(Float)
    status: Mapped[Optional[str]] = mapped_column(String(64))
    signal_quality: Mapped[Optional[float]] = mapped_column(Float)
    raw_payload: Mapped[Optional[dict]] = mapped_column(JSON)
    geom: Mapped[Optional[object]] = mapped_column(Geometry("POINT", srid=4326))

    entity: Mapped["Entity"] = relationship(back_populates="observations")

    __table_args__ = (Index("ix_observations_entity_ts", "entity_id", "ts"),)


class Event(Base):
    __tablename__ = "events"

    event_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    event_type: Mapped[str] = mapped_column(String(64), index=True)
    entity_id: Mapped[Optional[str]] = mapped_column(String(64), index=True)
    ts: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    severity: Mapped[str] = mapped_column(String(16), default="info")
    summary: Mapped[str] = mapped_column(Text)
    details: Mapped[Optional[dict]] = mapped_column(JSON)


class WeatherObservation(Base):
    """History of the primary-station reading + AQI (the live feed only holds the latest)."""
    __tablename__ = "weather_observations"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    ts: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    station: Mapped[str] = mapped_column(String(128))
    temp_f: Mapped[Optional[float]] = mapped_column(Float)
    humidity: Mapped[Optional[float]] = mapped_column(Float)
    wind_mph: Mapped[Optional[float]] = mapped_column(Float)
    wind_gust_mph: Mapped[Optional[float]] = mapped_column(Float)
    wind_dir: Mapped[Optional[str]] = mapped_column(String(8))
    condition: Mapped[Optional[str]] = mapped_column(String(128))
    aqi: Mapped[Optional[int]] = mapped_column(Integer)
    aqi_label: Mapped[Optional[str]] = mapped_column(String(64))

    __table_args__ = (UniqueConstraint("station", "ts", name="uq_weather_obs_station_ts"),)


class AcarsMessage(Base):
    __tablename__ = "acars_messages"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    station_id: Mapped[Optional[str]] = mapped_column(Text)
    tail: Mapped[Optional[str]] = mapped_column(Text, index=True)
    flight: Mapped[Optional[str]] = mapped_column(Text, index=True)
    freq: Mapped[Optional[str]] = mapped_column(Text)
    label: Mapped[Optional[str]] = mapped_column(Text)
    msg_num: Mapped[Optional[str]] = mapped_column(Text)
    msg_text: Mapped[Optional[str]] = mapped_column(Text)
    error: Mapped[int] = mapped_column(default=0)
    mode: Mapped[Optional[str]] = mapped_column(Text)
    ts: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (
        UniqueConstraint("station_id", "tail", "freq", "ts", name="uq_acars_frame"),
        Index("ix_acars_tail", "tail", "ts"),
    )


class Geofence(Base):
    __tablename__ = "geofences"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(128))
    description: Mapped[Optional[str]] = mapped_column(Text)
    zone_type: Mapped[str] = mapped_column(String(32), default="alert")
    geofence_shape: Mapped[str] = mapped_column(String(16), default="polygon")
    center_lat: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    center_lon: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    radius_m: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    dwell_seconds: Mapped[int] = mapped_column(default=0)
    # Polygon or MultiPolygon (city limits can have detached parts); matches the
    # GEOMETRY(GEOMETRY, 4326) column in db/init/01_schema.sql.
    geom: Mapped[object] = mapped_column(Geometry("GEOMETRY", srid=4326))
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class RadioStream(Base):
    __tablename__ = "radio_streams"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(128))
    url: Mapped[str] = mapped_column(String(512))
    format: Mapped[str] = mapped_column(String(16), default="mp3")
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    source: Mapped[str] = mapped_column(String(16), default="config")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class NewsFeed(Base):
    __tablename__ = "news_feeds"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(128))
    url: Mapped[Optional[str]] = mapped_column(String(512), nullable=True)
    format: Mapped[str] = mapped_column(String(32), default="rss")
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    source: Mapped[str] = mapped_column(String(16), default="config")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class PollerSource(Base):
    __tablename__ = "poller_sources"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    type: Mapped[str] = mapped_column(String(32), index=True)
    name: Mapped[str] = mapped_column(String(128))
    url: Mapped[str] = mapped_column(String(512))
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    source: Mapped[str] = mapped_column(String(16), default="config")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class AlertZoneConfig(Base):
    __tablename__ = "alert_zone_configs"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    zone_code: Mapped[str] = mapped_column(String(32), unique=True)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    source: Mapped[str] = mapped_column(String(16), default="config")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class AlertFeedConfig(Base):
    __tablename__ = "alert_feed_configs"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(128))
    url: Mapped[str] = mapped_column(String(512))
    format: Mapped[str] = mapped_column(String(32), default="rss")
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    source: Mapped[str] = mapped_column(String(16), default="config")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class MqttSource(Base):
    __tablename__ = "mqtt_sources"

    id:           Mapped[int]  = mapped_column(primary_key=True, autoincrement=True)
    name:         Mapped[str]  = mapped_column(String(128), unique=True)
    normalizer:   Mapped[str]  = mapped_column(String(32), index=True)
    broker:       Mapped[str]  = mapped_column(String(256), default="mosquitto")
    port:         Mapped[int]  = mapped_column(Integer, default=1883)
    topic:        Mapped[str]  = mapped_column(String(512))
    qos:          Mapped[int]  = mapped_column(Integer, default=0)
    auth_enabled: Mapped[bool] = mapped_column(Boolean, default=False)
    enabled:      Mapped[bool] = mapped_column(Boolean, default=True)
    source:       Mapped[str]  = mapped_column(String(16), default="config")
    created_at:   Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at:   Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class AlertRule(Base):
    __tablename__ = "alert_rules"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(128), index=True)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    trigger_type: Mapped[str] = mapped_column(String(32), index=True)
    rule_filter: Mapped[Optional[dict]] = mapped_column(JSON, nullable=True)
    action_type: Mapped[str] = mapped_column(String(32), default="webhook_post")
    action_config: Mapped[dict] = mapped_column(JSON)
    cooldown_seconds: Mapped[Optional[int]] = mapped_column(nullable=True)
    max_per_hour: Mapped[Optional[int]] = mapped_column(nullable=True)
    dedup_key: Mapped[Optional[str]] = mapped_column(String(256), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class Talkgroup(Base):
    __tablename__ = "talkgroups"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    tgid: Mapped[int] = mapped_column(unique=True, index=True)
    name: Mapped[str] = mapped_column(String(128))
    priority: Mapped[int] = mapped_column(default=3)
    color: Mapped[str] = mapped_column(String(16), default="#FFB800")
    scan_enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class CustomLayer(Base):
    __tablename__ = "custom_layers"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(128))
    geojson: Mapped[dict] = mapped_column(JSON)
    style: Mapped[Optional[dict]] = mapped_column(JSON, nullable=True)
    visible: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class EntityMissionTag(Base):
    __tablename__ = "entity_mission_tags"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    entity_id: Mapped[str] = mapped_column(String(64), index=True)
    tag: Mapped[str] = mapped_column(String(64))
    color: Mapped[str] = mapped_column(String(16), default="#FFB800")
    created_by: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class P25Recording(Base):
    __tablename__ = "p25_recordings"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    call_id: Mapped[str] = mapped_column(String(64), index=True)
    tgid: Mapped[int] = mapped_column(index=True)
    tag: Mapped[str] = mapped_column(String(128), default="")
    file_path: Mapped[str] = mapped_column(String(512), index=True)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    ended_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    duration_s: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    file_size_bytes: Mapped[Optional[int]] = mapped_column(nullable=True)
    transcription: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    # The transcript with misheard street names replaced (poller/street_corrections.py); null when nothing changed.
    transcription_corrected: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    streets_checked_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    # [[word, probability], ...] from the speech server, when it sends them.
    transcription_words: Mapped[Optional[list]] = mapped_column(JSON, nullable=True)


class EmsSyndromeHourly(Base):
    """Hourly counts of EMS pre-arrival patient reports per syndrome (poller/ems_syndromes.py); counts only, no text."""
    __tablename__ = "ems_syndrome_hourly"

    hour: Mapped[datetime] = mapped_column(DateTime(timezone=True), primary_key=True)
    syndrome: Mapped[str] = mapped_column(String(32), primary_key=True)
    n: Mapped[int] = mapped_column(Integer)


class Annotation(Base):
    __tablename__ = "annotations"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    annotation_type: Mapped[str] = mapped_column(String(16))
    label: Mapped[Optional[str]] = mapped_column(String(256), nullable=True)
    color: Mapped[str] = mapped_column(String(16), default="#FFB800")
    geojson: Mapped[dict] = mapped_column(JSON)
    created_by: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    expires_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    # TAK UID from originating CoT event — set for annotations ingest from openTAK;
    # used to deduplicate rebroadcasts and correlate with incoming delete events.
    tak_uid: Mapped[Optional[str]] = mapped_column(String(128), nullable=True, index=True)


class MeshLink(Base):
    __tablename__ = "mesh_links"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    source_url: Mapped[str] = mapped_column(Text)
    node_a: Mapped[str] = mapped_column(String(64), index=True)
    node_b: Mapped[str] = mapped_column(String(64), index=True)
    snr: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    link_quality: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    last_seen: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)

    __table_args__ = (
        UniqueConstraint("source_url", "node_a", "node_b", name="mesh_links_unique"),
    )


class AppSetting(Base):
    """Small key/value store for settings changed at runtime (currently the operator's region).

    Environment variables still win; this holds what was chosen in the app. Read by the backend and
    by the poller (which restarts itself when the region changes).
    """
    __tablename__ = "app_settings"

    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    value: Mapped[dict] = mapped_column(JSON)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
