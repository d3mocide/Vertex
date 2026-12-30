from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    trimet_gtfs_enabled: bool = True
    trimet_app_id: str = ""
    soundtransit_api_key: str = ""

    database_url: str = "postgresql+asyncpg://vertex@localhost:5432/vertex"
    redis_url: str = "redis://localhost:6379"
    log_level: str = "INFO"

    region_lat: float = 45.3842
    region_lon: float = -122.7635
    bbox_min_lat: float = 44.8
    bbox_max_lat: float = 45.9
    bbox_min_lon: float = -123.5
    bbox_max_lon: float = -121.8
    region_name: str = "Default"
    region_timezone: str = "America/Los_Angeles"
    nws_alert_zones: str = ""  # presence pins alert-zone selection; value stays server-side
    # Only used to tell the capabilities endpoint whether the ODOT provider is configured.
    odot_api_key: str = ""
    wsdot_api_key: str = ""       # WSDOT Traveler API access code; never expose its value
    # Shared with the poller; never embed this credential in a stored source URL.
    meshcore_api_key: str = ""

    # Tocsin (NOAA Weather Radio). Same variables as the poller; the key is never sent to the browser.
    tocsin_url: str = ""
    tocsin_api_key: str = ""

    # Self-hosted Nominatim used for city/county boundary lookup in the
    # geofence UI (same variables as the poller). Blank disables city lookup.
    geocoder_url: str = ""
    geocoder_state: str = "Oregon"
    # ZIP-code boundaries come from the US Census TIGERweb service (sends the
    # searched ZIP to census.gov). Set false to keep lookups fully local.
    boundary_zip_lookup_enabled: bool = True

    # Ask Vertex: a question box answered by a model that looks things up in Vertex's own data (read-only). Needs a
    # model that supports tool calls. Leave the model blank to disable. Uses the server and key of
    # SUMMARY_LLM_API_BASE, so with a cloud server the data looked up for an answer is sent there.
    ask_model: str = ""
    # "none" turns thinking off, for faster answers. Blank = do not send the field.
    ask_reasoning_effort: str = "none"
    # Longest wait for one reply from the model; an answer takes two or three.
    ask_timeout_s: int = 120
    # Same variables as the poller.
    summary_llm_api_base: str = ""
    summary_llm_api_key: str = ""
    ai_service_tiers: bool = False

    # Elevation tiles for the 3D terrain view (Terrarium-encoded PNG, {z}/{x}/{y} template). Fetched by the backend and
    # cached in memory; point this at a self-hosted tile server to keep the map fully local.
    terrain_tile_url: str = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"

    # Authentication (disabled by default — set AUTH_ENABLED=true to activate)
    auth_enabled: bool = False
    auth_secret_key: str = ""       # generate: openssl rand -hex 32
    auth_token_expire_hours: int = 8
    auth_cookie_secure: bool = False
    allowed_hosts: list[str] = ["localhost", "127.0.0.1", "[::1]"]
    trusted_proxies: list[str] = ["127.0.0.1/32", "::1/128", "172.16.0.0/12"]

    cors_origins: list[str] = ["http://localhost:3000", "http://localhost"]

    cors_allow_credentials: bool = False

    @field_validator("cors_origins", mode="before")
    @classmethod
    def parse_cors_origins(cls, v):
        if isinstance(v, str):
            return [x.strip() for x in v.split(",") if x.strip()]
        return v

    @field_validator("allowed_hosts", "trusted_proxies", mode="before")
    @classmethod
    def parse_allowed_hosts(cls, v):
        if isinstance(v, str):
            return [x.strip() for x in v.split(",") if x.strip()]
        return v

    p25_audio_dir: str = "/data/audio"
    # Exact hostnames/IPs allowed to resolve to private ranges for intentional LAN integrations.
    private_host_allowlist: list[str] = []
    allow_private_ips: bool = False  # deprecated; retained only for config compatibility

    @model_validator(mode="after")
    def _check_secret(self):
        if self.auth_enabled and len(self.auth_secret_key) < 32:
            raise ValueError("AUTH_SECRET_KEY must be ≥32 chars when AUTH_ENABLED=true")
        return self

    @field_validator("private_host_allowlist", mode="before")
    @classmethod
    def parse_private_host_allowlist(cls, v):
        if isinstance(v, str):
            return [x.strip().lower().rstrip(".") for x in v.split(",") if x.strip()]
        return v

    class Config:
        env_file = ".env"


settings = Settings()
