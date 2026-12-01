#!/usr/bin/env python3
"""Nightly ezgym -> ESD vault export and cycle-end summary notes. Python standard library only.

Reads the ezgym SQLite database READ-ONLY and writes into one directory (--out):

  ezgym-export.json   every event plus the projected tables (same content as GET /api/v2/export). Overwritten
                      each run, atomically (temp file in the same directory + rename).
  ezgym-sets.csv      one row per logged or skipped set (same columns as GET /api/v2/export.csv). Same atomic write.
  Cycle <n> <block> summary.md
                      one note per COMPLETED block ("cycle": Leader 1, Leader 2, deload, Anchor, TM test), written
                      once and never overwritten: TM changes and why, top sets / AMRAP vs targets, skipped work,
                      accessory bumps, the next block. <n> counts blocks from 1 across the whole history.

Safe to run every night: re-running changes nothing except the two export files. Server-derived values (TM
proposals and the reasons stored with them) are read from the database, never recomputed here.

A block's note waits while any proposal triggered inside the block is still undecided (the cycle-end TM
proposal is decided on the Workout complete screen), until the next block has started or --grace-days
have passed since the block's last session, so the note records what was decided.

Exit codes: 0 ok, 1 failure (message on stderr), 2 usage error.

Usage: vault_export.py --db <ezgym.db> --out <dir> [--program <program.toml>] [--tz Area/City]
                       [--grace-days 3] [--now 2026-12-14T23:50:00Z] [--quiet]
"""
import argparse
import csv
import io
import json
import os
import sqlite3
import sys
import tempfile
import tomllib
from datetime import datetime, timedelta, timezone
from pathlib import Path

SCHEMA_VERSION = 2
EXPORT_SCHEMA = 1          # keep in step with api/app/services/state.py
PROJECTION_TABLES = ("sessions", "set_logs", "aux_sets", "session_accessories", "tm_proposals", "tm_history",
                     "suggestion_decisions", "settings")
CSV_COLUMNS = ["session_id", "seq", "session_key", "block_key", "wave", "started_at", "ended_at", "deleted",
               "exercise", "slot", "kind", "n", "pct", "prescribed_weight", "weight", "reps", "skipped", "note",
               "gap_s", "paused_s", "rest_s", "weekday", "local_time"]
WORKSTREAM_LINK = "[[WS - Lifting Comeback]]"
FORBIDDEN_IN_NAMES = '/\\:*?"<>|'


class ExportError(Exception):
    """A failure the operator should see (message goes to stderr, exit 1)."""


# ------------------------------------------------------------------------------------------------ small helpers

def iso_z(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).replace(microsecond=0).strftime("%Y-%m-%dT%H:%M:%SZ")


def parse_ts(s: str) -> datetime:
    dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def fmt_w(w) -> str:
    if w is None:
        return "-"
    return str(int(w)) if float(w) == int(w) else f"{float(w):g}"


def safe_name(s: str) -> str:
    return "".join("-" if c in FORBIDDEN_IN_NAMES else c for c in s).strip()


def atomic_write(path: Path, data: str) -> None:
    """Write via a temp file in the same directory, fsync, then rename over the target."""
    fd, tmp = tempfile.mkstemp(prefix=f".{path.name}.", suffix=".tmp", dir=path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="") as f:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        os.chmod(tmp, 0o644)
        os.replace(tmp, path)
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise


def write_once(path: Path, data: str) -> bool:
    """Create `path` with `data` only if it does not exist (True), never overwrite (False). Race-safe: the
    complete file is staged under a temp name, then hard-linked into place (link fails if the target exists)."""
    fd, tmp = tempfile.mkstemp(prefix=f".{path.name}.", suffix=".tmp", dir=path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="") as f:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        os.chmod(tmp, 0o644)
        try:
            os.link(tmp, path)
        except FileExistsError:
            return False
        except OSError:
            # Filesystem without hard links: exclusive create of the final name instead.
            try:
                with open(path, "x", encoding="utf-8", newline="") as f:
                    f.write(data)
            except FileExistsError:
                return False
        return True
    finally:
        try:
            os.unlink(tmp)
        except OSError:
            pass


