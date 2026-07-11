"""
AI Research Agent - SQLite Storage Layer
Caches research results, web pages, and search results to avoid redundant API calls.
"""
import json
import aiosqlite
import logging
from pathlib import Path
from typing import Optional
from datetime import datetime, timedelta
from models import AppResearch, VerificationResult, AccuracyReport

logger = logging.getLogger(__name__)


class ResearchDatabase:
    """SQLite-backed storage for research results and caching."""
    
    def __init__(self, db_path: str):
        self.db_path = db_path
        Path(db_path).parent.mkdir(parents=True, exist_ok=True)
    
    async def initialize(self):
        """Create tables if they don't exist."""
        async with aiosqlite.connect(self.db_path) as db:
            await db.executescript("""
                CREATE TABLE IF NOT EXISTS research_results (
                    app_id INTEGER PRIMARY KEY,
                    app_name TEXT NOT NULL,
                    data JSON NOT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                
                CREATE TABLE IF NOT EXISTS search_cache (
                    query TEXT PRIMARY KEY,
                    results JSON NOT NULL,
                    cached_at TEXT NOT NULL
                );
                
                CREATE TABLE IF NOT EXISTS page_cache (
                    url TEXT PRIMARY KEY,
                    content TEXT NOT NULL,
                    title TEXT,
                    cached_at TEXT NOT NULL
                );
                
                CREATE TABLE IF NOT EXISTS verification_results (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    app_id INTEGER NOT NULL,
                    field_name TEXT NOT NULL,
                    data JSON NOT NULL,
                    created_at TEXT NOT NULL
                );
                
                CREATE TABLE IF NOT EXISTS pipeline_logs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    app_id INTEGER,
                    step TEXT NOT NULL,
                    message TEXT NOT NULL,
                    level TEXT DEFAULT 'INFO',
                    created_at TEXT NOT NULL
                );
            """)
            await db.commit()
            logger.info(f"Database initialized at {self.db_path}")
    
    # --- Research Results ---
    
    async def save_research(self, research: AppResearch):
        """Save or update a research result."""
        now = datetime.utcnow().isoformat()
        async with aiosqlite.connect(self.db_path) as db:
            await db.execute(
                """INSERT OR REPLACE INTO research_results 
                   (app_id, app_name, data, created_at, updated_at) 
                   VALUES (?, ?, ?, ?, ?)""",
                (research.id, research.name, research.model_dump_json(), now, now)
            )
            await db.commit()
    
    async def get_research(self, app_id: int) -> Optional[AppResearch]:
        """Get a research result by app ID."""
        async with aiosqlite.connect(self.db_path) as db:
            async with db.execute(
                "SELECT data FROM research_results WHERE app_id = ?", (app_id,)
            ) as cursor:
                row = await cursor.fetchone()
                if row:
                    return AppResearch.model_validate_json(row[0])
                return None
    
    async def delete_research(self, app_id: int):
        """Delete a research result so a fresh pipeline run can replace it."""
        async with aiosqlite.connect(self.db_path) as db:
            await db.execute("DELETE FROM research_results WHERE app_id = ?", (app_id,))
            await db.commit()
    
    async def get_all_research(self) -> list[AppResearch]:
        """Get all research results."""
        async with aiosqlite.connect(self.db_path) as db:
            async with db.execute("SELECT data FROM research_results ORDER BY app_id") as cursor:
                rows = await cursor.fetchall()
                return [AppResearch.model_validate_json(row[0]) for row in rows]
    
    async def get_completed_count(self) -> int:
        """Get count of completed research results."""
        async with aiosqlite.connect(self.db_path) as db:
            async with db.execute("SELECT COUNT(*) FROM research_results") as cursor:
                row = await cursor.fetchone()
                return row[0] if row else 0
    
    # --- Search Cache ---
    
    async def get_cached_search(self, query: str, max_age_hours: int = 24) -> Optional[list[dict]]:
        """Get cached search results if fresh enough."""
        async with aiosqlite.connect(self.db_path) as db:
            async with db.execute(
                "SELECT results, cached_at FROM search_cache WHERE query = ?", (query,)
            ) as cursor:
                row = await cursor.fetchone()
                if row:
                    cached_at = datetime.fromisoformat(row[1])
                    if datetime.utcnow() - cached_at < timedelta(hours=max_age_hours):
                        return json.loads(row[0])
                return None
    
    async def cache_search(self, query: str, results: list[dict]):
        """Cache search results."""
        now = datetime.utcnow().isoformat()
        async with aiosqlite.connect(self.db_path) as db:
            await db.execute(
                "INSERT OR REPLACE INTO search_cache (query, results, cached_at) VALUES (?, ?, ?)",
                (query, json.dumps(results), now)
            )
            await db.commit()
    
    # --- Page Cache ---
    
    async def get_cached_page(self, url: str, max_age_hours: int = 72) -> Optional[dict]:
        """Get cached page content if fresh enough."""
        async with aiosqlite.connect(self.db_path) as db:
            async with db.execute(
                "SELECT content, title, cached_at FROM page_cache WHERE url = ?", (url,)
            ) as cursor:
                row = await cursor.fetchone()
                if row:
                    cached_at = datetime.fromisoformat(row[2])
                    if datetime.utcnow() - cached_at < timedelta(hours=max_age_hours):
                        return {"content": row[0], "title": row[1]}
                return None
    
    async def cache_page(self, url: str, content: str, title: str = ""):
        """Cache a fetched page."""
        now = datetime.utcnow().isoformat()
        async with aiosqlite.connect(self.db_path) as db:
            await db.execute(
                "INSERT OR REPLACE INTO page_cache (url, content, title, cached_at) VALUES (?, ?, ?, ?)",
                (url, content, title, now)
            )
            await db.commit()
    
    # --- Pipeline Logs ---
    
    async def log_pipeline(self, app_id: int, step: str, message: str, level: str = "INFO"):
        """Log a pipeline step."""
        now = datetime.utcnow().isoformat()
        async with aiosqlite.connect(self.db_path) as db:
            await db.execute(
                "INSERT INTO pipeline_logs (app_id, step, message, level, created_at) VALUES (?, ?, ?, ?, ?)",
                (app_id, step, message, level, now)
            )
            await db.commit()
    
    async def get_pipeline_logs(self, app_id: Optional[int] = None) -> list[dict]:
        """Get pipeline logs, optionally filtered by app."""
        async with aiosqlite.connect(self.db_path) as db:
            if app_id:
                query = "SELECT * FROM pipeline_logs WHERE app_id = ? ORDER BY id"
                cursor = await db.execute(query, (app_id,))
            else:
                query = "SELECT * FROM pipeline_logs ORDER BY id DESC LIMIT 500"
                cursor = await db.execute(query)
            
            rows = await cursor.fetchall()
            return [
                {"id": r[0], "app_id": r[1], "step": r[2], "message": r[3], "level": r[4], "created_at": r[5]}
                for r in rows
            ]
