"""
AI Product Ops Research Agent - FastAPI Server
Exposes the research pipeline, verification, and analytics as REST + SSE endpoints.
The dashboard calls these instead of importing static JSON.
"""
import asyncio
import json
import logging
import sys
import queue
from pathlib import Path
from datetime import datetime
from typing import Optional
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, BackgroundTasks, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

# Setup path for local imports
sys.path.insert(0, str(Path(__file__).parent))

from config import OUTPUT_DIR, DATABASE_PATH
from models import AppInput, AppResearch
from app_list import APPS
from storage import ResearchDatabase
from analytics import compute_analytics, export_analytics
from verification import (
    automated_verify, apply_corrections,
    compute_accuracy, generate_verification_summary,
)

logger = logging.getLogger(__name__)

# --- Global State ---

class PipelineStatus:
    """Tracks the current pipeline run state and publishes SSE events."""
    def __init__(self):
        self.logs: list[dict] = []
        self._subscribers: list[asyncio.Queue] = []
        self.reset(clear_logs=False)

    def reset(self, clear_logs: bool = True):
        self.running = False
        self.state = "Idle"
        self.operation = ""
        self.current_app = ""
        self.completed = 0
        self.total = 0
        self.step = ""
        self.current_node = ""
        self.previous_node = ""
        self.next_node = ""
        self.confidence_score: Optional[int] = None
        self.started_at: Optional[str] = None
        self.finished_at: Optional[str] = None
        self.errors: list[str] = []
        self.verification_metrics: dict = {}
        if clear_logs:
            self.logs = []

    def start(self, operation: str, total: int):
        self.reset()
        self.running = True
        self.state = "Running"
        self.operation = operation
        self.total = total
        self.started_at = datetime.utcnow().isoformat()
        self.publish_status()

    def finish(self, failed: bool = False):
        self.running = False
        self.state = "Failed" if failed else "Completed"
        self.finished_at = datetime.utcnow().isoformat()
        self.publish_status()

    def set_node(self, current: str, previous: str = "", next_node: str = ""):
        self.current_node = current
        self.previous_node = previous
        self.next_node = next_node
        self.step = current
        self.publish_status()

    def publish_status(self):
        event = {"type": "status", "data": self.to_dict()}
        for q in self._subscribers:
            try:
                q.put_nowait(event)
            except asyncio.QueueFull:
                pass

    def add_log(self, message: str, level: str = "INFO", app_name: str = "", step: str = ""):
        entry = {
            "timestamp": datetime.utcnow().isoformat(),
            "level": level,
            "message": message,
            "app_name": app_name,
            "step": step,
        }
        self.logs.append(entry)
        if len(self.logs) > 500:
            self.logs = self.logs[-500:]
        event = {"type": "log", "data": entry}
        for q in self._subscribers:
            try:
                q.put_nowait(event)
            except asyncio.QueueFull:
                pass

    def subscribe(self) -> asyncio.Queue:
        q = asyncio.Queue(maxsize=100)
        self._subscribers.append(q)
        return q

    def unsubscribe(self, q: asyncio.Queue):
        if q in self._subscribers:
            self._subscribers.remove(q)

    def to_dict(self):
        return {
            "running": self.running,
            "state": self.state,
            "operation": self.operation,
            "current_app": self.current_app,
            "completed": self.completed,
            "total": self.total,
            "step": self.step,
            "current_node": self.current_node,
            "previous_node": self.previous_node,
            "next_node": self.next_node,
            "confidence_score": self.confidence_score,
            "started_at": self.started_at,
            "finished_at": self.finished_at,
            "log_count": len(self.logs),
            "errors": self.errors[-10:],
            "verification_metrics": self.verification_metrics,
        }


pipeline_status = PipelineStatus()

# Store the latest verification report in memory
_latest_verification: dict = {}
_latest_analytics: dict = {}

# --- Request/Response Models ---

class RunResearchRequest(BaseModel):
    app_name: Optional[str] = None

class AddAppRequest(BaseModel):
    name: str
    website: str
    category: str
    hint: Optional[str] = None

class RunVerifyRequest(BaseModel):
    sample_size: int = 20

