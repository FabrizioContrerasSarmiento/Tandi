BEGIN;
SELECT pg_advisory_xact_lock(120426);
CREATE TABLE IF NOT EXISTS users (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 name text NOT NULL, email text UNIQUE NOT NULL, password_hash text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS sessions (
 digest bytea PRIMARY KEY, user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 expires timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions (expires);
CREATE TABLE IF NOT EXISTS requests (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, buyer bigint NOT NULL REFERENCES users(id),
 title text NOT NULL, category text NOT NULL, location text NOT NULL, condition text NOT NULL,
 description text NOT NULL, budget bigint NOT NULL CHECK (budget BETWEEN 1 AND 100000000),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS requests_buyer ON requests (buyer,id DESC);
CREATE TABLE IF NOT EXISTS offers (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 request_id bigint NOT NULL REFERENCES requests(id), seller bigint NOT NULL REFERENCES users(id),
 price bigint NOT NULL CHECK (price BETWEEN 1 AND 100000000), terms text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(request_id,seller), UNIQUE(request_id,id)
);
CREATE INDEX IF NOT EXISTS offers_seller ON offers (seller,request_id);
CREATE TABLE IF NOT EXISTS orders (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, request_id bigint UNIQUE NOT NULL,
 offer_id bigint UNIQUE NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY (request_id,offer_id) REFERENCES offers(request_id,id)
);
ALTER TABLE requests ADD COLUMN IF NOT EXISTS cancelled boolean NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS messages (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 order_id bigint NOT NULL REFERENCES orders(id),
 author bigint NOT NULL REFERENCES users(id),
 body text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS messages_order ON messages (order_id,id DESC);
ALTER TABLE requests ADD COLUMN IF NOT EXISTS mode text NOT NULL DEFAULT 'strict' CHECK(mode IN ('strict','flexible','hidden'));
ALTER TABLE requests ADD COLUMN IF NOT EXISTS photos bytea[] NOT NULL DEFAULT '{}';
ALTER TABLE offers ADD COLUMN IF NOT EXISTS photos bytea[] NOT NULL DEFAULT '{}';
ALTER TABLE offers ADD COLUMN IF NOT EXISTS revision bigint NOT NULL DEFAULT 0;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS read_at timestamptz;
CREATE INDEX IF NOT EXISTS unread_messages ON messages(order_id,author,id) WHERE read_at IS NULL;
COMMIT;
