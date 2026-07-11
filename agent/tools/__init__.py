"""
AI Research Agent - Web Search Tool
Searches the web using Serper API for finding developer documentation.
"""
import httpx
import json
import logging
from typing import Optional
from config import SERPER_API_KEY, RATE_LIMIT_DELAY
import asyncio

logger = logging.getLogger(__name__)


async def web_search(query: str, num_results: int = 10) -> list[dict]:
    """
    Search the web using Serper API.
    
    Returns list of results with: title, link, snippet
    """
    if not SERPER_API_KEY:
        logger.warning("No SERPER_API_KEY set. Using fallback search.")
        return _fallback_search(query)
    
    url = "https://google.serper.dev/search"
    headers = {
        "X-API-KEY": SERPER_API_KEY,
        "Content-Type": "application/json",
    }
    payload = {
        "q": query,
        "num": num_results,
    }
    
    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            response = await client.post(url, headers=headers, json=payload)
            response.raise_for_status()
            data = response.json()
        
        results = []
        for item in data.get("organic", []):
            results.append({
                "title": item.get("title", ""),
                "link": item.get("link", ""),
                "snippet": item.get("snippet", ""),
                "position": item.get("position", 0),
            })
        
        logger.info(f"Search '{query}' returned {len(results)} results")
        await asyncio.sleep(RATE_LIMIT_DELAY)
        return results
    
    except httpx.HTTPError as e:
        logger.error(f"Search failed for '{query}': {e}")
        return []


def _fallback_search(query: str) -> list[dict]:
    """Fallback when no search API is configured — returns constructed URLs."""
    parts = query.lower().split()
    return [{
        "title": f"Search result for: {query}",
        "link": f"https://www.google.com/search?q={'+'.join(parts)}",
        "snippet": "Fallback: No search API configured. Configure SERPER_API_KEY.",
        "position": 1,
    }]


async def search_developer_docs(app_name: str, website: str) -> list[dict]:
    """
    Targeted search for developer documentation of an app.
    Runs multiple focused queries.
    """
    queries = [
        f"{app_name} developer API documentation",
        f"{app_name} API authentication OAuth API key",
        f"site:{website} API reference",
        f"{app_name} REST API endpoints",
    ]
    
    all_results = []
    seen_urls = set()
    
    for query in queries:
        results = await web_search(query, num_results=5)
        for r in results:
            if r["link"] not in seen_urls:
                seen_urls.add(r["link"])
                all_results.append(r)
    
    return all_results


async def search_mcp_server(app_name: str) -> list[dict]:
    """Search for MCP (Model Context Protocol) servers for an app."""
    queries = [
        f"{app_name} MCP server model context protocol",
        f"{app_name} mcp-server npm github",
        f"site:github.com {app_name} mcp server",
    ]
    
    all_results = []
    seen_urls = set()
    
    for query in queries:
        results = await web_search(query, num_results=5)
        for r in results:
            if r["link"] not in seen_urls:
                seen_urls.add(r["link"])
                all_results.append(r)
    
    return all_results
