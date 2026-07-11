"""
AI Research Agent - LangGraph Research Pipeline
Multi-step pipeline that researches each app: search → parse → analyze → verify → output.
"""
import json
import logging
import asyncio
from datetime import datetime
from typing import TypedDict, Annotated, Optional
from langgraph.graph import StateGraph, END
from models import (
    AppInput, AppResearch, AuthMethod, AccessModel, ApiType,
    ApiBreadth, Buildability, VerificationStatus, ResearchEvidence,
)
from tools import web_search, search_developer_docs, search_mcp_server
from tools.url_reader import read_documentation_page, check_url_accessible
from storage import ResearchDatabase
from config import DATABASE_PATH, GOOGLE_API_KEY, LLM_MODEL

logger = logging.getLogger(__name__)


# --- LLM Setup ---

def get_llm():
    """Get the configured LLM instance."""
    try:
        from langchain_google_genai import ChatGoogleGenerativeAI
        
        return ChatGoogleGenerativeAI(
            model=LLM_MODEL,
            google_api_key=GOOGLE_API_KEY,
            temperature=0.1,
        )
    except Exception as e:
        logger.warning(f"Could not initialize Gemini LLM: {e}. Using fallback.")
        return None


# --- Pipeline State ---

class ResearchState(TypedDict):
    """State flowing through the pipeline."""
    app: dict                    # AppInput as dict
    search_results: list         # Web search results
    doc_contents: list           # Fetched documentation pages
    mcp_results: list            # MCP search results
    extracted_info: dict         # LLM-extracted structured data
    research: dict               # Final AppResearch as dict
    logs: list                   # Pipeline execution logs
    errors: list                 # Errors encountered
    step: str                    # Current pipeline step


# --- Pipeline Nodes ---

async def search_node(state: ResearchState) -> ResearchState:
    """Node 1: Search for developer documentation."""
    app = state["app"]
    name = app["name"]
    website = app["website"]
    logs = state.get("logs", [])
    
    logs.append(f"[SEARCH] Starting documentation search for {name}")
    
    try:
        results = await search_developer_docs(name, website)
        logs.append(f"[SEARCH] Found {len(results)} search results for {name}")
    except Exception as e:
        logs.append(f"[SEARCH] ERROR: {e}")
        results = []
    
    return {
        **state,
        "search_results": results,
        "logs": logs,
        "step": "search_complete",
    }


async def fetch_docs_node(state: ResearchState) -> ResearchState:
    """Node 2: Fetch and parse top documentation pages."""
    app = state["app"]
    search_results = state.get("search_results", [])
    logs = state.get("logs", [])
    
    logs.append(f"[FETCH] Fetching documentation pages for {app['name']}")
    
    # Fetch top 3 most relevant pages
    docs = []
    urls_to_fetch = [r["link"] for r in search_results[:5]]
    
    # Always include the official website
    official_url = f"https://{app['website']}"
    if official_url not in urls_to_fetch:
        urls_to_fetch.insert(0, official_url)
    
    for url in urls_to_fetch[:4]:
        try:
            doc = await read_documentation_page(url)
            if doc["success"] and len(doc["text"]) > 100:
                docs.append(doc)
                logs.append(f"[FETCH] Fetched: {url} ({len(doc['text'])} chars)")
        except Exception as e:
            logs.append(f"[FETCH] Failed to fetch {url}: {e}")
    
    return {
        **state,
        "doc_contents": docs,
        "logs": logs,
        "step": "docs_fetched",
    }