# --- Lifespan ---

@asynccontextmanager
async def lifespan(app: FastAPI):
    db = ResearchDatabase(DATABASE_PATH)
    await db.initialize()

    # Seed from pre-compiled research data if DB is empty or has only low-quality data
    existing = await db.get_all_research()
    should_seed = False
    if not existing:
        should_seed = True
        logger.info("Database empty — will seed from pre-compiled research data")
    elif len(existing) > 0:
        avg_conf = sum(r.confidence_score for r in existing) / len(existing)
        if avg_conf < 30:
            should_seed = True
            logger.info(f"Database has low-quality data (avg confidence {avg_conf:.1f}%) — will re-seed")

    if should_seed:
        try:
            from research_data import RESEARCH_DATA
            for item in RESEARCH_DATA:
                research = AppResearch.model_validate(item)
                await db.save_research(research)
            logger.info(f"Seeded {len(RESEARCH_DATA)} apps from pre-compiled research data")

            # Also export to JSON so the file is in sync
            output_path = OUTPUT_DIR / "research_results.json"
            with open(output_path, "w") as f:
                json.dump(RESEARCH_DATA, f, indent=2, default=str)
            logger.info(f"Exported pre-compiled data to {output_path}")
        except Exception as e:
            logger.warning(f"Failed to seed from research_data: {e}")

    logger.info("Database initialized")
    yield

# --- App ---