# ------------------------------------------------------------------------------------------------ program config

class Program:
    """Just what the notes need from the program TOML (the same file the API loads)."""

    def __init__(self, raw: dict):
        try:
            self.id = raw["program"]["id"]
            self.name = raw["program"]["name"]
            self.session_order = list(raw["program"]["session_order"])
            self.schemes = raw["schemes"]
            self.blocks = raw["blocks"]
            self.sessions = raw["sessions"]
            self.lifts = raw["lifts"]
        except KeyError as e:
            raise ExportError(f"program file is missing {e}") from e
        self.per_wave = len(self.session_order)

    @classmethod
    def load(cls, path: Path) -> "Program":
        try:
            with open(path, "rb") as f:
                return cls(tomllib.load(f))
        except OSError as e:
            raise ExportError(f"cannot read program file {path}: {e}") from e
        except tomllib.TOMLDecodeError as e:
            raise ExportError(f"program file {path} is not valid TOML: {e}") from e

    def waves_in(self, bi: int) -> int:
        return len(self.schemes[self.blocks[bi]["scheme"]]["waves"])

    @property
    def sessions_per_macro(self) -> int:
        return sum(self.waves_in(i) for i in range(len(self.blocks))) * self.per_wave

    def block_at(self, ordinal: int) -> dict:
        """Block number `ordinal` (0-based over the whole history) with its seq range [start, end)."""
        macro, bi = divmod(ordinal, len(self.blocks))
        before = sum(self.waves_in(i) for i in range(bi)) * self.per_wave
        start = macro * self.sessions_per_macro + before
        b = self.blocks[bi]
        scheme = self.schemes[b["scheme"]]
        return {"n": ordinal + 1, "index": bi, "macro": macro, "key": b["key"], "name": b["name"],
                "scheme_key": b["scheme"], "scheme": scheme, "waves": len(scheme["waves"]),
                "start": start, "end": start + self.waves_in(bi) * self.per_wave}

    @staticmethod
    def target_for(block: dict, wave: int) -> dict | None:
        """The top (last main) set of a wave: pct, reps, reps_max, amrap."""
        sets = block["scheme"]["waves"][wave]["sets"]
        return sets[-1] if sets else None


# ------------------------------------------------------------------------------------------------ database

def open_readonly(path: Path) -> sqlite3.Connection:
    if not path.is_file():
        raise ExportError(f"database not found: {path}")
    try:
        conn = sqlite3.connect(f"file:{path}?mode=ro", uri=True, timeout=30, isolation_level=None)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA query_only = ON")
        version = conn.execute("PRAGMA user_version").fetchone()[0]
    except sqlite3.Error as e:
        raise ExportError(f"cannot open {path} read-only: {e}") from e
    if version != SCHEMA_VERSION:
        raise ExportError(f"{path} has schema version {version}, this script reads version {SCHEMA_VERSION}")
    return conn


# ------------------------------------------------------------------------------------------------ rest telemetry
# A copy of api/app/services/rest_summary.py (this script runs without the app package). A test keeps the exports equal.

WEEKDAYS = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")


def _rs_t(s: str) -> float:
    dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
    return (dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)).timestamp()


def _rs_overlap(spans, lo: float, hi: float) -> float:
    return sum(max(0.0, min(b, hi) - max(a, lo)) for a, b in spans)


def _rs_spans(evs, open_kind, close_kind, closers, end):
    """[(start, end)] for open_kind ... close_kind pairs; an open span also ends at any `closers` event or at `end`."""
    spans, start = [], None
    for e in evs:
        kind = e["payload"].get("kind") if e["type"] == "rest_event" else None
        if start is None:
            start = e["t"] if kind == open_kind else None
        elif kind == close_kind or e["type"] in closers:
            spans.append((start, max(start, e["t"]))); start = None
    if start is not None:
        spans.append((start, max(start, end)))
    return spans


