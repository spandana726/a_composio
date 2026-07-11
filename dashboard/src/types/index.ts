/**
 * TypeScript types for the AI Product Ops Research Platform
 */

// --- Enums ---

export type AuthMethod = 'OAuth2' | 'API Key' | 'Basic Auth' | 'Bearer Token' | 'JWT' | 'Custom' | 'None' | 'Unknown';

export type AccessModel = 'Self-Serve' | 'Freemium' | 'Free Tier' | 'Paid Only' | 'Gated' | 'Partner/Contact Sales' | 'Open Source' | 'Unknown';

export type ApiType = 'REST' | 'GraphQL' | 'REST + GraphQL' | 'gRPC' | 'WebSocket' | 'CLI Only' | 'SDK Only' | 'No Public API' | 'Unknown';

export type ApiBreadth = 'Comprehensive' | 'Broad' | 'Moderate' | 'Limited' | 'Minimal' | 'None' | 'Unknown';

export type Buildability = 'Ready' | 'Feasible' | 'Challenging' | 'Blocked' | 'Unknown';

export type VerificationStatus = 'Verified' | 'Partially Verified' | 'Unverified' | 'Failed';

// --- Core Types ---

export interface ResearchEvidence {
  url: string;
  title: string;
  snippet: string;
  source_type: string;
}

export interface AppResearch {
  id: number;
  name: string;
  website: string;
  category: string;
  description: string;
  auth_methods: AuthMethod[];
  access_model: AccessModel;
  api_type: ApiType;
  api_breadth: ApiBreadth;
  mcp_available: boolean;
  mcp_details: string;
  buildability: Buildability;
  main_blocker: string;
  docs_url: string;
  confidence_score: number;
  verification_status: VerificationStatus;
  evidence: ResearchEvidence[];
  notes: string;
  // Pipeline metadata (optional — present when loaded from backend)
  research_logs?: string[];
  errors?: string[];
  researched_at?: string;
  verified_at?: string;
}

export interface VerificationResult {
  app_id: number;
  app_name: string;
  field_name: string;
  agent_value: string;
  verified_value: string;
  is_correct: boolean;
  correction_note: string;
  verified_by: string;
}

export interface AccuracyReport {
  sample_size: number;
  total_fields_checked: number;
  correct_fields: number;
  initial_accuracy: number;
  post_auto_verification_accuracy: number;
  final_accuracy: number;
  field_accuracy: Record<string, number>;
  false_positives: VerificationResult[];
  false_negatives: VerificationResult[];
  corrections: VerificationResult[];
  methodology: string;
}

export interface PatternInsight {
  id: string;
  title: string;
  description: string;
  category: 'observation' | 'challenge' | 'opportunity' | 'recommendation';
  priority: number;
  supporting_data: Record<string, unknown>;
}

export interface AnalyticsData {
  auth_distribution: Record<string, number>;
  access_distribution: Record<string, number>;
  api_type_distribution: Record<string, number>;
  buildability_distribution: Record<string, number>;
  category_distribution: Record<string, number>;
  category_auth_matrix: Record<string, Record<string, number>>;
  category_access_matrix: Record<string, Record<string, number>>;
  category_buildability_matrix: Record<string, Record<string, number>>;
  blocker_ranking: Array<{ blocker: string; count: number; percentage: number }>;
  mcp_adoption_rate: number;
  mcp_by_category: Record<string, number>;
  easy_wins: string[];
  needs_outreach: string[];
  insights: PatternInsight[];
  executive_summary: string;
}

// --- Pipeline Types ---

export interface PipelineStep {
  id: string;
  name: string;
  icon: string;
  description: string;
  status: 'pending' | 'running' | 'completed' | 'error';
}

export interface AgentLog {
  timestamp: string;
  level: 'INFO' | 'WARN' | 'ERROR' | 'DEBUG';
  step: string;
  message: string;
  app_name?: string;
}

// --- UI Types ---

export type SectionId = 
  | 'hero'
  | 'executive'
  | 'research'
  | 'patterns'
  | 'agent'
  | 'verification'
  | 'insights'
  | 'documentation';

export interface NavItem {
  id: SectionId;
  label: string;
  icon: string;
}

export type ColorScheme = {
  bg: string;
  text: string;
  border: string;
  accent: string;
};

// --- Category Colors ---

export const CATEGORY_COLORS: Record<string, string> = {
  'CRM and Sales': '#6366f1',
  'Support and Helpdesk': '#8b5cf6',
  'Communications and Messaging': '#a855f7',
  'Marketing, Ads, Email and Social': '#ec4899',
  'Ecommerce': '#f43f5e',
  'Data, SEO and Scraping': '#f97316',
  'Developer, Infra and Data Platforms': '#10b981',
  'Productivity and Project Management': '#06b6d4',
  'Finance and Fintech': '#3b82f6',
  'AI, Research and Media-native': '#8b5cf6',
};

export const BUILDABILITY_COLORS: Record<Buildability, string> = {
  Ready: '#10b981',
  Feasible: '#3b82f6',
  Challenging: '#f59e0b',
  Blocked: '#ef4444',
  Unknown: '#6b7280',
};

export const AUTH_COLORS: Record<string, string> = {
  OAuth2: '#6366f1',
  'API Key': '#10b981',
  'Basic Auth': '#f59e0b',
  'Bearer Token': '#3b82f6',
  JWT: '#8b5cf6',
  Custom: '#ec4899',
  None: '#6b7280',
  Unknown: '#9ca3af',
};
