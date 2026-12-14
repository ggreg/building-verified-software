"""Claim Ledger: a local, transactional teaching implementation (Python 3.10+)."""
from contextlib import contextmanager, closing
import json
import sqlite3


class LedgerError(Exception):
    pass


class Conflict(LedgerError):
    pass


class CapacityUnavailable(LedgerError):
    pass


class StaleTicket(LedgerError):
    pass


class InvalidRequest(LedgerError):
    pass


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False)


def identity(value):
    if not isinstance(value, str) or not value.strip() or len(value) > 128:
        raise InvalidRequest("Identifiers must be nonempty strings of at most 128 characters")
    return value


class Ledger:
    """One durable SQLite ledger; callers are trusted local demo clients.

    Each method opens its own connection. Every writer uses BEGIN IMMEDIATE.
    before_commit is a test hook, never an HTTP parameter.
    """
    def __init__(self, path, capacity=2, tenant_limit=2, before_commit=None):
        if type(capacity) is not int or type(tenant_limit) is not int or min(capacity, tenant_limit) < 1:
            raise InvalidRequest("Capacity and tenant limit must be positive integers")
        self.path = str(path)
        self.before_commit = before_commit
        with closing(self._connect()) as db:
            db.executescript("""
              CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY CHECK(id=1), capacity INTEGER, tenant_limit INTEGER);
              CREATE TABLE IF NOT EXISTS requests (
                id INTEGER PRIMARY KEY, tenant TEXT NOT NULL, request_key TEXT NOT NULL,
                width INTEGER NOT NULL CHECK(width>0), phase TEXT NOT NULL
                CHECK(phase IN ('Waiting','Active','Released','Cancelled')),
                tickets TEXT NOT NULL DEFAULT '[]', UNIQUE(tenant,request_key));
              CREATE TABLE IF NOT EXISTS devices (
                name TEXT PRIMARY KEY, generation INTEGER NOT NULL CHECK(generation>=0),
                request_id INTEGER REFERENCES requests(id));
              CREATE TABLE IF NOT EXISTS publications (
                request_id INTEGER PRIMARY KEY REFERENCES requests(id), payload TEXT NOT NULL);
              CREATE TABLE IF NOT EXISTS events (
                seq INTEGER PRIMARY KEY, kind TEXT NOT NULL, request_id INTEGER NOT NULL REFERENCES requests(id));
            """)
            db.execute("BEGIN IMMEDIATE")
            existing = db.execute("SELECT * FROM settings WHERE id=1").fetchone()
            if not existing:
                db.execute("INSERT INTO settings VALUES(1,?,?)", (capacity, tenant_limit))
                db.executemany("INSERT INTO devices VALUES(?,0,NULL)", [(f"gpu-{n}",) for n in range(capacity)])
            db.commit()

    def _connect(self):
        db = sqlite3.connect(self.path, timeout=10, isolation_level=None)
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys=ON")
        db.execute("PRAGMA synchronous=FULL")
        return db

    @contextmanager
    def _tx(self, operation):
        db = self._connect()
        try:
            db.execute("BEGIN IMMEDIATE")
            yield db
            if self.before_commit:
                self.before_commit(operation)
            db.commit()
        except BaseException:
            if db.in_transaction:
                db.rollback()
            raise
        finally:
            db.close()

    @staticmethod
    def _row(db, tenant, request_key):
        identity(tenant); identity(request_key)
        row = db.execute("SELECT * FROM requests WHERE tenant=? AND request_key=?", (tenant, request_key)).fetchone()
        if row is None:
            raise InvalidRequest("Unknown request")
        return row

    @staticmethod
    def _result(row):
        return {"tenant": row["tenant"], "key": row["request_key"], "width": row["width"],
                "phase": row["phase"], "tickets": json.loads(row["tickets"])}

    @staticmethod
    def _event(db, kind, row):
        db.execute("INSERT INTO events(kind,request_id) VALUES(?,?)", (kind, row["id"]))

    @staticmethod
    def _validate_tickets(db, row, tickets):
        if canonical(tickets) != row["tickets"]:
            raise StaleTicket("Ticket set differs from the original grant")
        if row["phase"] != "Active":
            raise StaleTicket("Grant is no longer active")
        for ticket in tickets:
            device = db.execute("SELECT * FROM devices WHERE name=?", (ticket["device"],)).fetchone()
            if device is None or device["request_id"] != row["id"] or device["generation"] != ticket["generation"]:
                raise StaleTicket("Device ownership or generation has changed")

    def submit(self, tenant, request_key, width):
        identity(tenant); identity(request_key)
        if type(width) is not int or width < 1:
            raise InvalidRequest("Width must be a positive integer")
        with self._tx("submit") as db:
            config = db.execute("SELECT * FROM settings").fetchone()
            if width > min(config["capacity"], config["tenant_limit"]):
                raise InvalidRequest("Request cannot fit within the pool and tenant limit")
            old = db.execute("SELECT * FROM requests WHERE tenant=? AND request_key=?", (tenant, request_key)).fetchone()
            if old:
                if old["width"] != width:
                    raise Conflict("A logical request key cannot change its width")
                return self._result(old)
            db.execute("INSERT INTO requests(tenant,request_key,width,phase) VALUES(?,?,?,'Waiting')", (tenant, request_key, width))
            row = self._row(db, tenant, request_key)
            self._event(db, "submit", row)
            return self._result(row)

    def claim(self, tenant, request_key):
        with self._tx("claim") as db:
            row = self._row(db, tenant, request_key)
            if row["phase"] != "Waiting":
                return self._result(row)  # Retries never allocate another incarnation.
            limit = db.execute("SELECT tenant_limit FROM settings").fetchone()[0]
            used = db.execute("SELECT COUNT(*) FROM devices d JOIN requests r ON d.request_id=r.id WHERE r.tenant=?", (tenant,)).fetchone()[0]
            free = db.execute("SELECT * FROM devices WHERE request_id IS NULL ORDER BY name LIMIT ?", (row["width"],)).fetchall()
            if used + row["width"] > limit or len(free) != row["width"]:
                raise CapacityUnavailable("No affordable complete placement is available")
            tickets = []
            for device in free:
                generation = device["generation"] + 1
                db.execute("UPDATE devices SET request_id=?,generation=? WHERE name=?", (row["id"], generation, device["name"]))
                tickets.append({"device": device["name"], "generation": generation})
            db.execute("UPDATE requests SET phase='Active',tickets=? WHERE id=?", (canonical(tickets), row["id"]))
            self._event(db, "claim", row)
            return self._result(self._row(db, tenant, request_key))

    def cancel(self, tenant, request_key):
        with self._tx("cancel") as db:
            row = self._row(db, tenant, request_key)
            if row["phase"] == "Waiting":
                db.execute("UPDATE requests SET phase='Cancelled' WHERE id=?", (row["id"],))
                self._event(db, "cancel", row)
                return "Cancelled"
            if row["phase"] == "Cancelled":
                return "Cancelled"
            return "TooLate"  # Not a promise that already-claimed work will stop.

    def release(self, tenant, request_key, tickets):
        with self._tx("release") as db:
            row = self._row(db, tenant, request_key)
            if canonical(tickets) != row["tickets"]:
                raise StaleTicket("Release must identify the original ticket set")
            if row["phase"] == "Released":
                return "Released"  # Replaying an old release cannot touch a new grant.
            self._validate_tickets(db, row, tickets)
            db.execute("UPDATE devices SET request_id=NULL WHERE request_id=?", (row["id"],))
            db.execute("UPDATE requests SET phase='Released' WHERE id=?", (row["id"],))
            self._event(db, "release", row)
            return "Released"

    def publish(self, tenant, request_key, tickets, payload):
        encoded = canonical(payload)
        with self._tx("publish") as db:
            row = self._row(db, tenant, request_key)
            if canonical(tickets) != row["tickets"]:
                raise StaleTicket("Publication must identify the original ticket set")
            prior = db.execute("SELECT payload FROM publications WHERE request_id=?", (row["id"],)).fetchone()
            if prior:
                if prior[0] != encoded:
                    raise Conflict("A publication key is already bound to a different payload")
                return json.loads(prior[0])  # Historical replay; no new effect, even after release.
            self._validate_tickets(db, row, tickets)
            db.execute("INSERT INTO publications VALUES(?,?)", (row["id"], encoded))
            self._event(db, "publish", row)
            return payload

    def snapshot(self):
        db = self._connect()
        try:
            db.execute("BEGIN")  # One coherent read of all related tables.
            return {name: [dict(row) for row in db.execute(f"SELECT * FROM {name} ORDER BY 1")]
                    for name in ("settings", "requests", "devices", "publications", "events")}
        finally:
            if db.in_transaction:
                db.rollback()
            db.close()