app = FastAPI(
    title="AI Research Agent API",
    description="REST + SSE API for the AI Product Ops research pipeline",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# --- Helper ---

async def get_db() -> ResearchDatabase:
    db = ResearchDatabase(DATABASE_PATH)
    await db.initialize()
    return db


# =============================================================================
# REST Endpoints
# =============================================================================

@app.get("/api/research")
async def get_all_research():
    """Return all research results from the database."""
    db = await get_db()
    results = await db.get_all_research()
    if not results:
        # Fall back to the static JSON file if DB is empty
        json_path = OUTPUT_DIR / "research_results.json"
        if json_path.exists():
            with open(json_path) as f:
                return json.load(f)
        return []
    return [r.model_dump() for r in results]


@app.get("/api/research/status")
async def get_pipeline_status():
    """Return current pipeline execution status."""
    return pipeline_status.to_dict()


@app.get("/api/research/logs")
async def get_pipeline_logs(limit: int = Query(default=100, le=500)):
    """Return recent pipeline logs."""
    return pipeline_status.logs[-limit:]


# =============================================================================
# SSE - Live Log Stream  (must be declared BEFORE /api/research/{app_id})
# =============================================================================

@app.get("/api/research/stream")
async def stream_logs():
    """Server-Sent Events endpoint for live pipeline logs."""
    q = pipeline_status.subscribe()

    async def event_generator():
        try:
            # Send current status first
            yield f"data: {json.dumps({'type': 'status', 'data': pipeline_status.to_dict()})}\n\n"

            # Send recent log history
            for log in pipeline_status.logs[-20:]:
                yield f"data: {json.dumps({'type': 'log', 'data': log})}\n\n"

            # Stream new logs as they arrive
            while True:
                try:
                    event = await asyncio.wait_for(q.get(), timeout=30.0)
                    yield f"data: {json.dumps(event)}\n\n"
                except asyncio.TimeoutError:
                    # Send heartbeat to keep connection alive
                    yield f"data: {json.dumps({'type': 'heartbeat', 'data': pipeline_status.to_dict()})}\n\n"
        finally:
            pipeline_status.unsubscribe(q)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@app.get("/api/research/{app_id}")
async def get_research_by_id(app_id: int):
    """Return research for a single app."""
    db = await get_db()
    result = await db.get_research(app_id)
    if not result:
        raise HTTPException(404, f"App with id {app_id} not found")
    return result.model_dump()


@app.post("/api/research/run")
async def run_research_single(req: RunResearchRequest, background_tasks: BackgroundTasks):
    """Run research for a single app by name."""
    if pipeline_status.running:
        raise HTTPException(409, "Pipeline is already running")

    if not req.app_name:
        raise HTTPException(400, "app_name is required")

    # Find in app list
    app_input = next((a for a in APPS if a.name.lower() == req.app_name.lower()), None)
    if not app_input:
        raise HTTPException(404, f"App '{req.app_name}' not in the list. Use /api/research/add-app to add it first.")

    background_tasks.add_task(_run_single_research, app_input)
    return {"status": "started", "app": app_input.name}


@app.post("/api/research/run-all")
async def run_research_all(background_tasks: BackgroundTasks):
    """Run research for all 100 apps (background task)."""
    if pipeline_status.running:
        raise HTTPException(409, "Pipeline is already running")

    background_tasks.add_task(_run_all_research)
    return {"status": "started", "total": len(APPS)}


@app.post("/api/research/add-app")
async def add_and_research_app(req: AddAppRequest, background_tasks: BackgroundTasks):
    """Add a new app and immediately research it."""
    if pipeline_status.running:
        raise HTTPException(409, "Pipeline is already running")

    name = req.name.strip()
    website = req.website.strip().replace("https://", "").replace("http://", "").strip("/")
    category = req.category.strip()
    if not name or not website or not category:
        raise HTTPException(400, "name, website, and category are required")

    duplicate = next(
        (a for a in APPS if a.name.lower() == name.lower() or a.website.lower().strip("/") == website.lower()),
        None,
    )
    if duplicate:
        raise HTTPException(409, f"Duplicate app: {duplicate.name} already exists")

    db = await get_db()
    existing = await db.get_all_research()
    if any(r.name.lower() == name.lower() or r.website.lower().strip("/") == website.lower() for r in existing):
        raise HTTPException(409, f"Duplicate app: {name} already exists in storage")

    max_id = max([a.id for a in APPS] + [r.id for r in existing] + [100])
    new_app = AppInput(
        id=max_id + 1,
        name=name,
        website=website,
        category=category,
        hint=req.hint,
    )
    APPS.append(new_app)

    background_tasks.add_task(_run_single_research, new_app)
    return {"status": "started", "app": new_app.model_dump()}


@app.post("/api/verify")
async def run_verification(req: RunVerifyRequest, background_tasks: BackgroundTasks):
    """Run verification on a sample of research results."""
    if pipeline_status.running:
        raise HTTPException(409, "Pipeline is already running")

    background_tasks.add_task(_run_verification, req.sample_size)
    return {"status": "started", "sample_size": req.sample_size}


@app.get("/api/analytics")
async def get_analytics():
    """Return computed analytics from current research data."""
    db = await get_db()
    results = await db.get_all_research()
    if not results:
        # Fallback to static file
        json_path = OUTPUT_DIR / "research_results.json"
        if json_path.exists():
            with open(json_path) as f:
                raw = json.load(f)
                results = [AppResearch.model_validate(r) for r in raw]
    if not results:
        return {}

    report = compute_analytics(results)
    return report.model_dump()


@app.get("/api/verification-report")
async def get_verification_report():
    """Return the latest verification report."""
    global _latest_verification
    if _latest_verification:
        return _latest_verification

    # Try to load from file
    report_path = OUTPUT_DIR / "verification_report.json"
    if report_path.exists():
        with open(report_path) as f:
            return json.load(f)
    return {}


@app.post("/api/research/seed")
async def seed_research_data():
    """Re-seed database from pre-compiled research data (overwrites current DB)."""
    if pipeline_status.running:
        raise HTTPException(409, "Pipeline is already running")

    try:
        from research_data import RESEARCH_DATA
        db = await get_db()
        count = 0
        for item in RESEARCH_DATA:
            research = AppResearch.model_validate(item)
            await db.save_research(research)
            count += 1

        # Export to JSON
        output_path = OUTPUT_DIR / "research_results.json"
        with open(output_path, "w") as f:
            json.dump(RESEARCH_DATA, f, indent=2, default=str)

        return {"status": "seeded", "count": count}
    except Exception as e:
        raise HTTPException(500, str(e))


# =============================================================================
# Background Tasks
# =============================================================================

async def _run_pipeline_for_app(app_input: AppInput, db: ResearchDatabase) -> AppResearch:
    """Run the actual research nodes and emit their real logs/status to SSE."""
    from pipeline import (
        search_node, fetch_docs_node, extract_info_node,
        mcp_search_node, build_result_node, ResearchState,
    )

    await db.delete_research(app_input.id)
    state: ResearchState = {
        "app": app_input.model_dump(),
        "search_results": [],
        "doc_contents": [],
        "mcp_results": [],
        "extracted_info": {},
        "research": {},
        "logs": [],
        "errors": [],
        "step": "init",
    }
    nodes = [
        ("Research Agent", "Documentation Parser", search_node),
        ("Documentation Parser", "Information Extractor", fetch_docs_node),
        ("Information Extractor", "MCP Detector", extract_info_node),
        ("MCP Detector", "Buildability Scorer", mcp_search_node),
        ("Buildability Scorer", "Verification Agent", build_result_node),
    ]
    previous = ""
    emitted = 0
    for index, (current, next_node, node_func) in enumerate(nodes):
        pipeline_status.set_node(current, previous, next_node if index < len(nodes) - 1 else "")
        pipeline_status.add_log(f"Entering node: {current}", app_name=app_input.name, step=current)
        state = await node_func(state)
        for log_entry in state.get("logs", [])[emitted:]:
            level = "ERROR" if "ERROR" in log_entry or "failed" in log_entry.lower() else "INFO"
            pipeline_status.add_log(log_entry, level=level, app_name=app_input.name, step=state.get("step", current))
            await db.log_pipeline(app_input.id, state.get("step", current), log_entry, level)
        emitted = len(state.get("logs", []))
        previous = current

    research = AppResearch.model_validate(state["research"])
    await db.save_research(research)
    pipeline_status.confidence_score = research.confidence_score
    return research


async def _run_single_research(app_input: AppInput):
    """Background task: research one app."""
    failed = False
    pipeline_status.start("research", 1)
    pipeline_status.current_app = app_input.name
    pipeline_status.add_log(f"Starting research for {app_input.name}", step="init", app_name=app_input.name)

    try:
        db = await get_db()
        result = await _run_pipeline_for_app(app_input, db)
        pipeline_status.completed = 1
        pipeline_status.set_node("Completed", "Verification Agent", "")
        pipeline_status.add_log(
            f"Completed: {app_input.name} (confidence: {result.confidence_score}%)",
            step="complete", app_name=app_input.name,
        )
        await _export_all_results(db)
    except Exception as e:
        failed = True
        pipeline_status.errors.append(str(e))
        pipeline_status.add_log(
            f"ERROR researching {app_input.name}: {e}",
            level="ERROR", step="error", app_name=app_input.name,
        )
        logger.exception(f"Research failed for {app_input.name}")
    finally:
        pipeline_status.finish(failed=failed)
        pipeline_status.add_log("Pipeline finished.", level="ERROR" if failed else "INFO", step="done")


async def _run_all_research():
    """Background task: research all apps."""
    failed = False
    pipeline_status.start("research_all", len(APPS))
    pipeline_status.add_log(f"Starting research pipeline for {len(APPS)} apps", step="init")

    try:
        db = await get_db()
        for i, app_input in enumerate(APPS):
            pipeline_status.current_app = app_input.name
            pipeline_status.completed = i
            pipeline_status.add_log(
                f"[{i + 1}/{len(APPS)}] Researching: {app_input.name}",
                step="research", app_name=app_input.name,
            )
            try:
                result = await _run_pipeline_for_app(app_input, db)
                pipeline_status.completed = i + 1
                pipeline_status.add_log(
                    f"Completed {app_input.name}; confidence {result.confidence_score}%",
                    step="complete", app_name=app_input.name,
                )
                await _export_all_results(db)
            except Exception as e:
                pipeline_status.completed = i + 1
                pipeline_status.errors.append(f"{app_input.name}: {e}")
                pipeline_status.add_log(
                    f"{app_input.name} failed: {e}",
                    level="ERROR", step="error", app_name=app_input.name,
                )

        pipeline_status.set_node("Completed", pipeline_status.current_node, "")
        pipeline_status.add_log(
            f"Completed research for {pipeline_status.completed}/{pipeline_status.total} apps",
            step="done",
        )
    except Exception as e:
        failed = True
        pipeline_status.errors.append(str(e))
        pipeline_status.add_log(f"Pipeline error: {e}", level="ERROR", step="error")
        logger.exception("Research pipeline failed")
    finally:
        pipeline_status.finish(failed=failed)


async def _run_verification(sample_size: int):
    """Background task: run verification."""
    global _latest_verification
    failed = False
    pipeline_status.start("verification", sample_size)
    pipeline_status.set_node("Verification Agent", "Research Agent", "Accuracy Reporter")
    pipeline_status.add_log(f"Starting verification on {sample_size}-app sample", step="verify")

    try:
        db = await get_db()
        all_results = await db.get_all_research()

        if not all_results:
            raise RuntimeError("No research results found. Run research first.")

        step = max(1, len(all_results) // sample_size)
        sample = all_results[::step][:sample_size]
        pipeline_status.total = len(sample)
        pipeline_status.publish_status()

        all_verifications = []
        for i, app_research in enumerate(sample):
            pipeline_status.current_app = app_research.name
            pipeline_status.completed = i
            pipeline_status.set_node("Verification Agent", "Research Agent", "Accuracy Reporter")
            pipeline_status.add_log(f"Verifying: {app_research.name}", step="verify", app_name=app_research.name)

            before = app_research.confidence_score
            verifications = await automated_verify(app_research)
            all_verifications.extend(verifications)
            corrections = [v for v in verifications if not v.is_correct]

            if corrections:
                corrected = apply_corrections(app_research, verifications)
                await db.save_research(corrected)
                after = corrected.confidence_score
                pipeline_status.add_log(
                    f"Corrections applied: {len(corrections)}; confidence {before}% -> {after}%",
                    step="verify", app_name=app_research.name,
                )
            else:
                after = before
                pipeline_status.add_log("No corrections required", step="verify", app_name=app_research.name)

            report_so_far = compute_accuracy(all_verifications)
            pipeline_status.completed = i + 1
            pipeline_status.confidence_score = after
            pipeline_status.verification_metrics = {
                "apps_verified": i + 1,
                "current_app": app_research.name,
                "accuracy_before": report_so_far.initial_accuracy,
                "accuracy_after": report_so_far.post_auto_verification_accuracy,
                "corrections": len(report_so_far.corrections),
                "false_positives": len(report_so_far.false_positives),
                "false_negatives": len(report_so_far.false_negatives),
                "updated_confidence": after,
            }
            pipeline_status.publish_status()

        report = compute_accuracy(all_verifications)
        summary = generate_verification_summary(report)
        _latest_verification = {**report.model_dump(), "summary": summary}

        report_path = OUTPUT_DIR / "verification_report.json"
        with open(report_path, "w") as f:
            json.dump(_latest_verification, f, indent=2, default=str)

        pipeline_status.set_node("Accuracy Reporter", "Verification Agent", "Completed")
        pipeline_status.add_log(f"Verification complete: {summary['final_accuracy']} final accuracy", step="done")
        await _export_all_results(db)
    except Exception as e:
        failed = True
        pipeline_status.errors.append(str(e))
        pipeline_status.add_log(f"Verification error: {e}", level="ERROR", step="error")
        logger.exception("Verification failed")
    finally:
        pipeline_status.finish(failed=failed)


async def _export_all_results(db: ResearchDatabase):
    """Export current DB state to JSON for dashboard consumption."""
    results = await db.get_all_research()
    data = [r.model_dump() for r in results]

    output_path = OUTPUT_DIR / "research_results.json"
    with open(output_path, "w") as f:
        json.dump(data, f, indent=2, default=str)

    pipeline_status.add_log(f"Exported {len(data)} results to {output_path}", step="export")


# =============================================================================
# Entry Point
# =============================================================================

if __name__ == "__main__":
    import uvicorn
    logging.basicConfig(level=logging.INFO)
    print("\n>> AI Research Agent API")
    print("   http://localhost:8000")
    print("   http://localhost:8000/docs  (Swagger UI)\n")
    uvicorn.run(app, host="0.0.0.0", port=8000)
