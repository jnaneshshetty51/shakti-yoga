#!/usr/bin/env python3
"""
Convert a Postgres backup (deploy/backup.sh output: plain `pg_dump`, optionally
.gz) into INSERT statements for the D1 schema in prisma/d1/0001_init.sql.

    python3 scripts/pg-dump-to-d1.py backups/daily/pg-XXXX.sql.gz > d1-import.sql
    npx wrangler d1 execute shaktiyoga --local  --file d1-import.sql   # try it first
    npx wrangler d1 execute shaktiyoga --remote --file d1-import.sql

Run it against an EMPTY database that has the migrations applied.
Problems that would make the import wrong (unknown columns, emails that
differ only by case) stop the script with a message instead of writing SQL.
"""
import gzip
import json
import re
import sqlite3
import sys
from pathlib import Path

SCHEMA = Path(__file__).resolve().parent.parent / "prisma" / "d1" / "0001_init.sql"
ROWS_PER_INSERT = 50
SKIP_TABLES = {"_prisma_migrations"}
# Postgres text[] columns that became JSON arrays in D1.
LIST_COLUMNS = {
    ("StaffProfile", "specialties"), ("ClassBatch", "daysOfWeek"), ("Content", "mediaUrls"),
    ("Content", "tags"), ("Content", "audience"), ("Plan", "features"), ("Retreat", "images"),
}

COPY_RE = re.compile(r'^COPY (?:public\.)?"?([A-Za-z0-9_]+)"? \((.*)\) FROM stdin;$')
ESCAPES = {"b": "\b", "f": "\f", "n": "\n", "r": "\r", "t": "\t", "v": "\v", "\\": "\\"}