async def extract_info_node(state: ResearchState) -> ResearchState:
    """Node 3: Use LLM to extract structured information from documentation."""
    app = state["app"]
    docs = state.get("doc_contents", [])
    search_results = state.get("search_results", [])
    logs = state.get("logs", [])
    errors = state.get("errors", [])
    
    logs.append(f"[EXTRACT] Extracting structured info for {app['name']}")
    
    llm = get_llm()
    
    if not llm or not docs:
        logs.append("[EXTRACT] No LLM available or no docs fetched. Using search snippets only.")
        # Fallback: extract what we can from search snippets
        extracted = _extract_from_snippets(app, search_results)
        return {**state, "extracted_info": extracted, "logs": logs, "step": "info_extracted"}
    
    # Build context from fetched docs
    doc_context = "\n\n---\n\n".join([
        f"Source: {d['url']}\nTitle: {d['title']}\n\n{d['text'][:5000]}"
        for d in docs[:3]
    ])
    
    prompt = f"""You are an API research analyst. Analyze the following documentation for "{app['name']}" ({app['website']}) and extract:

1. **description**: One-line description of what this app/service does
2. **auth_methods**: List of authentication methods (OAuth2, API Key, Basic Auth, Bearer Token, JWT, Custom, None)
3. **access_model**: One of: Self-Serve, Freemium, Free Tier, Paid Only, Gated, Partner/Contact Sales, Open Source
4. **api_type**: One of: REST, GraphQL, REST + GraphQL, gRPC, WebSocket, CLI Only, SDK Only, No Public API
5. **api_breadth**: One of: Comprehensive (100+ endpoints), Broad (50-100), Moderate (20-50), Limited (5-20), Minimal (<5), None
6. **mcp_available**: true/false - Does an MCP (Model Context Protocol) server exist?
7. **mcp_details**: Details about MCP availability
8. **buildability**: One of: Ready (well-documented REST + self-serve), Feasible (some gaps), Challenging (significant blockers), Blocked (no public API or fully gated)
9. **main_blocker**: The #1 thing preventing this from being an agent toolkit today (empty if Ready)
10. **docs_url**: The best developer documentation URL
11. **confidence**: 0-100 how confident you are in these findings

Documentation context:
{doc_context}

Search results context:
{json.dumps([{{"title": r["title"], "snippet": r["snippet"]}} for r in search_results[:5]], indent=2)}

Respond ONLY with valid JSON matching the fields above. No markdown, no explanation."""

    try:
        response = await llm.ainvoke(prompt)
        content = response.content.strip()
        # Clean up markdown code fences if present
        if content.startswith("```"):
            content = content.split("\n", 1)[1].rsplit("```", 1)[0]
        
        extracted = json.loads(content)
        logs.append(f"[EXTRACT] Successfully extracted info via LLM")
    except json.JSONDecodeError as e:
        logs.append(f"[EXTRACT] LLM returned invalid JSON: {e}")
        errors.append(f"JSON parse error for {app['name']}: {e}")
        extracted = _extract_from_snippets(app, search_results)
    except Exception as e:
        logs.append(f"[EXTRACT] LLM extraction failed: {e}")
        errors.append(f"LLM error for {app['name']}: {e}")
        extracted = _extract_from_snippets(app, search_results)
    
    return {
        **state,
        "extracted_info": extracted,
        "logs": logs,
        "errors": errors,
        "step": "info_extracted",
    }


async def mcp_search_node(state: ResearchState) -> ResearchState:
    """Node 4: Search for MCP server availability."""
    app = state["app"]
    logs = state.get("logs", [])
    
    logs.append(f"[MCP] Searching for MCP servers for {app['name']}")
    
    try:
        mcp_results = await search_mcp_server(app["name"])
        # Filter to actual MCP-related results
        mcp_relevant = [
            r for r in mcp_results
            if any(kw in r.get("title", "").lower() + r.get("snippet", "").lower()
                   for kw in ["mcp", "model context protocol", "mcp-server"])
        ]
        logs.append(f"[MCP] Found {len(mcp_relevant)} MCP-related results for {app['name']}")
    except Exception as e:
        logs.append(f"[MCP] Search failed: {e}")
        mcp_relevant = []
    
    return {
        **state,
        "mcp_results": mcp_relevant,
        "logs": logs,
        "step": "mcp_searched",
    }


