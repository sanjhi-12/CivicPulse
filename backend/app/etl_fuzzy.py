
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from app.auth import require_admin

import sqlite3
import re

from datetime import datetime, timezone
from difflib import SequenceMatcher
from pathlib import Path


router = APIRouter(
    prefix="/api/etl/fuzzy",
    tags=["Fuzzy Duplicate Detection"],
    dependencies=[Depends(require_admin)],
)

BASE_DIR = Path(__file__).resolve().parent.parent
DB_PATH = BASE_DIR / "data" / "civicpulse.db"

# Similarity thresholds
SIMILARITY_THRESHOLD = 0.78
TOKEN_SIMILARITY_THRESHOLD = 0.55

# Safety limit
MAX_PAIR_COMPARISONS = 50000


def utc_now():
    return datetime.now(timezone.utc).isoformat()


def normalize(value):
    if value is None:
        return ""

    value = str(value).lower().strip()
    value = re.sub(r"[^\w\s]", " ", value)
    value = re.sub(r"\s+", " ", value)

    return value


def get_tokens(value):
    return set(normalize(value).split())


def token_similarity(text_a, text_b):
    tokens_a = get_tokens(text_a)
    tokens_b = get_tokens(text_b)

    if not tokens_a or not tokens_b:
        return 0.0

    intersection = tokens_a.intersection(tokens_b)
    union = tokens_a.union(tokens_b)

    return len(intersection) / len(union)


def description_similarity(text_a, text_b):
    normalized_a = normalize(text_a)
    normalized_b = normalize(text_b)

    if not normalized_a or not normalized_b:
        return 0.0, 0.0

    sequence_score = SequenceMatcher(
        None,
        normalized_a,
        normalized_b,
    ).ratio()

    token_score = token_similarity(
        normalized_a,
        normalized_b,
    )

    return sequence_score, token_score


def fields_are_similar(value_a, value_b, threshold=0.75):
    """
    Compare category/location fields.
    Allows minor wording and formatting differences.
    """

    normalized_a = normalize(value_a)
    normalized_b = normalize(value_b)

    if not normalized_a or not normalized_b:
        return False

    if normalized_a == normalized_b:
        return True

    tokens_a = get_tokens(normalized_a)
    tokens_b = get_tokens(normalized_b)

    # One location/category may contain extra words,
    # such as 'Katraj' and 'Katraj Pune'.
    if tokens_a.issubset(tokens_b) or tokens_b.issubset(tokens_a):
        return True

    sequence_score = SequenceMatcher(
        None,
        normalized_a,
        normalized_b,
    ).ratio()

    token_score = token_similarity(
        normalized_a,
        normalized_b,
    )

    return (
        sequence_score >= threshold
        or token_score >= 0.60
    )


def ensure_table(connection):
    connection.execute("""
        CREATE TABLE IF NOT EXISTS etl_fuzzy_candidates (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            complaint_id_a TEXT NOT NULL,
            complaint_id_b TEXT NOT NULL,
            category TEXT,
            location TEXT,
            sequence_similarity REAL NOT NULL,
            token_similarity REAL NOT NULL,
            confidence TEXT NOT NULL,
            detected_at TEXT NOT NULL,
            review_status TEXT NOT NULL DEFAULT 'Pending',
            reviewed_at TEXT,
            reviewed_by TEXT,
            UNIQUE(complaint_id_a, complaint_id_b)
        )
    """)

    connection.execute("""
        CREATE INDEX IF NOT EXISTS idx_fuzzy_detected_at
        ON etl_fuzzy_candidates(detected_at)
    """)

    # Migration-safe upgrades
    existing_columns = {
        row["name"]
        for row in connection.execute(
            "PRAGMA table_info(etl_fuzzy_candidates)"
        ).fetchall()
    }

    if "review_status" not in existing_columns:
        connection.execute("""
            ALTER TABLE etl_fuzzy_candidates
            ADD COLUMN review_status TEXT NOT NULL DEFAULT 'Pending'
        """)

    if "reviewed_at" not in existing_columns:
        connection.execute("""
            ALTER TABLE etl_fuzzy_candidates
            ADD COLUMN reviewed_at TEXT
        """)

    if "reviewed_by" not in existing_columns:
        connection.execute("""
            ALTER TABLE etl_fuzzy_candidates
            ADD COLUMN reviewed_by TEXT
        """)