def rest_summary(events: list[dict], sessions: list[dict], tz) -> list[dict]:
    by: dict[str, list[dict]] = {}
    for e in events:
        if e.get("session_id") and e["type"] in ("rest_event", "set_logged", "set_skipped", "set_unskipped", "set_cleared", "set_corrected",
                                                  "session_ended"):
            by.setdefault(e["session_id"], []).append({**e, "t": _rs_t(e["at"])})
    out = []
    for s in sorted(sessions, key=lambda r: (r["seq"], r["started_at"])):
        evs = sorted(by.get(s["id"], []), key=lambda e: (e["t"], e["ord"]))
        start = _rs_t(s["started_at"])
        end = max([e["t"] for e in evs] + [start])
        logged: dict[str, tuple[float, str]] = {}     # slot -> (when, device time text) its current value was logged
        skipped: set[str] = set()
        for e in evs:
            slot = e["payload"].get("slot")
            if e["type"] == "set_logged":
                logged[slot] = (e["t"], e["at"]); skipped.discard(slot)
            elif e["type"] == "set_skipped":
                skipped.add(slot)
            elif e["type"] == "set_corrected":     # reps in a correction un-skip the slot, and log it again after a set_cleared (as the projection does)
                if "reps" in e["payload"]:
                    skipped.discard(slot)
                    if slot not in logged:
                        logged[slot] = (e["t"], e["at"])
            elif e["type"] == "set_unskipped":
                skipped.discard(slot)
            elif e["type"] == "set_cleared":
                logged.pop(slot, None); skipped.discard(slot)
        pauses = _rs_spans(evs, "pause", "resume", ("set_logged", "session_ended"), end)
        hidden = _rs_spans(evs, "app_hidden", "app_visible", ("session_ended",), end)
        sets, prev = [], None
        for slot, (at, at_s) in sorted(logged.items(), key=lambda kv: (kv[1][0], kv[0])):
            if slot in skipped:
                continue
            row = {"slot": slot, "logged_at": at_s, "gap_s": None, "paused_s": None, "hidden_s": None, "rest_s": None}
            if prev is not None:
                gap, paused = at - prev, _rs_overlap(pauses, prev, at)
                row.update(gap_s=round(gap), paused_s=round(paused), hidden_s=round(_rs_overlap(hidden, prev, at)),
                           rest_s=round(gap - paused))
            sets.append(row); prev = at
        local = datetime.fromtimestamp(start, tz)
        rest_evs = [e for e in evs if e["type"] == "rest_event"]
        out.append({"session_id": s["id"], "seq": s["seq"], "deleted": s["deleted"], "started_at": s["started_at"],
                    "weekday": WEEKDAYS[local.weekday()], "local_time": local.strftime("%H:%M"),
                    "telemetry": bool(rest_evs),
                    "paused_s": round(sum(b - a for a, b in pauses)), "hidden_s": round(sum(b - a for a, b in hidden)),
                    "target_reached": sum(1 for e in rest_evs if e["payload"].get("kind") == "target_reached"),
                    "sets": sets})
    return out


def build_export_json(conn: sqlite3.Connection, program: Program, now: datetime, tz) -> dict:
    events = [{"ord": e["ord"], "id": e["id"], "type": e["type"], "at": e["device_time"],
               "received_at": e["received_at"], "program_id": e["program_id"], "session_id": e["session_id"],
               "payload": json.loads(e["payload_json"])} for e in conn.execute("SELECT * FROM events ORDER BY ord")]
    tables = {t: [dict(r) for r in conn.execute(f"SELECT * FROM {t}")] for t in PROJECTION_TABLES}
    return {"export_schema": EXPORT_SCHEMA, "exported_at": iso_z(now), "program": {"id": program.id, "name": program.name},
            "events": events, "projection": tables, "rest_summary": rest_summary(events, tables["sessions"], tz)}