async def build_result_node(state: ResearchState) -> ResearchState:
    """Node 5: Assemble final AppResearch result from extracted info."""
    app = state["app"]
    extracted = state.get("extracted_info", {})
    mcp_results = state.get("mcp_results", [])
    search_results = state.get("search_results", [])
    docs = state.get("doc_contents", [])
    logs = state.get("logs", [])
    errors = state.get("errors", [])
    
    logs.append(f"[BUILD] Assembling final result for {app['name']}")
    
    # Parse auth methods
    auth_raw = extracted.get("auth_methods", [])
    if isinstance(auth_raw, str):
        auth_raw = [auth_raw]
    auth_methods = []
    for a in auth_raw:
        try:
            auth_methods.append(AuthMethod(a))
        except ValueError:
            # Try to match by partial name
            a_lower = a.lower()
            if "oauth" in a_lower:
                auth_methods.append(AuthMethod.OAUTH2)
            elif "api key" in a_lower or "apikey" in a_lower:
                auth_methods.append(AuthMethod.API_KEY)
            elif "basic" in a_lower:
                auth_methods.append(AuthMethod.BASIC)
            elif "bearer" in a_lower or "token" in a_lower:
                auth_methods.append(AuthMethod.BEARER_TOKEN)
            elif "jwt" in a_lower:
                auth_methods.append(AuthMethod.JWT)
            else:
                auth_methods.append(AuthMethod.CUSTOM)
    
    if not auth_methods:
        auth_methods = [AuthMethod.UNKNOWN]
    
    # Parse enums with fallback
    def parse_enum(enum_cls, value, default):
        if not value:
            return default
        try:
            return enum_cls(value)
        except ValueError:
            # Try case-insensitive match
            for member in enum_cls:
                if member.value.lower() == str(value).lower():
                    return member
            return default
    
    # MCP: merge LLM findings with search results
    mcp_available = extracted.get("mcp_available", False) or len(mcp_results) > 0
    mcp_details = extracted.get("mcp_details", "")
    if mcp_results and not mcp_details:
        mcp_details = f"Found {len(mcp_results)} MCP-related results: {mcp_results[0].get('title', '')}"
    
    # Build evidence list
    evidence = []
    for r in search_results[:5]:
        evidence.append(ResearchEvidence(
            url=r.get("link", ""),
            title=r.get("title", ""),
            snippet=r.get("snippet", ""),
            source_type="search",
        ))
    for d in docs:
        evidence.append(ResearchEvidence(
            url=d.get("url", ""),
            title=d.get("title", ""),
            snippet=d.get("text", "")[:200],
            source_type="documentation",
        ))
    
    # Assemble the research object
    research = AppResearch(
        id=app["id"],
        name=app["name"],
        website=app["website"],
        category=app["category"],
        description=extracted.get("description", ""),
        auth_methods=auth_methods,
        access_model=parse_enum(AccessModel, extracted.get("access_model"), AccessModel.UNKNOWN),
        api_type=parse_enum(ApiType, extracted.get("api_type"), ApiType.UNKNOWN),
        api_breadth=parse_enum(ApiBreadth, extracted.get("api_breadth"), ApiBreadth.UNKNOWN),
        mcp_available=mcp_available,
        mcp_details=mcp_details,
        buildability=parse_enum(Buildability, extracted.get("buildability"), Buildability.UNKNOWN),
        main_blocker=extracted.get("main_blocker", ""),
        docs_url=extracted.get("docs_url", f"https://{app['website']}"),
        confidence_score=min(100, max(0, int(extracted.get("confidence", 50)))),
        verification_status=VerificationStatus.UNVERIFIED,
        evidence=evidence,
        notes=extracted.get("notes", ""),
        research_logs=logs,
        errors=errors,
        researched_at=datetime.utcnow().isoformat(),
    )
    
    logs.append(f"[BUILD] Completed: {app['name']} (confidence: {research.confidence_score}%)")
    
    return {
        **state,
        "research": research.model_dump(),
        "logs": logs,
        "step": "complete",
    }


