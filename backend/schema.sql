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
ALTER TABLE users ADD COLUMN IF NOT EXISTS bio text NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar bytea;
ALTER TABLE offers ADD COLUMN IF NOT EXISTS counter bigint;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS method text NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS paid boolean NOT NULL DEFAULT false;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS tracking text NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS received boolean NOT NULL DEFAULT false;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS checkout text NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS attempt int NOT NULL DEFAULT 1;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS issue text NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS reporter bigint REFERENCES users;

CREATE TABLE IF NOT EXISTS favorites (
 owner bigint REFERENCES users, request_id bigint REFERENCES requests, PRIMARY KEY(owner,request_id));
CREATE TABLE IF NOT EXISTS searches (
 owner bigint REFERENCES users, query text NOT NULL, category text NOT NULL, sorting text NOT NULL, PRIMARY KEY(owner,query,category,sorting));
CREATE TABLE IF NOT EXISTS reviews (
 order_id bigint REFERENCES orders, author bigint REFERENCES users, recipient bigint REFERENCES users,
 stars int NOT NULL CHECK(stars BETWEEN 1 AND 5), comment text NOT NULL, PRIMARY KEY(order_id,author));
CREATE INDEX IF NOT EXISTS reviews_recipient ON reviews(recipient,order_id DESC);
CREATE TABLE IF NOT EXISTS alerts (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, recipient bigint REFERENCES users,
 request_id bigint REFERENCES requests, event text NOT NULL, seen boolean NOT NULL DEFAULT false);
CREATE INDEX IF NOT EXISTS alerts_user ON alerts(recipient,id DESC);
CREATE OR REPLACE FUNCTION notify_market() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target bigint; label text; buyer_id bigint;
BEGIN
 SELECT buyer INTO buyer_id FROM requests WHERE id=NEW.request_id;
 target:=buyer_id;
 IF TG_TABLE_NAME='offers' THEN
   IF TG_OP='INSERT' THEN label:='New offer';
   ELSIF NEW.counter IS NOT NULL THEN target:=NEW.seller; label:='New counteroffer';
   ELSIF OLD.counter IS NOT NULL AND NEW.price=OLD.counter THEN label:='Price agreed. Review to confirm';
   ELSE label:='Offer updated'; END IF;
 ELSE
   SELECT seller INTO target FROM offers WHERE id=NEW.offer_id;
   IF TG_OP='INSERT' THEN label:='Your offer was accepted';
   ELSIF OLD.issue<>NEW.issue THEN
     IF coalesce(NEW.reporter,OLD.reporter)=target THEN target:=buyer_id; END IF;
     label:=CASE WHEN NEW.issue='' THEN 'Issue resolved' ELSE 'Order issue reported' END;
   ELSIF OLD.received<>NEW.received THEN label:='Delivery confirmed';
   ELSIF OLD.tracking<>NEW.tracking THEN label:='Delivery update';target:=buyer_id;
   ELSIF OLD.paid<>NEW.paid THEN label:='Payment confirmed';target:=buyer_id;
   ELSIF OLD.method<>NEW.method THEN label:='Payment method selected';
   ELSE RETURN NEW; END IF;
 END IF;
 INSERT INTO alerts(recipient,request_id,event) VALUES(target,NEW.request_id,label);
 RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER offer_alert AFTER INSERT OR UPDATE ON offers FOR EACH ROW EXECUTE FUNCTION notify_market();
CREATE OR REPLACE TRIGGER order_alert AFTER INSERT OR UPDATE ON orders FOR EACH ROW EXECUTE FUNCTION notify_market();
COMMIT;
