-- Thin Eitan device push endpoints (kind:30351) and APNs delivery outbox.
-- Distinct from NIP-PL push_leases — no gateway, relay sends APNs directly
-- when BUZZ_APNS_* env vars are configured.

CREATE TABLE device_push_endpoints (
    community_id UUID NOT NULL REFERENCES communities(id),
    pubkey BYTEA NOT NULL CHECK (length(pubkey) = 32),
    installation_id TEXT NOT NULL CHECK (octet_length(installation_id) BETWEEN 1 AND 64),
    transport TEXT NOT NULL CHECK (transport = 'apns'),
    token TEXT NOT NULL CHECK (octet_length(token) BETWEEN 1 AND 256),
    topic TEXT NOT NULL CHECK (octet_length(topic) BETWEEN 1 AND 128),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (community_id, pubkey, installation_id)
);
CREATE INDEX device_push_endpoints_pubkey
    ON device_push_endpoints (community_id, pubkey);

CREATE TABLE device_push_outbox (
    community_id UUID NOT NULL REFERENCES communities(id),
    id UUID NOT NULL DEFAULT gen_random_uuid(),
    pubkey BYTEA NOT NULL CHECK (length(pubkey) = 32),
    installation_id TEXT NOT NULL CHECK (octet_length(installation_id) BETWEEN 1 AND 64),
    token TEXT NOT NULL CHECK (octet_length(token) BETWEEN 1 AND 256),
    topic TEXT NOT NULL CHECK (octet_length(topic) BETWEEN 1 AND 128),
    collapse_id TEXT NOT NULL CHECK (octet_length(collapse_id) BETWEEN 1 AND 128),
    title TEXT NOT NULL CHECK (octet_length(title) BETWEEN 1 AND 256),
    body TEXT NOT NULL CHECK (octet_length(body) BETWEEN 1 AND 512),
    payload JSONB,
    event_id BYTEA CHECK (event_id IS NULL OR length(event_id) = 32),
    state TEXT NOT NULL DEFAULT 'pending'
        CHECK (state IN ('pending', 'sending', 'delivered', 'failed')),
    attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    claim_id UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (community_id, id),
    FOREIGN KEY (community_id, pubkey, installation_id)
        REFERENCES device_push_endpoints (community_id, pubkey, installation_id)
        ON DELETE CASCADE,
    UNIQUE (community_id, pubkey, collapse_id, event_id)
);
CREATE INDEX device_push_outbox_due
    ON device_push_outbox (next_attempt_at)
    WHERE state = 'pending';

-- Author-only kind:30351 carries APNs device tokens — exclude from FTS.
DO $$
DECLARE
    existing_expression TEXT;
BEGIN
    SELECT pg_get_expr(d.adbin, d.adrelid)
      INTO existing_expression
      FROM pg_attrdef d
      JOIN pg_attribute a
        ON a.attrelid = d.adrelid
       AND a.attnum = d.adnum
     WHERE d.adrelid = 'events'::regclass
       AND a.attname = 'search_tsv';

    IF existing_expression IS NULL THEN
        RAISE EXCEPTION 'events.search_tsv generated expression not found';
    END IF;

    ALTER TABLE events DROP COLUMN search_tsv;
    EXECUTE format(
        'ALTER TABLE events ADD COLUMN search_tsv TSVECTOR GENERATED ALWAYS AS (CASE WHEN kind IN (30350, 30351) THEN NULL::tsvector ELSE (%s) END) STORED',
        existing_expression
    );
    CREATE INDEX idx_events_search_tsv ON events USING GIN (search_tsv);
END $$;