def build_sets_csv(conn: sqlite3.Connection, tz) -> str:
    def n(v):
        return "" if v is None else v
    out = io.StringIO()
    w = csv.writer(out, lineterminator="\n")
    w.writerow(CSV_COLUMNS)
    events = [{"ord": e["ord"], "type": e["type"], "at": e["device_time"], "session_id": e["session_id"],
               "payload": json.loads(e["payload_json"])}
              for e in conn.execute("SELECT * FROM events WHERE session_id IS NOT NULL ORDER BY ord")]
    summ = {r["session_id"]: r for r in rest_summary(events, [dict(r) for r in conn.execute("SELECT * FROM sessions")], tz)}
    for s in conn.execute("SELECT * FROM sessions ORDER BY seq, started_at").fetchall():
        head = [s["id"], s["seq"], s["session_key"], s["block_key"], s["wave"], s["started_at"], s["ended_at"] or "",
                s["deleted"]]
        ss = summ[s["id"]]
        per_set = {x["slot"]: x for x in ss["sets"]}
        for r in conn.execute("SELECT * FROM set_logs WHERE session_id = ? ORDER BY ord", (s["id"],)):
            x = per_set.get(r["slot"]) or {}
            w.writerow(head + [r["exercise"], r["slot"], r["kind"], r["n"], n(r["pct"]), n(r["prescribed_weight"]),
                               n(r["weight"]), n(r["reps"]), r["skipped"], "",
                               n(x.get("gap_s")), n(x.get("paused_s")), n(x.get("rest_s")), ss["weekday"], ss["local_time"]])
        for a in conn.execute("SELECT * FROM aux_sets WHERE session_id = ? ORDER BY added_at, aux_id", (s["id"],)):
            w.writerow(head + [a["exercise"], f"aux:{a['aux_id']}", "aux", "", "", "", n(a["weight"]), a["reps"], 0,
                               a["note"] or "", "", "", "", ss["weekday"], ss["local_time"]])
    return out.getvalue()


# ------------------------------------------------------------------------------------------------ cycle summaries

def live_ended_by_seq(conn: sqlite3.Connection) -> dict[int, sqlite3.Row]:
    """seq -> the live, ended session holding it (earliest start if a seq is shared by two)."""
    out: dict[int, sqlite3.Row] = {}
    for s in conn.execute("SELECT * FROM sessions WHERE deleted = 0 AND ended = 1 ORDER BY started_at, id"):
        out.setdefault(s["seq"], s)
    return out


def reason_text(p: sqlite3.Row) -> str:
    d = json.loads(p["detail_json"] or "{}")
    r = p["reason"]
    if r == "calibration":
        bits = f"{fmt_w(d.get('weight'))} x {d.get('reps')}"
        if "e1rm" in d:
            bits += f", e1RM {d['e1rm']:g} lb (reps in reserve counted)"
        if d.get("clamped"):
            bits += ", limited to the allowed change"
        if "min_reps" in d and d.get("reps", 99) < d["min_reps"]:
            bits += f", under {d['min_reps']} reps so the TM is cut"
        return f"Calibration top set {bits}"
    if r == "cycle_end":
        inc = d.get("increment")
        return f"End of block, standard increment{f' +{fmt_w(inc)} lb' if inc is not None else ''}"
    if r == "tm_test_fail":
        return (f"TM test: {d.get('reps')} reps at {fmt_w(d.get('weight'))} lb, below the {d.get('min_reps')} needed"
                if "reps" in d else "TM test failed")
    return r


def tz_date(s: str | None, tz) -> str:
    return parse_ts(s).astimezone(tz).strftime("%Y-%m-%d") if s else "?"


