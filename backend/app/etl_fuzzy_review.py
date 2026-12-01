from fastapi import Depends
from app.auth import require_admin
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

import sqlite3
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel


router = APIRouter(
    prefix="/api/etl/fuzzy-review",
    tags=["Fuzzy Duplicate Review"],
    dependencies=[Depends(require_admin)],
)

# Correct absolute path:
# backend/data/civicpulse.db
BACKEND_DIR = Path(__file__).resolve().parent.parent
DB_PATH = BACKEND_DIR / "data" / "civicpulse.db"


def get_connection():
    if not DB_PATH.exists():
        raise RuntimeError(
            f"Database file not found: {DB_PATH}"
        )

    conn = sqlite3.connect(str(DB_PATH))
    conn.row_factory = sqlite3.Row
    return conn



def initialize_review_table():
    conn = get_connection()

    try:
        conn.execute("""
            CREATE TABLE IF NOT EXISTS etl_fuzzy_reviews (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                complaint_id_a TEXT NOT NULL,
                complaint_id_b TEXT NOT NULL,
                decision TEXT NOT NULL DEFAULT 'Pending',
                reviewer_name TEXT,
                notes TEXT,
                reviewed_at TEXT,
                created_at TEXT NOT NULL,
                UNIQUE (complaint_id_a, complaint_id_b)
            )
        """)

        conn.commit()
    finally:
        conn.close()


initialize_review_table()


class ReviewDecision(BaseModel):
    complaint_id_a: str
    complaint_id_b: str
    decision: str
    reviewer_name: Optional[str] = "Admin"
    notes: Optional[str] = None


VALID_DECISIONS = {
    "Pending",
    "Duplicate",
    "Not Duplicate",
    "Needs Review",
}


@router.get("/candidates")
def get_review_candidates(
    decision: str = Query("Pending"),
    limit: int = Query(100, ge=1, le=500),
):
    if decision not in VALID_DECISIONS:
        raise HTTPException(
            status_code=400,
            detail="Invalid decision filter",
        )

    conn = get_connection()

    try:
        rows = conn.execute("""
            SELECT
                f.complaint_id_a,
                f.complaint_id_b,
                f.category,
                f.location,
                f.sequence_similarity,
                f.token_similarity,
                f.confidence,
                f.detected_at,

                a.description AS description_a,
                a.status AS status_a,
                a.created_at AS created_at_a,

                b.description AS description_b,
                b.status AS status_b,
                b.created_at AS created_at_b,

                COALESCE(r.decision, 'Pending') AS review_decision,
                r.reviewer_name,
                r.notes AS review_notes,
                r.reviewed_at

            FROM etl_fuzzy_candidates f

            LEFT JOIN etl_canonical a
                ON CAST(a.source_complaint_id AS TEXT)
                = CAST(f.complaint_id_a AS TEXT)

            LEFT JOIN etl_canonical b
                ON CAST(b.source_complaint_id AS TEXT)
                = CAST(f.complaint_id_b AS TEXT)

            LEFT JOIN etl_fuzzy_reviews r
                ON CAST(r.complaint_id_a AS TEXT)
                = CAST(f.complaint_id_a AS TEXT)
                AND CAST(r.complaint_id_b AS TEXT)
                = CAST(f.complaint_id_b AS TEXT)

            WHERE COALESCE(r.decision, 'Pending') = ?

            ORDER BY
                CASE f.confidence
                    WHEN 'High' THEN 1
                    WHEN 'Medium' THEN 2
                    ELSE 3
                END,
                f.sequence_similarity DESC

            LIMIT ?
        """, (decision, limit)).fetchall()

        return {
            "decision_filter": decision,
            "count": len(rows),
            "candidates": [dict(row) for row in rows],
        }

    finally:
        conn.close()


@router.post("/decision")
def save_review_decision(payload: ReviewDecision):
    if payload.decision not in VALID_DECISIONS:
        raise HTTPException(
            status_code=400,
            detail=(
                "Decision must be Pending, Duplicate, "
                "Not Duplicate, or Needs Review"
            ),
        )

    id_a = str(payload.complaint_id_a).strip()
    id_b = str(payload.complaint_id_b).strip()

    if not id_a or not id_b:
        raise HTTPException(
            status_code=400,
            detail="Both complaint IDs are required",
        )

    if id_a == id_b:
        raise HTTPException(
            status_code=400,
            detail="A complaint cannot be compared with itself",
        )

    now = datetime.now(timezone.utc).isoformat()

    reviewed_at = (
        now if payload.decision != "Pending" else None
    )

    conn = get_connection()

    try:
        candidate = conn.execute("""
            SELECT 1
            FROM etl_fuzzy_candidates
            WHERE CAST(complaint_id_a AS TEXT) = ?
              AND CAST(complaint_id_b AS TEXT) = ?
        """, (id_a, id_b)).fetchone()

        if not candidate:
            raise HTTPException(
                status_code=404,
                detail="Fuzzy candidate pair not found",
            )

        conn.execute("""
            INSERT INTO etl_fuzzy_reviews (
                complaint_id_a,
                complaint_id_b,
                decision,
                reviewer_name,
                notes,
                reviewed_at,
                created_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?)

            ON CONFLICT (complaint_id_a, complaint_id_b)
            DO UPDATE SET
                decision = excluded.decision,
                reviewer_name = excluded.reviewer_name,
                notes = excluded.notes,
                reviewed_at = excluded.reviewed_at
        """, (
            id_a,
            id_b,
            payload.decision,
            payload.reviewer_name,
            payload.notes,
            reviewed_at,
            now,
        ))

        conn.commit()

        return {
            "message": "Review decision saved",
            "complaint_id_a": id_a,
            "complaint_id_b": id_b,
            "decision": payload.decision,
        }

    finally:
        conn.close()


@router.get("/summary")
def get_review_summary():
    conn = get_connection()

    try:
        total_candidates = conn.execute("""
            SELECT COUNT(*) AS total
            FROM etl_fuzzy_candidates
        """).fetchone()["total"]

        rows = conn.execute("""
            SELECT
                COALESCE(r.decision, 'Pending') AS decision,
                COUNT(*) AS count
            FROM etl_fuzzy_candidates f
            LEFT JOIN etl_fuzzy_reviews r
                ON CAST(r.complaint_id_a AS TEXT)
                = CAST(f.complaint_id_a AS TEXT)
                AND CAST(r.complaint_id_b AS TEXT)
                = CAST(f.complaint_id_b AS TEXT)
            GROUP BY COALESCE(r.decision, 'Pending')
        """).fetchall()

        counts = {
            "Pending": 0,
            "Duplicate": 0,
            "Not Duplicate": 0,
            "Needs Review": 0,
        }

        for row in rows:
            counts[row["decision"]] = row["count"]

        return {
            "total_candidates": total_candidates,
            "reviewed": (
                counts["Duplicate"]
                + counts["Not Duplicate"]
            ),
            "pending": counts["Pending"],
            "confirmed_duplicates": counts["Duplicate"],
            "not_duplicates": counts["Not Duplicate"],
            "needs_review": counts["Needs Review"],
            "decision_counts": counts,
        }

    finally:
        conn.close()
