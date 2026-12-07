-- Per-organization encrypted Gemini API key and optional model override.
ALTER TABLE orgs ADD COLUMN IF NOT EXISTS gemini_api_key_enc TEXT;
ALTER TABLE orgs ADD COLUMN IF NOT EXISTS gemini_model TEXT;
