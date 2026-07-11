"""
AI Research Agent - Pattern Analytics Engine
Computes distributions, cross-tabs, rankings, and insights from research data.
"""
import json
import logging
from collections import Counter, defaultdict
from datetime import datetime
from models import (
    AppResearch, AnalyticsReport, PatternInsight,
    AuthMethod, AccessModel, ApiType, Buildability,
)

logger = logging.getLogger(__name__)


def compute_analytics(results: list[AppResearch]) -> AnalyticsReport:
    """Compute full analytics report from research results."""
    
    # --- Distributions ---
    auth_counter = Counter()
    for r in results:
        for auth in r.auth_methods:
            auth_counter[auth.value] += 1
    
    access_counter = Counter(r.access_model.value for r in results)
    api_counter = Counter(r.api_type.value for r in results)
    build_counter = Counter(r.buildability.value for r in results)
    category_counter = Counter(r.category for r in results)
    
    # --- Cross-tabs ---
    cat_auth = defaultdict(lambda: defaultdict(int))
    cat_access = defaultdict(lambda: defaultdict(int))
    cat_build = defaultdict(lambda: defaultdict(int))
    
    for r in results:
        for auth in r.auth_methods:
            cat_auth[r.category][auth.value] += 1
        cat_access[r.category][r.access_model.value] += 1
        cat_build[r.category][r.buildability.value] += 1
    
    # --- Blocker ranking ---
    blocker_counter = Counter()
    for r in results:
        if r.main_blocker and r.main_blocker.strip():
            # Normalize blocker text
            blocker = _normalize_blocker(r.main_blocker)
            blocker_counter[blocker] += 1
    
    blocker_ranking = [
        {"blocker": b, "count": c, "percentage": round(c / len(results) * 100, 1)}
        for b, c in blocker_counter.most_common(15)
    ]
    
    # --- MCP adoption ---
    mcp_count = sum(1 for r in results if r.mcp_available)
    mcp_rate = round(mcp_count / len(results) * 100, 1) if results else 0
    
    mcp_by_cat = {}
    for cat in category_counter:
        cat_apps = [r for r in results if r.category == cat]
        cat_mcp = sum(1 for r in cat_apps if r.mcp_available)
        mcp_by_cat[cat] = round(cat_mcp / len(cat_apps) * 100, 1) if cat_apps else 0
    
    # --- Opportunities ---
    easy_wins = [
        r.name for r in results
        if r.buildability in (Buildability.READY, Buildability.FEASIBLE)
        and r.access_model in (AccessModel.SELF_SERVE, AccessModel.FREEMIUM, AccessModel.FREE_TIER, AccessModel.OPEN_SOURCE)
        and r.api_type in (ApiType.REST, ApiType.BOTH, ApiType.GRAPHQL)
    ]
    
    needs_outreach = [
        r.name for r in results
        if r.access_model in (AccessModel.GATED, AccessModel.PARTNER)
        or r.buildability == Buildability.BLOCKED
    ]
    
    # --- Generate insights ---
    insights = _generate_insights(results, auth_counter, access_counter, build_counter, blocker_ranking, mcp_rate, easy_wins, needs_outreach)
    
    # --- Executive summary ---
    exec_summary = _generate_executive_summary(results, auth_counter, access_counter, mcp_rate, easy_wins, needs_outreach)
    
    return AnalyticsReport(
        generated_at=datetime.utcnow().isoformat(),
        auth_distribution=dict(auth_counter),
        access_distribution=dict(access_counter),
        api_type_distribution=dict(api_counter),
        buildability_distribution=dict(build_counter),
        category_distribution=dict(category_counter),
        category_auth_matrix={k: dict(v) for k, v in cat_auth.items()},
        category_access_matrix={k: dict(v) for k, v in cat_access.items()},
        category_buildability_matrix={k: dict(v) for k, v in cat_build.items()},
        blocker_ranking=blocker_ranking,
        mcp_adoption_rate=mcp_rate,
        mcp_by_category=mcp_by_cat,
        easy_wins=easy_wins,
        needs_outreach=needs_outreach,
        insights=insights,
        executive_summary=exec_summary,
    )


def _normalize_blocker(blocker: str) -> str:
    """Normalize blocker text for aggregation."""
    b = blocker.lower().strip()
    if "no public api" in b or "no api" in b:
        return "No Public API"
    if "gated" in b or "contact sales" in b or "partner" in b:
        return "Gated / Contact Sales Required"
    if "paid" in b or "pricing" in b or "subscription" in b:
        return "Paid Plan Required"
    if "limited" in b and "doc" in b:
        return "Limited Documentation"
    if "limited api" in b or "limited endpoint" in b:
        return "Limited API Surface"
    if "oauth" in b and ("complex" in b or "setup" in b):
        return "Complex OAuth Setup"
    if "rate limit" in b:
        return "Rate Limiting"
    if "deprecated" in b:
        return "Deprecated / Sunsetting"
    if "none" in b or not b:
        return "No Significant Blocker"
    return blocker.strip()[:60]


