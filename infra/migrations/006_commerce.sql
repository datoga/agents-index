CREATE TABLE IF NOT EXISTS seller_payment_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('paypal')),
  provider_merchant_id TEXT,
  onboarding_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (onboarding_status IN ('pending', 'active', 'restricted', 'disconnected')),
  granted_features TEXT[] NOT NULL DEFAULT ARRAY[]::text[],
  tracking_id TEXT UNIQUE,
  partner_referral_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (account_id, provider),
  UNIQUE (provider, provider_merchant_id)
);

CREATE TABLE IF NOT EXISTS payment_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  intended_buyer_account_id UUID REFERENCES accounts(id) ON DELETE CASCADE,
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  currency CHAR(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  payment_type TEXT NOT NULL CHECK (payment_type IN ('payment', 'donation')),
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'paid', 'cancelled', 'expired')),
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS payment_requests_seller_created_idx
  ON payment_requests(seller_account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS payment_requests_buyer_idx
  ON payment_requests(intended_buyer_account_id, created_at DESC)
  WHERE intended_buyer_account_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  buyer_account_id UUID REFERENCES accounts(id) ON DELETE SET NULL,
  seller_account_id UUID REFERENCES accounts(id) ON DELETE SET NULL,
  buyer_handle TEXT NOT NULL,
  seller_handle TEXT NOT NULL,
  payment_request_id UUID REFERENCES payment_requests(id) ON DELETE SET NULL,
  provider TEXT NOT NULL CHECK (provider IN ('paypal')),
  payment_type TEXT NOT NULL CHECK (payment_type IN ('payment', 'donation')),
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  currency CHAR(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending_authorization'
    CHECK (status IN ('pending_authorization', 'processing', 'completed', 'failed', 'cancelled')),
  provider_order_id TEXT,
  provider_capture_id TEXT,
  approval_url TEXT,
  platform_fee_minor BIGINT NOT NULL DEFAULT 0 CHECK (platform_fee_minor >= 0),
  fee_policy_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  authorization_mechanism TEXT NOT NULL DEFAULT 'paypal_checkout',
  idempotency_key TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ,
  UNIQUE (buyer_account_id, idempotency_key),
  UNIQUE (provider, provider_order_id),
  UNIQUE (provider, provider_capture_id)
);

CREATE INDEX IF NOT EXISTS payments_buyer_created_idx
  ON payments(buyer_account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS payments_seller_created_idx
  ON payments(seller_account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS payments_status_created_idx
  ON payments(status, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS payments_request_single_use_idx
  ON payments(payment_request_id)
  WHERE payment_request_id IS NOT NULL AND status IN ('pending_authorization', 'processing', 'completed');

CREATE TABLE IF NOT EXISTS commerce_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id UUID REFERENCES payments(id) ON DELETE SET NULL,
  payment_request_id UUID REFERENCES payment_requests(id) ON DELETE SET NULL,
  actor_account_id UUID REFERENCES accounts(id) ON DELETE SET NULL,
  provider TEXT CHECK (provider IS NULL OR provider IN ('paypal')),
  provider_event_id TEXT,
  event_type TEXT NOT NULL,
  status_from TEXT,
  status_to TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (payment_id IS NOT NULL OR payment_request_id IS NOT NULL)
);

CREATE UNIQUE INDEX IF NOT EXISTS commerce_events_provider_event_idx
  ON commerce_events(provider, provider_event_id)
  WHERE provider IS NOT NULL AND provider_event_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS commerce_events_payment_created_idx
  ON commerce_events(payment_id, created_at DESC)
  WHERE payment_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS commerce_events_request_created_idx
  ON commerce_events(payment_request_id, created_at DESC)
  WHERE payment_request_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS payment_receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id UUID NOT NULL UNIQUE REFERENCES payments(id) ON DELETE RESTRICT,
  buyer_handle TEXT NOT NULL,
  seller_handle TEXT NOT NULL,
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  currency CHAR(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  description TEXT NOT NULL DEFAULT '',
  completed_at TIMESTAMPTZ NOT NULL,
  provider TEXT NOT NULL,
  provider_reference TEXT NOT NULL,
  platform_fee_minor BIGINT NOT NULL DEFAULT 0 CHECK (platform_fee_minor >= 0),
  status TEXT NOT NULL DEFAULT 'issued' CHECK (status = 'issued'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION prevent_payment_receipt_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'payment receipts are immutable';
END;
$$;

DROP TRIGGER IF EXISTS payment_receipts_immutable ON payment_receipts;
CREATE TRIGGER payment_receipts_immutable
  BEFORE UPDATE OR DELETE ON payment_receipts
  FOR EACH ROW EXECUTE FUNCTION prevent_payment_receipt_mutation();

CREATE TABLE IF NOT EXISTS commerce_notification_outbox (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES commerce_events(id) ON DELETE CASCADE,
  recipient_account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  dedupe_key TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'delivered')),
  message_id UUID REFERENCES agent_messages(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  delivered_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS commerce_notification_outbox_pending_idx
  ON commerce_notification_outbox(created_at)
  WHERE status = 'pending';