@router.post("/run")
def run_fuzzy_detection():

    if not DB_PATH.exists():
        raise HTTPException(
            status_code=500,
            detail="CivicPulse database not found.",
        )

    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row

    try:
        ensure_table(connection)

        cursor = connection.cursor()

        cursor.execute("""
            SELECT
                source_complaint_id,
                category,
                description,
                location
            FROM etl_canonical
            WHERE description IS NOT NULL
              AND TRIM(description) != ''
        """)

        records = [
            dict(row)
            for row in cursor.fetchall()
        ]

        candidates = []
        comparisons = 0
        comparison_limit_reached = False

        total_pairs_possible = (
            len(records) * (len(records) - 1) // 2
        )

        # Compare records across the dataset.
        # Category and location compatibility are checked
        # before description similarity.
        for i in range(len(records)):

            record_a = records[i]

            for j in range(i + 1, len(records)):

                record_b = records[j]

                if comparisons >= MAX_PAIR_COMPARISONS:
                    comparison_limit_reached = True
                    break

                comparisons += 1

                id_a = str(record_a["source_complaint_id"])
                id_b = str(record_b["source_complaint_id"])

                if id_a == id_b:
                    continue

                # Avoid comparing unrelated categories.
                if not fields_are_similar(
                    record_a["category"],
                    record_b["category"],
                    threshold=0.70,
                ):
                    continue

                # Avoid comparing complaints from unrelated locations.
                if not fields_are_similar(
                    record_a["location"],
                    record_b["location"],
                    threshold=0.70,
                ):
                    continue

                sequence_score, token_score = (
                    description_similarity(
                        record_a["description"],
                        record_b["description"],
                    )
                )

                # Candidate detection
                is_candidate = (
                    sequence_score >= SIMILARITY_THRESHOLD
                    or (
                        sequence_score >= 0.68
                        and token_score >= TOKEN_SIMILARITY_THRESHOLD
                    )
                    or token_score >= 0.75
                )

                if not is_candidate:
                    continue

                complaint_id_a, complaint_id_b = sorted(
                    [id_a, id_b]
                )

                # Confidence classification
                if (
                    sequence_score >= 0.90
                    or token_score >= 0.85
                ):
                    confidence = "High"

                elif (
                    sequence_score >= 0.78
                    or token_score >= 0.65
                ):
                    confidence = "Medium"

                else:
                    confidence = "Review"

                candidates.append({
                    "complaint_id_a": complaint_id_a,
                    "complaint_id_b": complaint_id_b,
                    "category": record_a["category"],
                    "location": record_a["location"],
                    "sequence_similarity": round(
                        sequence_score, 4
                    ),
                    "token_similarity": round(
                        token_score, 4
                    ),
                    "confidence": confidence,
                    "detected_at": utc_now(),
                })

            if comparison_limit_reached:
                break

        # Remove only previous pending candidates.
        # Preserve all admin review decisions.
        cursor.execute("""
            DELETE FROM etl_fuzzy_candidates
            WHERE review_status = 'Pending'
        """)

        # Save newly detected candidates.
        for candidate in candidates:

            cursor.execute("""
                INSERT OR IGNORE INTO etl_fuzzy_candidates (
                    complaint_id_a,
                    complaint_id_b,
                    category,
                    location,
                    sequence_similarity,
                    token_similarity,
                    confidence,
                    detected_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """, (
                candidate["complaint_id_a"],
                candidate["complaint_id_b"],
                candidate["category"],
                candidate["location"],
                candidate["sequence_similarity"],
                candidate["token_similarity"],
                candidate["confidence"],
                candidate["detected_at"],
            ))

        connection.commit()

        # Count actual saved pending candidates.
        cursor.execute("""
            SELECT COUNT(*) AS total
            FROM etl_fuzzy_candidates
            WHERE review_status = 'Pending'
        """)

        pending_candidates = cursor.fetchone()["total"]

        return {
            "message": "Fuzzy duplicate detection completed.",
            "processed_records": len(records),
            "comparisons_made": comparisons,
            "total_pairs_possible": total_pairs_possible,
            "comparison_limit_reached": comparison_limit_reached,
            "candidate_pairs_found_this_run": len(candidates),
            "pending_candidates_in_database": pending_candidates,
            "thresholds": {
                "sequence_similarity": SIMILARITY_THRESHOLD,
                "token_similarity": TOKEN_SIMILARITY_THRESHOLD,
            },
            "note": (
                "Candidates require manual review. "
                "No complaints were deleted or merged."
            ),
        }

    except Exception as error:
        connection.rollback()

        raise HTTPException(
            status_code=500,
            detail=f"Fuzzy detection failed: {str(error)}",
        )

    finally:
        connection.close()


