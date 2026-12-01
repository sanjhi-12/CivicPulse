from fastapi import Depends
from app.auth import require_admin
import csv
import io
import sqlite3
from datetime import datetime
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import StreamingResponse


router = APIRouter(
    prefix="/api/export",
    tags=["Data Export"],
)

BACKEND_DIR = Path(__file__).resolve().parent.parent
DB_PATH = BACKEND_DIR / "data" / "civicpulse.db"


def get_connection():
    if not DB_PATH.exists():
        raise HTTPException(
            status_code=500,
            detail=f"Database not found: {DB_PATH}",
        )

    conn = sqlite3.connect(str(DB_PATH))
    conn.row_factory = sqlite3.Row
    return conn


def safe_csv_value(value):
    """
    Protect spreadsheet users from CSV formula injection.
    """
    if value is None:
        return ""

    value = str(value)

    if value.startswith(("=", "+", "-", "@", "\t", "\r")):
        return "'" + value

    return value


@router.get(
    "/complaints.csv",
    dependencies=[Depends(require_admin)],
)
def export_complaints(
    status: Optional[str] = Query(
        default=None,
        description="Optional complaint status filter",
    ),
    category: Optional[str] = Query(
        default=None,
        description="Optional complaint category filter",
    ),
):
    conn = get_connection()

    try:
        table_exists = conn.execute("""
            SELECT name
            FROM sqlite_master
            WHERE type = 'table'
              AND name = 'complaints'
        """).fetchone()

        if not table_exists:
            raise HTTPException(
                status_code=404,
                detail="Complaints table not found",
            )

        columns = conn.execute("""
            PRAGMA table_info(complaints)
        """).fetchall()

        column_names = [row["name"] for row in columns]

        if not column_names:
            raise HTTPException(
                status_code=500,
                detail="Could not read complaint columns",
            )

        # Use only known columns for optional filters.
        status_column = next(
            (
                name for name in column_names
                if name.lower() == "status"
            ),
            None,
        )

        category_column = next(
            (
                name for name in column_names
                if name.lower() == "category"
            ),
            None,
        )

        where_parts = []
        params = []

        if status:
            if not status_column:
                raise HTTPException(
                    status_code=400,
                    detail="Status filter is not supported",
                )

            where_parts.append(f'"{status_column}" = ?')
            params.append(status)

        if category:
            if not category_column:
                raise HTTPException(
                    status_code=400,
                    detail="Category filter is not supported",
                )

            where_parts.append(f'"{category_column}" = ?')
            params.append(category)

        query = 'SELECT * FROM "complaints"'

        if where_parts:
            query += " WHERE " + " AND ".join(where_parts)

        query += " ORDER BY rowid DESC"

        rows = conn.execute(query, params).fetchall()

        output = io.StringIO()
        writer = csv.writer(output)

        writer.writerow(column_names)

        for row in rows:
            writer.writerow([
                safe_csv_value(row[column])
                for column in column_names
            ])

        output.seek(0)

        filename = (
            "civicpulse_complaints_"
            + datetime.now().strftime("%Y%m%d_%H%M%S")
            + ".csv"
        )

        return StreamingResponse(
            iter([output.getvalue()]),
            media_type="text/csv; charset=utf-8",
            headers={
                "Content-Disposition": (
                    f'attachment; filename="{filename}"'
                )
            },
        )

    finally:
        conn.close()
