ALTER TABLE calls ADD COLUMN import_failure_code TEXT;

CREATE TABLE call_import_events (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    call_id UUID NOT NULL REFERENCES calls(id) ON DELETE CASCADE,
    status TEXT NOT NULL,
    failure_code TEXT,
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX call_import_events_by_call ON call_import_events (call_id, id DESC);

CREATE FUNCTION record_call_import_event() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        INSERT INTO call_import_events (call_id, status, occurred_at)
        VALUES (NEW.id, NEW.status, NEW.created_at);
    ELSIF NEW.status IS DISTINCT FROM OLD.status OR
          (NEW.status = 'processing' AND NEW.claimed_at IS DISTINCT FROM OLD.claimed_at) THEN
        INSERT INTO call_import_events (call_id, status, failure_code)
        VALUES (NEW.id, NEW.status, NEW.import_failure_code);
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER call_import_status_event
AFTER INSERT OR UPDATE OF status, claimed_at ON calls
FOR EACH ROW EXECUTE FUNCTION record_call_import_event();