def d1_columns():
    """table -> {column: declared type} for the D1 schema."""
    db = sqlite3.connect(":memory:")
    db.executescript(SCHEMA.read_text())
    tables = [r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")]
    return {t: {c[1]: c[2].upper() for c in db.execute(f'PRAGMA table_info("{t}")')} for t in tables}


def unescape(field):
    """Postgres COPY text format -> Python str, or None for \\N."""
    if field == r"\N":
        return None
    out, i = [], 0
    while i < len(field):
        ch = field[i]
        if ch != "\\":
            out.append(ch)
            i += 1
            continue
        nxt = field[i + 1]
        if nxt in ESCAPES:
            out.append(ESCAPES[nxt])
            i += 2
        elif nxt == "x":
            m = re.match(r"[0-9a-fA-F]{1,2}", field[i + 2:])
            out.append(chr(int(m.group(0), 16)))
            i += 2 + len(m.group(0))
        elif nxt.isdigit():
            m = re.match(r"[0-7]{1,3}", field[i + 1:])
            out.append(chr(int(m.group(0), 8)))
            i += 1 + len(m.group(0))
        else:
            out.append(nxt)
            i += 2
    return "".join(out)


def pg_array(text):
    """Postgres text[] literal like {a,"b c","d\\"e"} -> list of str."""
    inner = text[1:-1]
    items, cur, quoted, i, was_quoted = [], [], False, 0, False
    while i < len(inner):
        ch = inner[i]
        if quoted:
            if ch == "\\":
                cur.append(inner[i + 1])
                i += 2
                continue
            if ch == '"':
                quoted = False
            else:
                cur.append(ch)
        elif ch == '"':
            quoted, was_quoted = True, True
        elif ch == ",":
            items.append("".join(cur))
            cur, was_quoted = [], False
        else:
            cur.append(ch)
        i += 1
    if inner:
        val = "".join(cur)
        items.append(None if (val == "NULL" and not was_quoted) else val)
    return items


def pg_timestamp(text):
    """'2025-01-02 03:04:05.12' (timestamp(3), UTC) -> Prisma's D1 format."""
    m = re.match(r"^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}:\d{2})(?:\.(\d+))?)?([+-]\d{2}(?::?\d{2})?)?$", text)
    if not m:
        raise ValueError(f"unrecognised timestamp {text!r}")
    date, time, frac, tz = m.groups()
    if tz and tz not in ("+00", "+00:00", "+0000"):
        raise ValueError(f"non-UTC timestamp {text!r}")
    ms = (frac or "0").ljust(3, "0")[:3]
    return f"{date}T{time or '00:00:00'}.{ms}+00:00"


def sql_literal(value, coltype, table, column):
    if value is None:
        return "NULL"
    if coltype == "BOOLEAN":
        return "1" if value == "t" else "0"
    if coltype == "DATETIME":
        value = pg_timestamp(value)
    elif (table, column) in LIST_COLUMNS:
        value = json.dumps(pg_array(value), ensure_ascii=False, separators=(",", ":"))
    elif coltype == "JSONB":
        json.loads(value)  # already JSON; fail loudly on anything that isn't
    elif coltype in ("INTEGER", "BIGINT", "REAL", "DECIMAL"):
        float(value)
        return value
    return "'" + value.replace("'", "''") + "'"


def main(path):
    schema = d1_columns()
    for t, c in LIST_COLUMNS:
        assert schema.get(t, {}).get(c) == "JSONB", f"LIST_COLUMNS out of date: {t}.{c}"
    opener = gzip.open if path.endswith(".gz") else open
    out = ["PRAGMA defer_foreign_keys = true;"]
    problems, counts = [], {}
    emails = {}

    with opener(path, "rt", encoding="utf-8") as fh:
        lines = iter(fh)
        for line in lines:
            m = COPY_RE.match(line.rstrip("\n"))
            if not m:
                continue
            table = m.group(1)
            cols = [c.strip().strip('"') for c in m.group(2).split(",")]
            rows = []
            for row in lines:
                row = row.rstrip("\n")
                if row == r"\.":
                    break
                rows.append([unescape(f) for f in row.split("\t")])
            if table in SKIP_TABLES or not rows:
                continue
            if table not in schema:
                problems.append(f"table {table} ({len(rows)} rows) is not in the D1 schema")
                continue
            unknown = [c for c in cols if c not in schema[table]]
            if unknown:
                problems.append(f"{table}: columns not in D1 schema: {unknown}")
                continue
            if table == "User":
                ei = cols.index("email")
                for r in rows:
                    key = (r[ei] or "").lower()
                    emails.setdefault(key, []).append(r[ei])
            collist = ", ".join(f'"{c}"' for c in cols)
            for start in range(0, len(rows), ROWS_PER_INSERT):
                chunk = rows[start:start + ROWS_PER_INSERT]
                values = ",\n".join(
                    "(" + ", ".join(sql_literal(v, schema[table][c], table, c) for v, c in zip(r, cols)) + ")"
                    for r in chunk
                )
                out.append(f'INSERT INTO "{table}" ({collist}) VALUES\n{values};')
            counts[table] = len(rows)

    dupes = {k: v for k, v in emails.items() if len(v) > 1}
    if dupes:
        problems.append(f"User emails that differ only by case (D1 treats them as one): {list(dupes.values())}")
    if problems:
        sys.exit("Not converting:\n  - " + "\n  - ".join(problems))

    sys.stdout.write("\n".join(out) + "\n")
    for t, n in sorted(counts.items()):
        print(f"{t}: {n}", file=sys.stderr)


def self_test():
    assert unescape(r"\N") is None
    assert unescape(r"a\tb\nc\\d") == "a\tb\nc\\d"
    assert pg_array("{}") == []
    assert pg_array('{Mon,"Back pain","say \\"hi\\"",NULL}') == ["Mon", "Back pain", 'say "hi"', None]
    assert pg_timestamp("2025-01-02 03:04:05.5") == "2025-01-02T03:04:05.500+00:00"
    assert pg_timestamp("2025-01-02") == "2025-01-02T00:00:00.000+00:00"
    assert sql_literal("t", "BOOLEAN", "User", "active") == "1"
    assert sql_literal("{Mon,Wed}", "JSONB", "ClassBatch", "daysOfWeek") == """'["Mon","Wed"]'"""
    assert sql_literal('{"a": 1}', "JSONB", "AuditLog", "before") == """'{"a": 1}'"""
    assert sql_literal("O'Neil", "TEXT", "User", "name") == "'O''Neil'"
    print("self-test ok", file=sys.stderr)


if __name__ == "__main__":
    if sys.argv[1:] == ["--self-test"]:
        self_test()
        sys.exit(0)
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
