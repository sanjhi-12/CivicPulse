from fastapi import Depends
from app.auth import require_admin

import hashlib
import json
import sqlite3
import re
from datetime import datetime, timezone
from pathlib import Path
from fastapi import APIRouter, HTTPException


router = APIRouter(
    prefix="/api/etl",
    tags=["ETL Pipeline"],
    dependencies=[Depends(require_admin)],
)

BASE_DIR = Path(__file__).resolve().parent.parent
DB_PATH = BASE_DIR / "data" / "civicpulse.db"


def utc_now():
    return datetime.now(timezone.utc).isoformat()


def normalize_text(value):
    if value is None:
        return ""

    value = str(value).strip().lower()
    value = re.sub(r"\s+", " ", value)
    return value


def normalize_status(value):
    if not value:
        return "Submitted"

    status = str(value).strip().lower()

    status_mapping = {
        "submitted": "Submitted",
        "pending": "Submitted",
        "new": "Submitted",
        "under review": "Under Review",
        "review": "Under Review",
        "in progress": "In Progress",
        "processing": "In Progress",
        "resolved": "Resolved",
        "completed": "Resolved",
        "closed": "Resolved",
        "rejected": "Rejected",
    }

    return status_mapping.get(
        status,
        str(value).strip(),
    )


def find_column(columns, candidates):
    lookup = {
        column.lower(): column
        for column in columns
    }

    for candidate in candidates:
        if candidate.lower() in lookup:
            return lookup[candidate.lower()]

    return None


def fingerprint(category, description, location):
    normalized = "|".join([
        normalize_text(category),
        normalize_text(description),
        normalize_text(location),
    ])

    if len(normalize_text(description)) < 15:
        return None

    return hashlib.sha256(
        normalized.encode("utf-8")
    ).hexdigest()


def ensure_etl_tables(connection):
    connection.executescript("""
        CREATE TABLE IF NOT EXISTS etl_runs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            started_at TEXT NOT NULL,
            completed_at TEXT,
            source_count INTEGER DEFAULT 0,
            processed_count INTEGER DEFAULT 0,
            duplicate_count INTEGER DEFAULT 0,
            issue_count INTEGER DEFAULT 0,
            run_status TEXT NOT NULL,
            error_message TEXT
        );

        CREATE TABLE IF NOT EXISTS etl_canonical (
            source_complaint_id TEXT PRIMARY KEY,
            fingerprint TEXT,
            duplicate_of TEXT,
            category TEXT,
            description TEXT,
            location TEXT,
            status TEXT,
            created_at TEXT,
            quality_issues TEXT,
            raw_payload TEXT NOT NULL,
            processed_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_etl_fingerprint
        ON etl_canonical(fingerprint);

        CREATE INDEX IF NOT EXISTS idx_etl_status
        ON etl_canonical(status);
    """)


