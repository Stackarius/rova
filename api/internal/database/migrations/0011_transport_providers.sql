-- 0011_transport_providers.sql
-- Multi-provider transport catalogue: providers, the services they run between
-- stations, and reported availability. Fares are only shown when verified.

CREATE TABLE IF NOT EXISTS transport_providers (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name          TEXT NOT NULL,
    slug          TEXT NOT NULL UNIQUE,
    description   TEXT NOT NULL DEFAULT '',
    contact_phone TEXT NOT NULL DEFAULT '',
    active        BOOLEAN NOT NULL DEFAULT TRUE,
    -- Seeded demonstration providers are flagged so the UI can label them.
    is_demo       BOOLEAN NOT NULL DEFAULT FALSE,
    created_by    UUID REFERENCES users(id),
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- An operator account can be linked to the provider it manages. Coordinators
-- and admins are not linked and can manage every provider.
ALTER TABLE users ADD COLUMN IF NOT EXISTS provider_id UUID REFERENCES transport_providers(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_users_provider ON users (provider_id);

CREATE TABLE IF NOT EXISTS transport_services (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    provider_id             UUID NOT NULL REFERENCES transport_providers(id) ON DELETE CASCADE,
    name                    TEXT NOT NULL,
    category                TEXT NOT NULL CHECK (category IN ('CAMPUS_BUS','TOWN_GBORO','CAB','KEKE','OTHER')),
    origin_station_id       UUID NOT NULL REFERENCES stations(id),
    destination_station_id  UUID NOT NULL REFERENCES stations(id),
    route_id                UUID REFERENCES routes(id) ON DELETE SET NULL,
    -- Fare in kobo. It is only exposed to students once fare_verified is true;
    -- only coordinators/admins may verify a fare.
    fare_kobo               BIGINT CHECK (fare_kobo IS NULL OR fare_kobo >= 0),
    fare_verified           BOOLEAN NOT NULL DEFAULT FALSE,
    capacity                INTEGER CHECK (capacity IS NULL OR capacity > 0),
    vehicles_available      INTEGER NOT NULL DEFAULT 0 CHECK (vehicles_available >= 0),
    service_status          TEXT NOT NULL DEFAULT 'UNAVAILABLE'
                            CHECK (service_status IN ('AVAILABLE','LIMITED','UNAVAILABLE')),
    status_note             TEXT NOT NULL DEFAULT '',
    status_updated_at       TIMESTAMPTZ,
    status_updated_by       UUID REFERENCES users(id),
    active                  BOOLEAN NOT NULL DEFAULT TRUE,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_transport_service_stations CHECK (origin_station_id <> destination_station_id),
    CONSTRAINT chk_transport_service_fare CHECK (NOT fare_verified OR fare_kobo IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_transport_services_origin ON transport_services (origin_station_id, active);
CREATE INDEX IF NOT EXISTS idx_transport_services_dest ON transport_services (destination_station_id, active);
CREATE INDEX IF NOT EXISTS idx_transport_services_category ON transport_services (category, active);
CREATE INDEX IF NOT EXISTS idx_transport_services_provider ON transport_services (provider_id, active);
-- A provider cannot list the same active service twice.
CREATE UNIQUE INDEX IF NOT EXISTS uq_transport_service_active
    ON transport_services (provider_id, origin_station_id, destination_station_id, category)
    WHERE active;