def _extract_from_snippets(app: dict, search_results: list) -> dict:
    """Fallback extraction from search snippets when LLM is unavailable."""
    snippets = " ".join([r.get("snippet", "") for r in search_results[:5]]).lower()
    
    # Basic heuristic extraction
    auth = []
    if "oauth" in snippets:
        auth.append("OAuth2")
    if "api key" in snippets or "apikey" in snippets:
        auth.append("API Key")
    if "bearer" in snippets or "token" in snippets:
        auth.append("Bearer Token")
    if not auth:
        auth.append("Unknown")
    
    return {
        "description": search_results[0].get("snippet", "") if search_results else "",
        "auth_methods": auth,
        "access_model": "Unknown",
        "api_type": "REST" if "rest" in snippets or "api" in snippets else "Unknown",
        "api_breadth": "Unknown",
        "mcp_available": False,
        "mcp_details": "",
        "buildability": "Unknown",
        "main_blocker": "Requires deeper investigation",
        "docs_url": f"https://{app['website']}",
        "confidence": 20,
    }


# --- Build the Graph ---

def build_research_pipeline() -> StateGraph:
    """Build the LangGraph research pipeline."""
    
    workflow = StateGraph(ResearchState)
    
    # Add nodes
    workflow.add_node("search", search_node)
    workflow.add_node("fetch_docs", fetch_docs_node)
    workflow.add_node("extract_info", extract_info_node)
    workflow.add_node("mcp_search", mcp_search_node)
    workflow.add_node("build_result", build_result_node)
    
    # Define edges
    workflow.set_entry_point("search")
    workflow.add_edge("search", "fetch_docs")
    workflow.add_edge("fetch_docs", "extract_info")
    workflow.add_edge("extract_info", "mcp_search")
    workflow.add_edge("mcp_search", "build_result")
    workflow.add_edge("build_result", END)
    
    return workflow.compile()


async def research_single_app(app: AppInput, db: ResearchDatabase) -> AppResearch:
    """
    Run the full research pipeline for a single app.
    Uses cache if available.
    """
    # Check cache first
    cached = await db.get_research(app.id)
    if cached:
        logger.info(f"Using cached result for {app.name} (id={app.id})")
        return cached
    
    # Run the pipeline
    pipeline = build_research_pipeline()
    
    initial_state: ResearchState = {
        "app": app.model_dump(),
        "search_results": [],
        "doc_contents": [],
        "mcp_results": [],
        "extracted_info": {},
        "research": {},
        "logs": [],
        "errors": [],
        "step": "init",
    }
    
    result = await pipeline.ainvoke(initial_state)
    
    # Parse the result
    research = AppResearch.model_validate(result["research"])
    
    # Save to database
    await db.save_research(research)
    
    # Log pipeline execution
    for log_entry in result.get("logs", []):
        await db.log_pipeline(app.id, "pipeline", log_entry)
    
    return research


async def research_all_apps(
    apps: list[AppInput],
    db: ResearchDatabase,
    concurrency: int = 3,
    on_progress: callable = None,
) -> list[AppResearch]:
    """
    Run research pipeline for all apps with controlled concurrency.
    """
    results = []
    semaphore = asyncio.Semaphore(concurrency)
    
    async def process_app(app: AppInput, index: int):
        async with semaphore:
            try:
                logger.info(f"[{index+1}/{len(apps)}] Researching: {app.name}")
                result = await research_single_app(app, db)
                results.append(result)
                if on_progress:
                    on_progress(index + 1, len(apps), app.name, result)
            except Exception as e:
                logger.error(f"Failed to research {app.name}: {e}")
                # Create a minimal result for failed apps
                results.append(AppResearch(
                    id=app.id,
                    name=app.name,
                    website=app.website,
                    category=app.category,
                    errors=[str(e)],
                    confidence_score=0,
                    notes=f"Research failed: {e}",
                ))
    
    tasks = [process_app(app, i) for i, app in enumerate(apps)]
    await asyncio.gather(*tasks)
    
    # Sort by ID
    results.sort(key=lambda r: r.id)
    return results