def build_cycle_summary(conn, program: Program, block: dict, sess: list[sqlite3.Row], tz, today: str,
                        have_prev: str | None) -> str:
    sids = [s["id"] for s in sess]
    qs = ",".join("?" * len(sids))
    first_start, last_end = sess[0]["started_at"], sess[-1]["ended_at"] or sess[-1]["started_at"]
    logs = conn.execute(f"SELECT * FROM set_logs WHERE session_id IN ({qs}) ORDER BY ord", sids).fetchall()
    by_sess: dict[str, list[sqlite3.Row]] = {}
    for r in logs:
        by_sess.setdefault(r["session_id"], []).append(r)
    lift_names = {k: v.get("name", k) for k, v in program.lifts.items()}
    session_cfg = lambda s: program.sessions.get(s["session_key"], {})          # noqa: E731
    L: list[str] = []

    # ---- TM changes (everything comes from the server's proposal rows)
    props = conn.execute(f"SELECT * FROM tm_proposals WHERE trigger_session IN ({qs}) ORDER BY trigger_seq, created_at, id",
                         sids).fetchall()
    tm_lines: list[str] = []
    changed = 0
    for p in props:
        status = p["status"]
        if status == "accepted":
            applied = p["applied_tm"] if p["applied_tm"] is not None else p["proposed_tm"]
            note = "accepted" if applied == p["proposed_tm"] else f"accepted with a manual TM of {fmt_w(applied)}"
            outcome = f"{fmt_w(p['current_tm'])} -> {fmt_w(applied)} lb"
            if applied != p["current_tm"]:
                changed += 1
        elif status == "held":
            outcome, note = f"stays {fmt_w(p['current_tm'])} lb", f"held (proposed {fmt_w(p['proposed_tm'])})"
        elif status == "superseded":
            outcome, note = f"{fmt_w(p['current_tm'])} -> {fmt_w(p['proposed_tm'])} lb", "superseded by a later proposal"
        else:
            outcome, note = f"{fmt_w(p['current_tm'])} -> {fmt_w(p['proposed_tm'])} lb", "NOT DECIDED YET when this note was written"
        tm_lines.append(f"| {lift_names.get(p['lift'], p['lift'])} | {outcome} | {note} | {reason_text(p)} |")
    entering: dict[str, float] = {}
    # TMs in force when the next block starts: rows effective from the first seq after this block's last session
    # (not the latest rows at export time, which may include later blocks' changes).
    next_seq = max(s["seq"] for s in sess) + 1
    for r in conn.execute("SELECT lift, tm FROM tm_history WHERE effective_from_seq <= ? ORDER BY idx", (next_seq,)):
        entering[r["lift"]] = r["tm"]
    start_tms = json.loads(sess[0]["tms_json"] or "{}")

    # ---- top sets vs targets
    top_rows: list[str] = []
    amrap_over: dict[str, list[int]] = {}
    misses = 0
    for s in sess:
        lifts = list(session_cfg(s).get("lifts", []))
        tgt = program.target_for(block, s["wave"]) if s["wave"] < block["waves"] else None
        for lift in lifts:
            rows = [r for r in by_sess.get(s["id"], []) if r["exercise"] == lift and r["kind"] in ("amrap", "work")]
            amr = [r for r in rows if r["kind"] == "amrap"]
            pool = amr or rows
            top = max(pool, key=lambda r: r["n"]) if pool else None
            is_amrap = bool(tgt and tgt.get("amrap"))
            target = "-"
            if tgt:
                target = (f"{tgt['reps']}+" if is_amrap else
                          f"{tgt['reps']}-{tgt['reps_max']}" if tgt.get("reps_max") else str(tgt["reps"]))
            name = lift_names.get(lift, lift)
            head = f"| {s['seq'] + 1} | {s['wave'] + 1} | {name} |"
            if top is None:
                top_rows.append(f"{head} - | {target} | not logged | |")
                misses += 1
                continue
            if top["skipped"]:
                why = f": {top['skip_reason']}" if top["skip_reason"] else ""
                top_rows.append(f"{head} {fmt_w(top['weight'] or top['prescribed_weight'])} | {target} | skipped{why} | |")
                misses += 1
                continue
            reps = top["reps"]
            diff = ""
            if tgt and reps is not None:
                d = reps - tgt["reps"]
                diff = f"{d:+d}" if d else "on target"
                if is_amrap:
                    amrap_over.setdefault(lift, []).append(d)
                if d < 0:
                    misses += 1
            flag = " (calibration)" if top["calibration"] else ""
            top_rows.append(f"{head} {fmt_w(top['weight'])} | {target} | {reps if reps is not None else '-'}{flag} | {diff} |")

    # ---- skipped / unlogged work
    skip_lines: list[str] = []
    for s in sess:
        cfg = session_cfg(s)
        lifts = list(cfg.get("lifts", []))
        rows = by_sess.get(s["id"], [])
        parts = []
        if s["ended_early"]:
            parts.append("ended early")
        if s["minimum"]:
            parts.append("minimum session (main work only)")
        skipped = [r for r in rows if r["skipped"]]
        if skipped:
            parts.append("skipped: " + ", ".join(
                f"{r['slot']}{' (' + r['skip_reason'] + ')' if r['skip_reason'] else ''}" for r in skipped))
        if s["wave"] < block["waves"] and not s["minimum"]:
            scheme = block["scheme"]
            n_exp = len(scheme["waves"][s["wave"]]["sets"]) + (scheme.get("supplemental") or {}).get("sets", 0)
            unlogged = 0
            for lift in lifts:
                got = [r for r in rows if r["exercise"] == lift and r["kind"] in ("work", "amrap", "supplemental")
                       and (r["skipped"] or r["reps"] is not None)]
                unlogged += max(0, n_exp - len(got))
            if unlogged:
                parts.append(f"{unlogged} main/FSL set{'s' if unlogged != 1 else ''} not logged")
            acc_exp = sum(a["sets"] for a in cfg.get("accessories", []))
            acc_got = len([r for r in rows if r["kind"] == "accessory" and not r["slot"].startswith("added:")
                           and (r["skipped"] or r["reps"] is not None)])
            if acc_exp > acc_got:
                m = acc_exp - acc_got
                parts.append(f"{m} accessory set{'s' if m != 1 else ''} not logged")
        if parts:
            skip_lines.append(f"- Session {s['seq'] + 1} ({s['session_key']}, {tz_date(s['started_at'], tz)}): " + "; ".join(parts))

    # ---- accessory bumps (weights logged per accessory, compared session to session across history)
    seq_of = {r["id"]: r["seq"] for r in conn.execute(
        "SELECT id, seq FROM sessions WHERE deleted = 0 AND ended = 1 AND seq < ?", (block["end"],))}
    in_block = {s["seq"] for s in sess}
    acc_w: dict[str, dict[int, float]] = {}
    for r in conn.execute("SELECT * FROM set_logs WHERE kind = 'accessory' AND weight IS NOT NULL AND skipped = 0"):
        if r["session_id"] in seq_of:
            d = acc_w.setdefault(r["exercise"], {})
            q = seq_of[r["session_id"]]
            d[q] = max(d.get(q, 0), r["weight"])
    bump_lines: list[str] = []
    for ex in sorted(acc_w):
        seqs = sorted(acc_w[ex])
        for prev, cur in zip(seqs, seqs[1:]):
            if cur in in_block and acc_w[ex][cur] != acc_w[ex][prev]:
                a, b = acc_w[ex][prev], acc_w[ex][cur]
                bump_lines.append(f"- {ex}: {fmt_w(a)} -> {fmt_w(b)} lb ({'bump' if b > a else 'drop'}, session {cur + 1})")
    for d in conn.execute("SELECT * FROM suggestion_decisions WHERE kind = 'accessory' AND decided_at >= ? AND decided_at <= ? "
                          "ORDER BY decided_at", (first_start, last_end)):
        bump_lines.append(f"- Suggestion {d['suggestion_id']}: {d['decision']}{' ' + d['applied_json'] if d['applied_json'] else ''}")

    # ---- next block
    nxt = program.block_at(block["n"])
    pending_now = conn.execute("SELECT COUNT(*) FROM tm_proposals WHERE status = 'pending'").fetchone()[0]

    # ---- assemble
    period = f"{tz_date(first_start, tz)} to {tz_date(last_end, tz)}"
    L += ["---", "type: snapshot", "owner: agent", f"updated: {today}", "agent_written: true",
          "source: ezgym nightly export (deploy/vault_export.py)", "tags: [Lifting, Health]",
          f"cycle: {block['n']}", f"block: {block['key']}", f"program: {program.id}",
          f"sessions: {len(sess)}", f"period: \"{period}\"", "---"]
    L.append(f"# Cycle {block['n']} {block['name']} summary")
    L.append("")
    prev = f" Previous: [[{have_prev}]]." if have_prev else ""
    L.append(f"> Written once by `vault_export.py` when the block was done; never edited. Workstream: {WORKSTREAM_LINK}.{prev} "
             f"Raw data: `ezgym-export.json`, `ezgym-sets.csv` in this folder.")
    L.append("")
    L.append("## At a glance")
    L.append(f"- {block['name']} ({block['scheme'].get('label', block['scheme_key'])}): {len(sess)} sessions, {period}, program {program.name}.")
    L.append(f"- TMs changed: {changed} of {len(props)} proposals." if props else "- No TM proposals came out of this block.")
    for lift, ds in sorted(amrap_over.items()):
        L.append(f"- {lift_names.get(lift, lift)} AMRAP: " + ", ".join(f"{d:+d}" for d in ds) + " reps vs target.")
    L.append(f"- Top sets short of target, skipped or not logged: {misses}.")
    L.append("")
    L.append("## TM changes and why")
    if tm_lines:
        L += ["| Lift | Result | Decision | Why (server-derived) |", "|---|---|---|---|"] + tm_lines
    else:
        L.append("No TM proposals were raised in this block. TMs stayed as they were.")
    L.append("")
    L.append("TMs when the block started: " + ", ".join(f"{lift_names.get(k, k)} {fmt_w(v)}" for k, v in start_tms.items()) + ".")
    L.append("")
    L.append("## Top sets vs targets")
    L.append("The last main set of each lift per session (the AMRAP set where the block has one). Target is what the program "
             "asks for; `+` means as many as possible.")
    L.append("")
    L += ["| Session | Wave | Lift | Weight | Target | Done | vs target |", "|---|---|---|---|---|---|---|"] + top_rows
    L.append("")
    L.append("## Skipped work")
    L += skip_lines or ["Nothing skipped: every prescribed set was logged and no session ended early."]
    L.append("")
    L.append("## Accessory bumps")
    L += bump_lines or ["No accessory weight changes were logged in this block."]
    L.append("")
    L.append("## Next block")
    L.append(f"- **{nxt['name']}** ({nxt['scheme'].get('label', nxt['scheme_key'])}), {nxt['waves']} week{'s' if nxt['waves'] != 1 else ''}, "
             f"sessions {nxt['start'] + 1} to {nxt['end']}.")
    L.append("- TMs going in: " + ", ".join(f"{lift_names.get(k, k)} {fmt_w(v)}" for k, v in entering.items()) + ".")
    if pending_now:
        L.append(f"- {pending_now} TM proposal(s) were still undecided when this note was written; the TMs above do not include them.")
    L.append("")
    L.append("## Sessions")
    L += ["| Session | Key | Date | Flags |", "|---|---|---|---|"]
    for s in sess:
        fl = ", ".join(x for x, on in (("ended early", s["ended_early"]), ("minimum", s["minimum"])) if on)
        L.append(f"| {s['seq'] + 1} | {s['session_key']} | {tz_date(s['started_at'], tz)} | {fl} |")
    if any(s["note"] for s in sess):
        L.append("")
        L.append("Session notes:")
        for s in sess:
            if s["note"]:
                L.append(f"- Session {s['seq'] + 1}: {' '.join(str(s['note']).split())}")
    L.append("")
    return "\n".join(L)


