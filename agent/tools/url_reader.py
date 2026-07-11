"""
AI Research Agent - URL Reader / Documentation Parser Tool
Fetches web pages and extracts readable content for LLM processing.
"""
import httpx
import logging
import asyncio
from bs4 import BeautifulSoup
from typing import Optional
from config import RATE_LIMIT_DELAY

logger = logging.getLogger(__name__)

# Common headers to mimic a browser
HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
}

# Elements to strip from pages
STRIP_TAGS = [
    "nav", "footer", "header", "aside", "script", "style", "noscript",
    "iframe", "svg", "form", "button",
]


async def fetch_url(url: str, timeout: float = 30.0) -> Optional[str]:
    """
    Fetch raw HTML content from a URL.
    Returns None on failure.
    """
    try:
        async with httpx.AsyncClient(
            timeout=timeout,
            follow_redirects=True,
            headers=HEADERS,
        ) as client:
            response = await client.get(url)
            response.raise_for_status()
            await asyncio.sleep(RATE_LIMIT_DELAY)
            return response.text
    except httpx.HTTPError as e:
        logger.warning(f"Failed to fetch {url}: {e}")
        return None
    except Exception as e:
        logger.error(f"Unexpected error fetching {url}: {e}")
        return None


def extract_text(html: str, max_length: int = 15000) -> str:
    """
    Extract main text content from HTML, stripping navigation, ads, etc.
    Truncates to max_length to fit LLM context.
    """
    soup = BeautifulSoup(html, "lxml")
    
    # Remove unwanted elements
    for tag in STRIP_TAGS:
        for el in soup.find_all(tag):
            el.decompose()
    
    # Try to find main content area
    main = soup.find("main") or soup.find("article") or soup.find(id="content") or soup.find(class_="content")
    
    if main:
        text = main.get_text(separator="\n", strip=True)
    else:
        text = soup.get_text(separator="\n", strip=True)
    
    # Clean up whitespace
    lines = [line.strip() for line in text.split("\n") if line.strip()]
    text = "\n".join(lines)
    
    if len(text) > max_length:
        text = text[:max_length] + "\n... [truncated]"
    
    return text


def extract_links(html: str, base_url: str) -> list[dict]:
    """Extract all links from a page with their text."""
    soup = BeautifulSoup(html, "lxml")
    links = []
    
    for a in soup.find_all("a", href=True):
        href = a["href"]
        # Resolve relative URLs
        if href.startswith("/"):
            from urllib.parse import urljoin
            href = urljoin(base_url, href)
        if href.startswith("http"):
            links.append({
                "url": href,
                "text": a.get_text(strip=True)[:200],
            })
    
    return links


async def read_documentation_page(url: str) -> dict:
    """
    Fetch and parse a documentation page.
    Returns structured content with text and metadata.
    """
    html = await fetch_url(url)
    
    if not html:
        return {
            "url": url,
            "success": False,
            "text": "",
            "title": "",
            "error": "Failed to fetch page",
        }
    
    soup = BeautifulSoup(html, "lxml")
    title = soup.title.string if soup.title else ""
    text = extract_text(html)
    
    return {
        "url": url,
        "success": True,
        "text": text,
        "title": title.strip() if title else "",
        "error": None,
    }


async def check_url_accessible(url: str) -> bool:
    """Quick check if a URL is accessible (HEAD request)."""
    try:
        async with httpx.AsyncClient(
            timeout=10.0,
            follow_redirects=True,
            headers=HEADERS,
        ) as client:
            response = await client.head(url)
            return response.status_code < 400
    except Exception:
        return False
