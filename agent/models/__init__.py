"""
AI Product Ops Research Agent - Pydantic Data Models

All structured data types used throughout the research pipeline.
"""
from __future__ import annotations
from enum import Enum
from typing import Any, Optional
from pydantic import BaseModel, Field
from datetime import datetime


# --- Enums ---

class AuthMethod(str, Enum):
    OAUTH2 = "OAuth2"
    API_KEY = "API Key"
    BASIC = "Basic Auth"
    BEARER_TOKEN = "Bearer Token"
    JWT = "JWT"
    CUSTOM = "Custom"
    NONE = "None"
    UNKNOWN = "Unknown"


class AccessModel(str, Enum):
    SELF_SERVE = "Self-Serve"
    FREEMIUM = "Freemium"
    FREE_TIER = "Free Tier"
    PAID = "Paid Only"
    GATED = "Gated"
    PARTNER = "Partner/Contact Sales"
    OPEN_SOURCE = "Open Source"
    UNKNOWN = "Unknown"


class ApiType(str, Enum):
    REST = "REST"
    GRAPHQL = "GraphQL"
    BOTH = "REST + GraphQL"
    GRPC = "gRPC"
    WEBSOCKET = "WebSocket"
    CLI = "CLI Only"
    SDK = "SDK Only"
    NONE = "No Public API"
    UNKNOWN = "Unknown"


class ApiBreadth(str, Enum):
    COMPREHENSIVE = "Comprehensive"
    BROAD = "Broad"
    MODERATE = "Moderate"
    LIMITED = "Limited"
    MINIMAL = "Minimal"
    NONE = "None"
    UNKNOWN = "Unknown"


class Buildability(str, Enum):
    READY = "Ready"
    FEASIBLE = "Feasible"
    CHALLENGING = "Challenging"
    BLOCKED = "Blocked"
    UNKNOWN = "Unknown"


class VerificationStatus(str, Enum):
    VERIFIED = "Verified"
    PARTIALLY_VERIFIED = "Partially Verified"
    UNVERIFIED = "Unverified"
    FAILED = "Failed"


# --- Core Models ---

class AppInput(BaseModel):
    """Input app from the assignment list."""
    id: int
    name: str
    website: str
    category: str
    hint: Optional[str] = None


class ResearchEvidence(BaseModel):
    """A piece of evidence supporting a research finding."""
    url: str
    title: str = ""
    snippet: str = ""
    source_type: str = "documentation"  # documentation, github, blog, registry


class AppResearch(BaseModel):
    """Complete research result for a single app."""
    # Identity
    id: int
    name: str
    website: str
    category: str

    # Research findings
    description: str = Field(default="", description="One-line description of what the app does")
    auth_methods: list[AuthMethod] = Field(default_factory=list, description="Authentication methods supported")
    access_model: AccessModel = Field(default=AccessModel.UNKNOWN, description="Self-serve vs gated access")
    api_type: ApiType = Field(default=ApiType.UNKNOWN, description="API type (REST/GraphQL/etc)")
    api_breadth: ApiBreadth = Field(default=ApiBreadth.UNKNOWN, description="How broad the API surface is")
    mcp_available: bool = Field(default=False, description="Whether MCP server exists")
    mcp_details: str = Field(default="", description="Details about MCP availability")
    buildability: Buildability = Field(default=Buildability.UNKNOWN, description="Can this be an agent toolkit today?")
    main_blocker: str = Field(default="", description="Primary blocker for buildability")
    docs_url: str = Field(default="", description="Developer documentation URL")

    # Quality metrics
    confidence_score: int = Field(default=0, ge=0, le=100, description="Agent confidence in findings (0-100)")
    verification_status: VerificationStatus = Field(default=VerificationStatus.UNVERIFIED)

    # Evidence trail
    evidence: list[ResearchEvidence] = Field(default_factory=list)
    notes: str = Field(default="", description="Additional notes or caveats")

    # Pipeline metadata
    research_logs: list[str] = Field(default_factory=list)
    errors: list[str] = Field(default_factory=list)
    retry_count: int = Field(default=0)
    researched_at: Optional[str] = None
    verified_at: Optional[str] = None


class VerificationResult(BaseModel):
    """Result of verifying a single app's research."""
    app_id: int
    app_name: str
    field_name: str
    agent_value: str
    verified_value: str
    is_correct: bool
    correction_note: str = ""
    verified_by: str = "automated"  # automated, browser, human
    verified_at: str = ""


class AccuracyReport(BaseModel):
    """Overall accuracy metrics."""
    sample_size: int
    total_fields_checked: int
    correct_fields: int
    initial_accuracy: float = Field(description="First pass accuracy %")
    post_auto_verification_accuracy: float = Field(description="After automated loops %")
    final_accuracy: float = Field(description="After human review %")
    field_accuracy: dict[str, float] = Field(default_factory=dict, description="Per-field accuracy")
    false_positives: list[VerificationResult] = Field(default_factory=list)
    false_negatives: list[VerificationResult] = Field(default_factory=list)
    corrections: list[VerificationResult] = Field(default_factory=list)
    methodology: str = ""


class PatternInsight(BaseModel):
    """A discovered pattern or insight."""
    id: str
    title: str
    description: str
    category: str  # observation, challenge, opportunity, recommendation
    priority: int = Field(default=0, ge=0, le=10)
    supporting_data: dict = Field(default_factory=dict)


class AnalyticsReport(BaseModel):
    """Complete analytics and pattern analysis."""
    generated_at: str = ""
    # Distributions
    auth_distribution: dict[str, int] = Field(default_factory=dict)
    access_distribution: dict[str, int] = Field(default_factory=dict)
    api_type_distribution: dict[str, int] = Field(default_factory=dict)
    buildability_distribution: dict[str, int] = Field(default_factory=dict)
    category_distribution: dict[str, int] = Field(default_factory=dict)
    # Cross-tabs
    category_auth_matrix: dict[str, dict[str, int]] = Field(default_factory=dict)
    category_access_matrix: dict[str, dict[str, int]] = Field(default_factory=dict)
    category_buildability_matrix: dict[str, dict[str, int]] = Field(default_factory=dict)
    # Rankings
    blocker_ranking: list[dict[str, Any]] = Field(default_factory=list)
    mcp_adoption_rate: float = 0.0
    mcp_by_category: dict[str, float] = Field(default_factory=dict)
    # Opportunities
    easy_wins: list[str] = Field(default_factory=list)
    needs_outreach: list[str] = Field(default_factory=list)
    # Insights
    insights: list[PatternInsight] = Field(default_factory=list)
    executive_summary: str = ""


# --- Pipeline State ---

class PipelineState(BaseModel):
    """State tracked throughout the LangGraph pipeline."""
    app: AppInput
    current_step: str = "init"
    research: Optional[AppResearch] = None
    raw_search_results: list[dict] = Field(default_factory=list)
    raw_page_contents: list[dict] = Field(default_factory=list)
    extracted_info: dict = Field(default_factory=dict)
    logs: list[str] = Field(default_factory=list)
    errors: list[str] = Field(default_factory=list)
    completed: bool = False