@router.post("/run")
def run_etl():
    if not DB_PATH.exists():
        raise HTTPException(
            status_code=500,
            detail="CivicPulse database not found.",
        )

    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row

    started_at = utc_now()

    try:
        ensure_etl_tables(connection)

        cursor = connection.cursor()

        cursor.execute("PRAGMA table_info(complaints)")
        source_columns = [
            row["name"]
            for row in cursor.fetchall()
        ]

        if not source_columns:
            raise HTTPException(
                status_code=500,
                detail="Complaints table not found.",
            )

        id_column = find_column(
            source_columns,
            ["id", "complaint_id"],
        )

        description_column = find_column(
            source_columns,
            [
                "description",
                "complaint",
                "complaint_text",
                "details",
            ],
        )

        category_column = find_column(
            source_columns,
            [
                "category",
                "complaint_category",
                "issue_type",
                "type",
            ],
        )

        location_column = find_column(
            source_columns,
            [
                "location",
                "address",
                "area",
                "ward",
                "place",
            ],
        )

        status_column = find_column(
            source_columns,
            ["status", "complaint_status"],
        )

        created_column = find_column(
            source_columns,
            [
                "created_at",
                "submitted_at",
                "date_created",
            ],
        )

        if not id_column:
            raise HTTPException(
                status_code=500,
                detail="Could not identify complaint ID column.",
            )

        cursor.execute("SELECT * FROM complaints")

        source_records = [
            dict(row)
            for row in cursor.fetchall()
        ]

        cursor.execute("""
            INSERT INTO etl_runs (
                started_at,
                source_count,
                run_status
            )
            VALUES (?, ?, ?)
        """, (
            started_at,
            len(source_records),
            "Running",
        ))

        run_id = cursor.lastrowid

        connection.commit()

        processed_count = 0
        duplicate_count = 0
        issue_count = 0

        # Start with previously processed fingerprints.
        cursor.execute("""
            SELECT fingerprint, source_complaint_id
            FROM etl_canonical
            WHERE fingerprint IS NOT NULL
            ORDER BY processed_at ASC
        """)

        fingerprint_owner = {}

        for row in cursor.fetchall():
            fingerprint_owner.setdefault(
                row["fingerprint"],
                row["source_complaint_id"],
            )

        for record in source_records:
            source_id = str(record.get(id_column))

            description = (
                record.get(description_column)
                if description_column
                else ""
            )

            category = (
                record.get(category_column)
                if category_column
                else ""
            )

            location = (
                record.get(location_column)
                if location_column
                else ""
            )

            status = normalize_status(
                record.get(status_column)
                if status_column
                else "Submitted"
            )

            created_at = (
                record.get(created_column)
                if created_column
                else None
            )

            issues = []

            if not description or not str(description).strip():
                issues.append("missing_description")

            if not category or not str(category).strip():
                issues.append("missing_category")

            if not location or not str(location).strip():
                issues.append("missing_location")

            if not created_at:
                issues.append("missing_created_at")

            record_fingerprint = fingerprint(
                category,
                description,
                location,
            )

            duplicate_of = None

            if record_fingerprint:
                owner = fingerprint_owner.get(
                    record_fingerprint
                )

                if owner and owner != source_id:
                    duplicate_of = owner
                    duplicate_count += 1
                    issues.append("possible_duplicate")
                else:
                    fingerprint_owner[
                        record_fingerprint
                    ] = source_id

            issue_count += len(issues)

            cursor.execute("""
                INSERT INTO etl_canonical (
                    source_complaint_id,
                    fingerprint,
                    duplicate_of,
                    category,
                    description,
                    location,
                    status,
                    created_at,
                    quality_issues,
                    raw_payload,
                    processed_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)

                ON CONFLICT(source_complaint_id)
                DO UPDATE SET
                    fingerprint = excluded.fingerprint,
                    duplicate_of = excluded.duplicate_of,
                    category = excluded.category,
                    description = excluded.description,
                    location = excluded.location,
                    status = excluded.status,
                    created_at = excluded.created_at,
                    quality_issues = excluded.quality_issues,
                    raw_payload = excluded.raw_payload,
                    processed_at = excluded.processed_at
            """, (
                source_id,
                record_fingerprint,
                duplicate_of,
                str(category or "").strip(),
                str(description or "").strip(),
                str(location or "").strip(),
                status,
                str(created_at) if created_at else None,
                json.dumps(issues),
                json.dumps(record, default=str),
                utc_now(),
            ))

            processed_count += 1

        completed_at = utc_now()

        cursor.execute("""
            UPDATE etl_runs
            SET completed_at = ?,
                processed_count = ?,
                duplicate_count = ?,
                issue_count = ?,
                run_status = ?
            WHERE id = ?
        """, (
            completed_at,
            processed_count,
            duplicate_count,
            issue_count,
            "Completed",
            run_id,
        ))

        connection.commit()

        return {
            "message": "ETL pipeline completed.",
            "run_id": run_id,
            "source_count": len(source_records),
            "processed_count": processed_count,
            "possible_duplicate_count": duplicate_count,
            "quality_issue_count": issue_count,
            "started_at": started_at,
            "completed_at": completed_at,
        }

    except HTTPException:
        connection.rollback()
        raise

    except Exception as error:
        connection.rollback()

        try:
            ensure_etl_tables(connection)

            connection.execute("""
                INSERT INTO etl_runs (
                    started_at,
                    completed_at,
                    run_status,
                    error_message
                )
                VALUES (?, ?, ?, ?)
            """, (
                started_at,
                utc_now(),
                "Failed",
                str(error),
            ))

            connection.commit()
        except Exception:
            connection.rollback()

        raise HTTPException(
            status_code=500,
            detail=f"ETL failed: {str(error)}",
        )

    finally:
        connection.close()


@router.get("/report")
def get_etl_report():
    if not DB_PATH.exists():
        raise HTTPException(
            status_code=500,
            detail="CivicPulse database not found.",
        )

    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row

    try:
        ensure_etl_tables(connection)

        cursor = connection.cursor()

        cursor.execute("""
            SELECT *
            FROM etl_runs
            ORDER BY id DESC
            LIMIT 10
        """)

        runs = [
            dict(row)
            for row in cursor.fetchall()
        ]

        cursor.execute("""
            SELECT COUNT(*) AS total
            FROM etl_canonical
        """)

        total_processed = cursor.fetchone()["total"]

        cursor.execute("""
            SELECT COUNT(*) AS total
            FROM etl_canonical
            WHERE duplicate_of IS NOT NULL
        """)

        total_duplicates = cursor.fetchone()["total"]

        cursor.execute("""
            SELECT COUNT(*) AS total
            FROM etl_canonical
            WHERE quality_issues != '[]'
        """)

        records_with_issues = cursor.fetchone()["total"]

        cursor.execute("""
            SELECT
                source_complaint_id,
                duplicate_of,
                category,
                status,
                quality_issues
            FROM etl_canonical
            WHERE duplicate_of IS NOT NULL
               OR quality_issues != '[]'
            ORDER BY processed_at DESC
            LIMIT 50
        """)

        flagged_records = [
            dict(row)
            for row in cursor.fetchall()
        ]

        for record in flagged_records:
            try:
                record["quality_issues"] = json.loads(
                    record["quality_issues"]
                )
            except (TypeError, json.JSONDecodeError):
                record["quality_issues"] = []

        return {
            "total_processed_records": total_processed,
            "possible_duplicate_records": total_duplicates,
            "records_with_quality_issues": records_with_issues,
            "recent_runs": runs,
            "flagged_records": flagged_records,
        }

    finally:
        connection.close()