def write_cycle_summaries(conn, program: Program, out: Path, tz, now: datetime, grace_days: float) -> dict:
    result: dict = {"written": [], "existing": [], "deferred": []}
    by_seq = live_ended_by_seq(conn)
    started_seqs = {r[0] for r in conn.execute("SELECT seq FROM sessions WHERE deleted = 0")}
    max_seq = max(by_seq, default=-1)
    today = now.astimezone(tz).strftime("%Y-%m-%d")
    ordinal = 0
    while True:
        block = program.block_at(ordinal)
        ordinal += 1
        if block["start"] > max_seq:
            break
        if not all(q in by_seq for q in range(block["start"], block["end"])):
            continue
        sess = [by_seq[q] for q in range(block["start"], block["end"])]
        fname = f"Cycle {block['n']} {safe_name(block['name'])} summary.md"
        if (out / fname).exists():
            result["existing"].append(fname)
            continue
        sids = [s["id"] for s in sess]
        pend = conn.execute(f"SELECT COUNT(*) FROM tm_proposals WHERE status = 'pending' AND trigger_session IN "
                            f"({','.join('?' * len(sids))})", sids).fetchone()[0]
        last_end = parse_ts(sess[-1]["ended_at"] or sess[-1]["started_at"])
        if pend and block["end"] not in started_seqs and now < last_end + timedelta(days=grace_days):
            result["deferred"].append(f"{fname} ({pend} TM proposal(s) undecided)")
            continue
        prev_name = None
        if block["n"] > 1:
            pb = program.block_at(block["n"] - 2)
            cand = f"Cycle {pb['n']} {safe_name(pb['name'])} summary"
            if (out / f"{cand}.md").exists():
                prev_name = cand
        text = build_cycle_summary(conn, program, block, sess, tz, today, prev_name)
        (result["written"] if write_once(out / fname, text) else result["existing"]).append(fname)
    return result