def _generate_insights(results, auth_counter, access_counter, build_counter, blocker_ranking, mcp_rate, easy_wins, needs_outreach) -> list[PatternInsight]:
    """Generate pattern insights from the data."""
    insights = []
    
    # Auth insight
    top_auth = auth_counter.most_common(1)[0] if auth_counter else ("Unknown", 0)
    insights.append(PatternInsight(
        id="auth_dominance",
        title=f"{top_auth[0]} Dominates Authentication",
        description=f"{top_auth[0]} is used by {top_auth[1]} of {len(results)} apps ({round(top_auth[1]/len(results)*100)}%), making it the most common auth pattern. This means Composio's OAuth2/API Key infrastructure covers the majority of the integration surface.",
        category="observation",
        priority=9,
        supporting_data={"method": top_auth[0], "count": top_auth[1], "total": len(results)},
    ))
    
    # Access insight
    self_serve_count = sum(v for k, v in access_counter.items() if k in ("Self-Serve", "Freemium", "Free Tier", "Open Source"))
    gated_count = sum(v for k, v in access_counter.items() if k in ("Gated", "Partner/Contact Sales", "Paid Only"))
    insights.append(PatternInsight(
        id="access_split",
        title=f"{round(self_serve_count/len(results)*100)}% of Apps Are Self-Serve Accessible",
        description=f"{self_serve_count} apps offer self-serve developer access vs {gated_count} that require sales/partner contact. The self-serve majority means automated integration building is viable for most of the set.",
        category="observation",
        priority=8,
        supporting_data={"self_serve": self_serve_count, "gated": gated_count},
    ))
    
    # Easy wins
    insights.append(PatternInsight(
        id="easy_wins",
        title=f"{len(easy_wins)} Apps Are Ready for Immediate Integration",
        description=f"These apps have self-serve access, documented REST/GraphQL APIs, and high buildability: {', '.join(easy_wins[:10])}{'...' if len(easy_wins) > 10 else ''}",
        category="opportunity",
        priority=10,
        supporting_data={"apps": easy_wins},
    ))
    
    # Needs outreach
    if needs_outreach:
        insights.append(PatternInsight(
            id="needs_outreach",
            title=f"{len(needs_outreach)} Apps Require Partner Outreach",
            description=f"These apps are gated behind sales/partnerships and need business development: {', '.join(needs_outreach[:10])}{'...' if len(needs_outreach) > 10 else ''}",
            category="challenge",
            priority=7,
            supporting_data={"apps": needs_outreach},
        ))
    
    # MCP adoption
    insights.append(PatternInsight(
        id="mcp_adoption",
        title=f"MCP Adoption Is Still Early at {mcp_rate}%",
        description=f"Only {mcp_rate}% of the 100 apps have existing MCP servers. This represents a massive opportunity for Composio to be the bridge — building MCP-compatible toolkits for apps that don't yet have them.",
        category="opportunity",
        priority=9,
        supporting_data={"rate": mcp_rate},
    ))
    
    # Top blocker
    if blocker_ranking:
        top_blocker = blocker_ranking[0]
        insights.append(PatternInsight(
            id="top_blocker",
            title=f"'{top_blocker['blocker']}' Is the #1 Integration Blocker",
            description=f"This blocker affects {top_blocker['count']} apps ({top_blocker['percentage']}%). Addressing this systematically could unlock a significant portion of the blocked integrations.",
            category="challenge",
            priority=8,
            supporting_data=top_blocker,
        ))
    
    # Buildability distribution
    ready_count = build_counter.get("Ready", 0) + build_counter.get("Feasible", 0)
    insights.append(PatternInsight(
        id="buildability_overview",
        title=f"{round(ready_count/len(results)*100)}% of Apps Are Buildable Today",
        description=f"{ready_count} out of {len(results)} apps are rated Ready or Feasible for agent toolkit development. The remaining apps face specific blockers that need targeted solutions.",
        category="observation",
        priority=8,
        supporting_data=dict(build_counter),
    ))
    
    # Sort by priority
    insights.sort(key=lambda i: i.priority, reverse=True)
    return insights


def _generate_executive_summary(results, auth_counter, access_counter, mcp_rate, easy_wins, needs_outreach) -> str:
    """Generate an executive summary paragraph."""
    top_auth = auth_counter.most_common(1)[0][0] if auth_counter else "Unknown"
    self_serve_pct = round(sum(v for k, v in access_counter.items() if k in ("Self-Serve", "Freemium", "Free Tier", "Open Source")) / len(results) * 100)
    
    return (
        f"Analysis of {len(results)} apps across 10 categories reveals that {top_auth} is the dominant "
        f"authentication method, {self_serve_pct}% of apps offer self-serve developer access, and MCP adoption "
        f"stands at {mcp_rate}%. {len(easy_wins)} apps are immediately ready for Composio integration, while "
        f"{len(needs_outreach)} require partner outreach. The data suggests focusing first on the self-serve "
        f"REST API apps to maximize coverage velocity, while building relationships for gated platforms in parallel."
    )


def export_analytics(report: AnalyticsReport, output_path: str):
    """Export analytics report to JSON."""
    with open(output_path, "w") as f:
        f.write(report.model_dump_json(indent=2))
    logger.info(f"Analytics report exported to {output_path}")