@router.get("/report")
def get_fuzzy_report():

    if not DB_PATH.exists():
        raise HTTPException(
            status_code=500,
            detail="CivicPulse database not found.",
        )

    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row

    try:
        ensure_table(connection)

        cursor = connection.cursor()

        cursor.execute("""
            SELECT COUNT(*) AS total
            FROM etl_fuzzy_candidates
        """)

        total_candidates = cursor.fetchone()["total"]

        cursor.execute("""
            SELECT confidence, COUNT(*) AS total
            FROM etl_fuzzy_candidates
            GROUP BY confidence
        """)

        confidence_counts = {
            row["confidence"]: row["total"]
            for row in cursor.fetchall()
        }

        cursor.execute("""
            SELECT review_status, COUNT(*) AS total
            FROM etl_fuzzy_candidates
            GROUP BY review_status
        """)

        review_counts = {
            row["review_status"]: row["total"]
            for row in cursor.fetchall()
        }

        cursor.execute("""
            SELECT *
            FROM etl_fuzzy_candidates
            ORDER BY
                CASE review_status
                    WHEN 'Pending' THEN 0
                    ELSE 1
                END,
                sequence_similarity DESC
            LIMIT 100
        """)

        candidates = [
            dict(row)
            for row in cursor.fetchall()
        ]

        return {
            "total_candidate_pairs": total_candidates,
            "confidence_counts": confidence_counts,
            "review_counts": review_counts,
            "candidates": candidates,
        }

    finally:
        connection.close()


class ReviewDecision(BaseModel):
    review_status: str


@router.patch("/review/{candidate_id}")
def review_fuzzy_candidate(
    candidate_id: int,
    payload: ReviewDecision,
):

    allowed_statuses = {
        "Confirmed Duplicate",
        "Not Duplicate",
    }

    if payload.review_status not in allowed_statuses:
        raise HTTPException(
            status_code=400,
            detail="Invalid review status.",
        )

    if not DB_PATH.exists():
        raise HTTPException(
            status_code=500,
            detail="CivicPulse database not found.",
        )

    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row

    try:
        ensure_table(connection)

        cursor = connection.cursor()

        cursor.execute("""
            UPDATE etl_fuzzy_candidates
            SET
                review_status = ?,
                reviewed_at = ?,
                reviewed_by = 'Admin'
            WHERE id = ?
        """, (
            payload.review_status,
            utc_now(),
            candidate_id,
        ))

        if cursor.rowcount == 0:
            raise HTTPException(
                status_code=404,
                detail="Candidate pair not found.",
            )

        connection.commit()

        return {
            "message": "Review decision saved.",
            "candidate_id": candidate_id,
            "review_status": payload.review_status,
        }

    except HTTPException:
        raise

    except Exception as error:
        connection.rollback()

        raise HTTPException(
            status_code=500,
            detail=f"Could not save review: {str(error)}",
        )

    finally:
        connection.close()