# ------------------------------------------------------------------------------------------------ main

def run(db: Path, out: Path, program_path: Path, tz, now: datetime, grace_days: float) -> dict:
    program = Program.load(program_path)
    if not out.parent.is_dir():
        raise ExportError(f"parent of the output directory does not exist (is the vault mounted?): {out.parent}")
    try:
        out.mkdir(exist_ok=True)
    except OSError as e:
        raise ExportError(f"cannot create output directory {out}: {e}") from e
    conn = open_readonly(db)
    errors: list[str] = []
    summaries: dict = {"written": [], "existing": [], "deferred": []}
    try:
        conn.execute("BEGIN")                       # one snapshot for everything below
        export = build_export_json(conn, program, now, tz)
        sets_csv = build_sets_csv(conn, tz)
        try:
            atomic_write(out / "ezgym-export.json", json.dumps(export, ensure_ascii=False, separators=(",", ":")) + "\n")
            atomic_write(out / "ezgym-sets.csv", sets_csv)
        except OSError as e:
            errors.append(f"cannot write export files: {e}")
        try:
            summaries = write_cycle_summaries(conn, program, out, tz, now, grace_days)
        except OSError as e:
            errors.append(f"cannot write cycle summary: {e}")
        conn.execute("COMMIT")
    except sqlite3.Error as e:
        raise ExportError(f"database error: {e}") from e
    finally:
        conn.close()
    if errors:
        raise ExportError("; ".join(errors))
    return {"events": len(export["events"]), "sets": sets_csv.count("\n") - 1, "summaries": summaries}


def main(argv=None) -> int:
    here = Path(__file__).resolve().parent
    ap = argparse.ArgumentParser(description="Export the ezgym DB to the ESD vault folder (read-only on the DB).")
    ap.add_argument("--db", default=os.environ.get("EZGYM_DB"), help="ezgym.db path (default: $EZGYM_DB)")
    ap.add_argument("--out", required=True, help="target directory (created if its parent exists)")
    ap.add_argument("--program", default=str(here.parent / "api" / "programs" / "newborn_531.toml"),
                    help="program TOML (default: the checkout's api/programs/newborn_531.toml)")
    ap.add_argument("--tz", default=None, help="IANA zone for dates in the notes (default: the system zone)")
    ap.add_argument("--grace-days", type=float, default=3.0,
                    help="days to wait for undecided TM proposals before writing a block note (default 3)")
    ap.add_argument("--now", default=None, help="override the clock, ISO-8601 (tests)")
    ap.add_argument("--quiet", action="store_true")
    args = ap.parse_args(argv)
    if not args.db:
        ap.error("--db or $EZGYM_DB is required")
    try:
        if args.tz:
            from zoneinfo import ZoneInfo
            try:
                tz = ZoneInfo(args.tz)
            except Exception as e:
                raise ExportError(f"unknown time zone {args.tz!r}") from e
        else:
            tz = datetime.now().astimezone().tzinfo
        now = parse_ts(args.now) if args.now else datetime.now(timezone.utc)
        res = run(Path(args.db), Path(args.out), Path(args.program), tz, now, args.grace_days)
    except ExportError as e:
        print(f"vault_export: FAILED: {e}", file=sys.stderr)
        return 1
    except Exception as e:                                     # never exit 0 on a surprise
        print(f"vault_export: FAILED: unexpected {type(e).__name__}: {e}", file=sys.stderr)
        return 1
    if not args.quiet:
        s = res["summaries"]
        print(f"vault_export: ok: {res['events']} events, {res['sets']} set rows; summaries written {len(s['written'])}"
              f", already there {len(s['existing'])}, deferred {len(s['deferred'])}")
        for name in s["written"]:
            print(f"  wrote {name}")
        for name in s["deferred"]:
            print(f"  deferred {name}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
