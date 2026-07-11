import { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  useReactTable,
  getCoreRowModel,
  getFilteredRowModel,
  getSortedRowModel,
  getPaginationRowModel,
  flexRender,
  createColumnHelper,
  type SortingState,
  type ColumnFiltersState,
  type VisibilityState,
} from '@tanstack/react-table';
import {
  PieChart, Pie, Cell, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, RadialBarChart, RadialBar, Treemap, Legend,
} from 'recharts';
import {
  Search, Download, FileJson, Copy, ExternalLink, ChevronDown, ChevronUp,
  Filter, Columns3, X, Check, ArrowUpDown, BarChart3, Table2, Brain,
  ShieldCheck, Lightbulb, BookOpen, Globe, Key, Lock, Unlock, Cpu,
  GitBranch, Layers, Zap, Target, AlertTriangle, TrendingUp, Eye, EyeOff,
  Bot, FileSearch, SquareTerminal, CheckCircle2, CircleDot, Workflow,
  Clock, Loader2,
} from 'lucide-react';
import {
  researchData as staticResearchData,
  computeAnalytics,
  defaultVerificationData,
  exportToCSV,
  exportToJSON,
  downloadFile,
  fetchResearchData,
  fetchAnalytics,
  fetchVerificationReport,
  fetchPipelineStatus,
  fetchResearchById,
  fetchPipelineLogs,
  runResearchSingle,
  runResearchAll,
  addAndResearchApp,
  runVerification,
  seedResearchData,
  connectLogStream,
  type LogEntry,
  type PipelineStatusData,
} from './data/research-data';
import type { AppResearch, Buildability, VerificationStatus } from './types';
import { CATEGORY_COLORS, BUILDABILITY_COLORS, AUTH_COLORS } from './types';

// --- Animated Counter Hook ---
function useAnimatedCounter(end: number, duration: number = 1500): { count: number; ref: React.RefCallback<HTMLDivElement> } {
  const [count, setCount] = useState(0);

  useEffect(() => {
    const startTime = performance.now();
    let rafId: number;
    const animate = (currentTime: number) => {
      const elapsed = currentTime - startTime;
      const progress = Math.min(elapsed / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      setCount(Math.round(end * eased));
      if (progress < 1) rafId = requestAnimationFrame(animate);
    };
    rafId = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(rafId);
  }, [end, duration]);

  const ref = useCallback((_node: HTMLDivElement | null) => {}, []);
  return { count, ref };
}

function StatCard({ icon: Icon, value, label, suffix = '', color }: {
  icon: React.ComponentType<any>;
  value: number;
  label: string;
  suffix?: string;
  color: string;
}) {
  const { count: animated, ref } = useAnimatedCounter(value);

  return (
    <motion.div
      ref={ref}
      className="glass-card stat-card"
      initial={{ opacity: 0, y: 20 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true }}
      transition={{ duration: 0.5 }}
      whileHover={{ scale: 1.02 }}
    >
      <div className="stat-icon" style={{ background: `${color}15`, color }}>
        <Icon size={20} />
      </div>
      <div className="stat-value">{animated}{suffix}</div>
      <div className="stat-label">{label}</div>
    </motion.div>
  );
}

// --- Badge Components ---
function BuildabilityBadge({ value }: { value: Buildability }) {
  const cls = value === 'Ready' ? 'badge-ready' : value === 'Feasible' ? 'badge-feasible' : value === 'Challenging' ? 'badge-challenging' : 'badge-blocked';
  return <span className={`badge ${cls}`}>{value}</span>;
}

function VerificationBadge({ value }: { value: VerificationStatus }) {
  const cls = value === 'Verified' ? 'badge-verified' : value === 'Partially Verified' ? 'badge-partial' : 'badge-unverified';
  return <span className={`badge ${cls}`}>{value}</span>;
}

function ConfidenceBar({ score }: { score: number }) {
  const color = score >= 80 ? '#10b981' : score >= 60 ? '#f59e0b' : '#ef4444';
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <div style={{ width: 60, height: 4, background: 'var(--bg-tertiary)', borderRadius: 4, overflow: 'hidden' }}>
        <div style={{ width: `${score}%`, height: '100%', background: color, borderRadius: 4, transition: 'width 0.5s ease' }} />
      </div>
      <span style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)', fontWeight: 500, fontVariantNumeric: 'tabular-nums' }}>{score}%</span>
    </div>
  );
}

// --- Toast ---
function Toast({ message, type, onClose }: { message: string; type: 'success' | 'error' | 'info'; onClose: () => void }) {
  useEffect(() => { const t = setTimeout(onClose, 3000); return () => clearTimeout(t); }, [onClose]);
  const iconMap = { success: Check, error: AlertTriangle, info: Eye };
  const Icon = iconMap[type];
  return (
    <motion.div className={`toast toast-${type}`} initial={{ opacity: 0, y: 20, x: 20 }} animate={{ opacity: 1, y: 0, x: 0 }} exit={{ opacity: 0, y: 20 }}>
      <Icon size={16} /> {message}
    </motion.div>
  );
}

// --- Enhanced App Detail Modal ---
function AppModal({ app, onClose }: { app: AppResearch; onClose: () => void }) {
  const [appLogs, setAppLogs] = useState<string[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(true);

  // Load full app data (with logs) from backend
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const fullApp = await fetchResearchById(app.id);
        if (!cancelled && fullApp.research_logs?.length) {
          setAppLogs(fullApp.research_logs);
        }
      } catch { /* backend may be offline, use what we have */ }
      if (!cancelled) setLoadingLogs(false);
    })();
    return () => { cancelled = true; };
  }, [app.id]);

  const sectionLabel = { fontSize: '0.75rem', color: 'var(--text-tertiary)', marginBottom: 6, textTransform: 'uppercase' as const, letterSpacing: '0.05em', fontWeight: 600 };

  return (
    <motion.div className="modal-overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
      <motion.div className="modal-content" initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.95, opacity: 0 }} onClick={e => e.stopPropagation()} style={{ padding: 32 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 24 }}>
          <div>
            <h3 style={{ fontSize: '1.5rem', marginBottom: 4 }}>{app.name}</h3>
            <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
              <span style={{ color: 'var(--text-tertiary)', fontSize: '0.875rem' }}>{app.category}</span>
              <VerificationBadge value={app.verification_status} />
              <ConfidenceBar score={app.confidence_score} />
            </div>
          </div>
          <button className="btn btn-ghost" onClick={onClose} style={{ padding: 8 }}><X size={18} /></button>
        </div>

        <p style={{ color: 'var(--text-secondary)', marginBottom: 24, lineHeight: 1.7 }}>{app.description}</p>

        {/* Core findings grid */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12, marginBottom: 24 }}>
          {[
            ['Authentication', app.auth_methods.join(', '), Key],
            ['Access Model', app.access_model, Unlock],
            ['API Type', app.api_type, Globe],
            ['API Breadth', app.api_breadth, Layers],
            ['MCP Available', app.mcp_available ? '✅ Yes' : '❌ No', Cpu],
            ['Confidence', `${app.confidence_score}%`, Target],
          ].map(([label, val, Icon]: any) => (
            <div key={label} style={{ padding: 12, background: 'var(--bg-tertiary)', borderRadius: 'var(--radius-md)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                <Icon size={12} style={{ color: 'var(--text-muted)' }} />
                <span style={sectionLabel}>{label}</span>
              </div>
              <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>{val}</div>
            </div>
          ))}
        </div>

        {/* Buildability */}
        <div style={{ marginBottom: 20, padding: 16, background: 'var(--bg-tertiary)', borderRadius: 'var(--radius-md)' }}>
          <div style={sectionLabel}>Buildability Assessment</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 8 }}>
            <BuildabilityBadge value={app.buildability} />
            {app.main_blocker && <span style={{ color: 'var(--accent-amber)', fontSize: '0.8rem' }}>⚠ {app.main_blocker}</span>}
          </div>
        </div>

        {/* MCP Details */}
        {app.mcp_details && (
          <div style={{ marginBottom: 20, padding: 16, background: 'var(--bg-tertiary)', borderRadius: 'var(--radius-md)' }}>
            <div style={sectionLabel}>MCP Details</div>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>{app.mcp_details}</p>
          </div>
        )}

        {/* Evidence Trail */}
        {app.evidence && app.evidence.length > 0 && (
          <div style={{ marginBottom: 20 }}>
            <div style={{ ...sectionLabel, marginBottom: 12 }}>Evidence Trail ({app.evidence.length} sources)</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {app.evidence.map((ev, i) => (
                <div key={i} style={{ padding: 12, background: 'var(--bg-tertiary)', borderRadius: 'var(--radius-sm)', borderLeft: `2px solid ${ev.source_type === 'documentation' ? 'var(--accent-indigo)' : 'var(--accent-emerald)'}` }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                    <span style={{ fontWeight: 600, fontSize: '0.8rem', color: 'var(--text-primary)' }}>{ev.title || 'Source'}</span>
                    <span className="badge" style={{ fontSize: '0.65rem', padding: '1px 6px' }}>{ev.source_type}</span>
                  </div>
                  {ev.snippet && <p style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)', lineHeight: 1.5, marginBottom: 4 }}>{ev.snippet.slice(0, 200)}{ev.snippet.length > 200 ? '...' : ''}</p>}
                  {ev.url && <a href={ev.url} target="_blank" rel="noopener noreferrer" style={{ fontSize: '0.7rem', color: 'var(--accent-indigo)', textDecoration: 'none' }}>{ev.url}</a>}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Timestamps */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 20 }}>
          {app.researched_at && (
            <div style={{ padding: 10, background: 'var(--bg-tertiary)', borderRadius: 'var(--radius-sm)', fontSize: '0.78rem' }}>
              <Clock size={12} style={{ marginRight: 6, verticalAlign: 'middle', color: 'var(--text-muted)' }} />
              <strong>Researched:</strong> {new Date(app.researched_at).toLocaleString()}
            </div>
          )}
          {app.verified_at && (
            <div style={{ padding: 10, background: 'var(--bg-tertiary)', borderRadius: 'var(--radius-sm)', fontSize: '0.78rem' }}>
              <ShieldCheck size={12} style={{ marginRight: 6, verticalAlign: 'middle', color: 'var(--text-muted)' }} />
              <strong>Verified:</strong> {new Date(app.verified_at).toLocaleString()}
            </div>
          )}
        </div>

        {/* Notes */}
        {app.notes && (
          <div style={{ marginBottom: 20, padding: 16, background: 'var(--bg-tertiary)', borderRadius: 'var(--radius-md)' }}>
            <div style={sectionLabel}>Agent Notes</div>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', lineHeight: 1.6 }}>{app.notes}</p>
          </div>
        )}

        {/* Raw Agent Logs */}
        <div style={{ marginBottom: 20 }}>
          <div style={{ ...sectionLabel, marginBottom: 8 }}>Raw Pipeline Logs</div>
          <div style={{
            maxHeight: 180, overflow: 'auto', fontFamily: 'var(--font-mono)', fontSize: '0.72rem',
            background: 'var(--bg-primary)', borderRadius: 'var(--radius-sm)', padding: 12,
            lineHeight: 1.6, border: '1px solid var(--border-primary)',
          }}>
            {loadingLogs ? (
              <span style={{ color: 'var(--text-muted)' }}>Loading pipeline logs...</span>
            ) : (appLogs.length > 0 || app.research_logs?.length) ? (
              (appLogs.length > 0 ? appLogs : app.research_logs || []).map((log: string, i: number) => (
                <div key={i} style={{ color: log.includes('ERROR') ? 'var(--accent-rose)' : 'var(--text-tertiary)' }}>{log}</div>
              ))
            ) : (
              <span style={{ color: 'var(--text-muted)', fontStyle: 'italic' }}>No pipeline logs available for this app.</span>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', gap: 12 }}>
          <a href={app.docs_url} target="_blank" rel="noopener noreferrer" className="btn btn-primary" style={{ flex: 1, justifyContent: 'center' }}>
            <ExternalLink size={14} /> View Documentation
          </a>
          <button className="btn btn-secondary" onClick={() => { navigator.clipboard.writeText(JSON.stringify(app, null, 2)); }} style={{ flex: 1, justifyContent: 'center' }}>
            <Copy size={14} /> Copy JSON
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}

// --- Accuracy Gauge ---
function AccuracyGauge({ value, label, size = 140 }: { value: number; label: string; size?: number }) {
  const radius = (size - 20) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (value / 100) * circumference;
  const color = value >= 90 ? '#10b981' : value >= 75 ? '#3b82f6' : value >= 60 ? '#f59e0b' : '#ef4444';

  return (
    <div className="accuracy-gauge" style={{ width: size, height: size }}>
      <svg width={size} height={size}>
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="var(--bg-tertiary)" strokeWidth="6" />
        <motion.circle
          cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={color} strokeWidth="6"
          strokeLinecap="round" strokeDasharray={circumference}
          initial={{ strokeDashoffset: circumference }}
          whileInView={{ strokeDashoffset: offset }}
          viewport={{ once: true }}
          transition={{ duration: 1.5, ease: 'easeOut' }}
        />
      </svg>
      <div style={{ position: 'absolute', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
        <span className="gauge-value" style={{ color }}>{value}%</span>
        <span style={{ fontSize: '0.7rem', color: 'var(--text-tertiary)', marginTop: 2 }}>{label}</span>
      </div>
    </div>
  );
}

// ==========================
// MAIN APP COMPONENT
// ==========================

export default function App() {
  // --- Live Data State ---
  const [researchData, setResearchData] = useState<AppResearch[]>(staticResearchData);
  const [verificationData, setVerificationData] = useState(defaultVerificationData);
  const [pipelineStatus, setPipelineStatus] = useState<PipelineStatusData>({
    running: false, state: 'Idle', operation: '', current_app: '', completed: 0, total: 0, step: '',
    current_node: '', previous_node: '', next_node: '', confidence_score: null, started_at: null, finished_at: null,
    log_count: 0, errors: [], verification_metrics: {},
  });
  const [liveLogs, setLiveLogs] = useState<LogEntry[]>([]);
  const [backendOnline, setBackendOnline] = useState(false);
  const [backendError, setBackendError] = useState('');
  const [analyticsData, setAnalyticsData] = useState<ReturnType<typeof computeAnalytics> | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [pausedStreaming, setPausedStreaming] = useState(false);
  const [actionState, setActionState] = useState<Record<string, 'idle' | 'loading' | 'success' | 'failure'>>({
    research: 'idle', researchAll: 'idle', add: 'idle', verify: 'idle', refresh: 'idle', seed: 'idle',
  });
  const [, setTick] = useState(0); // Force re-render for elapsed time

  // Refs for SSE stale-closure fix
  const prevRunningRef = useRef(false);
  const lastCompletedRef = useRef(0);
  const lastAnalyticsRefreshRef = useRef(0);
  const buttonResetTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  // Agent UI state
  const [researchInput, setResearchInput] = useState('');
  const [newAppName, setNewAppName] = useState('');
  const [newAppWebsite, setNewAppWebsite] = useState('');
  const [newAppCategory, setNewAppCategory] = useState('CRM and Sales');
  const [showAddForm, setShowAddForm] = useState(false);
  const logContainerRef = useRef<HTMLDivElement>(null);
  const shouldAutoScroll = useRef(true);

  const derivedAnalytics = useMemo(() => computeAnalytics(researchData), [researchData]);
  const analytics = analyticsData ?? derivedAnalytics;
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' | 'info' } | null>(null);
  const showToast = (message: string, type: 'success' | 'error' | 'info' = 'success') => setToast({ message, type });
  const [selectedApp, setSelectedApp] = useState<AppResearch | null>(null);
  const [activeSection, setActiveSection] = useState('hero');

  // Table state
  const [sorting, setSorting] = useState<SortingState>([]);
  const [globalFilter, setGlobalFilter] = useState('');
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({});
  const [showColumnToggle, setShowColumnToggle] = useState(false);
  const [showFilters, setShowFilters] = useState(false);

  // Category filter
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [buildabilityFilter, setBuildabilityFilter] = useState<string>('all');

  const filteredData = useMemo(() => {
    let d = researchData;
    if (categoryFilter !== 'all') d = d.filter(a => a.category === categoryFilter);
    if (buildabilityFilter !== 'all') d = d.filter(a => a.buildability === buildabilityFilter);
    return d;
  }, [researchData, categoryFilter, buildabilityFilter]);

  // --- Fetch data from API on mount ---
  const refreshData = useCallback(async () => {
    setRefreshing(true);
    setActionState(prev => ({ ...prev, refresh: 'loading' }));
    try {
      const [data, apiAnalytics, vReport, status] = await Promise.all([
        fetchResearchData(),
        fetchAnalytics(),
        fetchVerificationReport(),
        fetchPipelineStatus(),
      ]);
      setResearchData(data);
      setAnalyticsData(apiAnalytics);
      if (vReport && Object.keys(vReport).length > 0) {
        setVerificationData(prev => ({ ...prev, ...vReport }));
      }
      setPipelineStatus(status);
      setBackendOnline(true);
      setBackendError('');
      setActionState(prev => ({ ...prev, refresh: 'success' }));
    } catch (e: any) {
      setBackendOnline(false);
      setBackendError(e.message || 'Backend unavailable');
      setActionState(prev => ({ ...prev, refresh: 'failure' }));
      showToast(e.message || 'Failed to refresh backend data', 'error');
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { refreshData(); }, [refreshData]);

  // --- Continuous elapsed time update (1-second tick while pipeline is running) ---
  useEffect(() => {
    if (!pipelineStatus.running) return;
    const interval = setInterval(() => setTick(t => t + 1), 1000);
    return () => clearInterval(interval);
  }, [pipelineStatus.running]);

  // --- Auto-scroll logs after render ---
  useEffect(() => {
    if (shouldAutoScroll.current && logContainerRef.current) {
      logContainerRef.current.scrollTop = logContainerRef.current.scrollHeight;
    }
  }, [liveLogs]);

  // --- SSE Live Log Stream ---
  useEffect(() => {
    const cleanup = connectLogStream(
      (log: LogEntry) => {
        if (!pausedStreaming) {
          setLiveLogs(prev => [...prev.slice(-200), log]);
        }
      },
      (status: PipelineStatusData) => {
        setPipelineStatus(status);
        setBackendOnline(true);

        // Incremental research table update: when completed count increases, fetch latest data
        if (status.completed > lastCompletedRef.current && status.running) {
          lastCompletedRef.current = status.completed;
          // Fetch updated research table data (lightweight — just the list)
          fetchResearchData().then(data => {
            if (data.length > 0) setResearchData(data);
          }).catch(() => {});

          // Recompute analytics every 10 apps (not every single one)
          if (status.completed % 10 === 0 && status.completed > lastAnalyticsRefreshRef.current) {
            lastAnalyticsRefreshRef.current = status.completed;
            fetchAnalytics().then(a => { if (a) setAnalyticsData(a); }).catch(() => {});
          }
        }

        // When pipeline finishes, do a full refresh
        if (!status.running && prevRunningRef.current) {
          lastCompletedRef.current = 0;
          lastAnalyticsRefreshRef.current = 0;
          refreshData();
          showToast(status.state === 'Failed' ? 'Pipeline failed. Review backend errors.' : 'Pipeline completed and dashboard data refreshed.', status.state === 'Failed' ? 'error' : 'success');
        }
        prevRunningRef.current = status.running;
      },
    );
    return cleanup;
  }, [refreshData, pausedStreaming]);

  // --- Action Handlers ---
  const setButtonState = (key: string, state: 'idle' | 'loading' | 'success' | 'failure') => {
    setActionState(prev => ({ ...prev, [key]: state }));
    // Auto-reset success/failure back to idle after 3 seconds
    if (state === 'success' || state === 'failure') {
      if (buttonResetTimers.current[key]) clearTimeout(buttonResetTimers.current[key]);
      buttonResetTimers.current[key] = setTimeout(() => {
        setActionState(prev => prev[key] === state ? { ...prev, [key]: 'idle' } : prev);
      }, 3000);
    }
  };

  const handleRunSingle = async () => {
    const appName = researchInput.trim();
    if (!appName) {
      showToast('Enter an app name to research.', 'error');
      return;
    }
    if (pipelineStatus.running || actionState.research === 'loading') return;
    setButtonState('research', 'loading');
    try {
      const result = await runResearchSingle(appName);
      setButtonState('research', 'success');
      showToast(`Started research for ${result.app || appName}`, 'info');
      setResearchInput('');
    } catch (e: any) {
      setButtonState('research', 'failure');
      showToast(e.message || 'Failed to start research', 'error');
    }
  };

  const handleRunSingleFromTable = async (appName: string) => {
    if (pipelineStatus.running || !backendOnline) return;
    try {
      await runResearchSingle(appName);
      showToast(`Started research for ${appName}`, 'info');
    } catch (e: any) {
      showToast(e.message || `Failed to start research for ${appName}`, 'error');
    }
  };

  const handleRunAll = async () => {
    if (pipelineStatus.running || actionState.researchAll === 'loading') return;
    setButtonState('researchAll', 'loading');
    try {
      const result = await runResearchAll();
      setButtonState('researchAll', 'success');
      showToast(`Started research for ${result.total} apps`, 'info');
    } catch (e: any) {
      setButtonState('researchAll', 'failure');
      showToast(e.message || 'Failed to start research-all', 'error');
    }
  };

  const handleAddApp = async () => {
    const name = newAppName.trim();
    const website = newAppWebsite.trim();
    if (!name || !website || !newAppCategory.trim()) {
      showToast('Name, website, and category are required.', 'error');
      return;
    }
    const normalizedWebsite = website.replace(/^https?:\/\//, '').replace(/\/$/, '').toLowerCase();
    const duplicate = researchData.find(app =>
      app.name.toLowerCase() === name.toLowerCase() || app.website.replace(/^https?:\/\//, '').replace(/\/$/, '').toLowerCase() === normalizedWebsite
    );
    if (duplicate) {
      showToast(`${duplicate.name} already exists in the dataset.`, 'error');
      setButtonState('add', 'failure');
      return;
    }
    if (pipelineStatus.running || actionState.add === 'loading') return;
    setButtonState('add', 'loading');
    try {
      const result = await addAndResearchApp(name, website, newAppCategory);
      setButtonState('add', 'success');
      showToast(`Added and started research for ${result.app?.name || name}`, 'info');
      setNewAppName(''); setNewAppWebsite(''); setShowAddForm(false);
    } catch (e: any) {
      setButtonState('add', 'failure');
      showToast(e.message || 'Failed to add app', 'error');
    }
  };

  const handleVerify = async () => {
    if (pipelineStatus.running || actionState.verify === 'loading') return;
    setButtonState('verify', 'loading');
    try {
      await runVerification(20);
      setButtonState('verify', 'success');
      showToast('Verification started on 20-app sample', 'info');
    } catch (e: any) {
      setButtonState('verify', 'failure');
      showToast(e.message || 'Failed to start verification', 'error');
    }
  };


  // Table columns
  const columnHelper = createColumnHelper<AppResearch>();
  const columns = useMemo(() => [
    columnHelper.accessor('id', { header: '#', size: 50 }),
    columnHelper.accessor('name', {
      header: 'App',
      cell: info => (
        <button onClick={() => setSelectedApp(info.row.original)} style={{ background: 'none', border: 'none', color: 'var(--accent-indigo)', cursor: 'pointer', fontWeight: 600, fontSize: '0.875rem', fontFamily: 'var(--font-sans)' }}>
          {info.getValue()}
        </button>
      ),
      size: 160,
    }),
    columnHelper.accessor('category', {
      header: 'Category',
      cell: info => (
        <span style={{ color: CATEGORY_COLORS[info.getValue()] || '#888', fontSize: '0.8rem', fontWeight: 500 }}>
          {info.getValue().split(' ').slice(0, 3).join(' ')}
        </span>
      ),
      size: 180,
    }),
    columnHelper.accessor('auth_methods', {
      header: 'Auth',
      cell: info => <span style={{ fontSize: '0.8rem' }}>{info.getValue().join(', ')}</span>,
      sortingFn: (a, b) => a.original.auth_methods[0].localeCompare(b.original.auth_methods[0]),
    }),
    columnHelper.accessor('access_model', {
      header: 'Access',
      cell: info => {
        const v = info.getValue();
        const isOpen = ['Self-Serve', 'Freemium', 'Free Tier', 'Open Source'].includes(v);
        return (
          <span style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: '0.8rem', color: isOpen ? '#10b981' : '#f59e0b' }}>
            {isOpen ? <Unlock size={12} /> : <Lock size={12} />} {v}
          </span>
        );
      },
    }),
    columnHelper.accessor('api_type', { header: 'API', size: 120 }),
    columnHelper.accessor('api_breadth', { header: 'Breadth', size: 110 }),
    columnHelper.accessor('mcp_available', {
      header: 'MCP',
      cell: info => <span style={{ fontSize: '0.875rem' }}>{info.getValue() ? '✅' : '—'}</span>,
      size: 60,
    }),
    columnHelper.accessor('buildability', {
      header: 'Build',
      cell: info => <BuildabilityBadge value={info.getValue()} />,
      size: 110,
    }),
    columnHelper.accessor('confidence_score', {
      header: 'Conf.',
      cell: info => <ConfidenceBar score={info.getValue()} />,
      size: 120,
    }),
    columnHelper.accessor('verification_status', {
      header: 'Status',
      cell: info => <VerificationBadge value={info.getValue()} />,
      size: 130,
    }),
  ], [columnHelper]);

  const table = useReactTable({
    data: filteredData,
    columns,
    state: { sorting, globalFilter, columnFilters, columnVisibility },
    onSortingChange: setSorting,
    onGlobalFilterChange: setGlobalFilter,
    onColumnFiltersChange: setColumnFilters,
    onColumnVisibilityChange: setColumnVisibility,
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize: 25 } },
  });

  // Charts data
  const authChartData = useMemo(() =>
    Object.entries(analytics.auth_distribution).map(([name, value]) => ({ name, value, fill: AUTH_COLORS[name] || '#6b7280' })).sort((a, b) => b.value - a.value),
  [analytics]);

  const buildChartData = useMemo(() =>
    Object.entries(analytics.buildability_distribution).map(([name, value]) => ({ name, value, fill: BUILDABILITY_COLORS[name as Buildability] || '#6b7280' })),
  [analytics]);

  const apiChartData = useMemo(() =>
    Object.entries(analytics.api_type_distribution).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value),
  [analytics]);

  const accessChartData = useMemo(() =>
    Object.entries(analytics.access_distribution).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value),
  [analytics]);

  const blockerChartData = useMemo(() =>
    analytics.blocker_ranking.slice(0, 8).map(b => ({ name: b.blocker, count: b.count })),
  [analytics]);

  const mcpByCatData = useMemo(() =>
    Object.entries(analytics.mcp_by_category)
      .map(([name, value]) => ({ name: name.split(' ').slice(0, 2).join(' '), value, fill: CATEGORY_COLORS[name] || '#6b7280' }))
      .sort((a, b) => b.value - a.value),
  [analytics]);

  // Nav items
  const navItems = [
    { id: 'hero', label: 'Overview', icon: Globe },
    { id: 'executive', label: 'Executive Summary', icon: BarChart3 },
    { id: 'research', label: 'Research Table', icon: Table2 },
    { id: 'patterns', label: 'Pattern Analysis', icon: TrendingUp },
    { id: 'agent', label: 'AI Agent', icon: Brain },
    { id: 'verification', label: 'Verification', icon: ShieldCheck },
    { id: 'insights', label: 'Insights', icon: Lightbulb },
    { id: 'documentation', label: 'Documentation', icon: BookOpen },
  ];

  // Scroll spy
  useEffect(() => {
    const observer = new IntersectionObserver(
      entries => {
        for (const entry of entries) {
          if (entry.isIntersecting) setActiveSection(entry.target.id);
        }
      },
      { rootMargin: '-30% 0px -60% 0px' }
    );
    navItems.forEach(item => {
      const el = document.getElementById(item.id);
      if (el) observer.observe(el);
    });
    return () => observer.disconnect();
  }, []);

  const handleExportCSV = () => { downloadFile(exportToCSV(filteredData), 'composio_research.csv', 'text/csv'); showToast('CSV exported successfully'); };
  const handleExportJSON = () => { downloadFile(exportToJSON(filteredData), 'composio_research.json', 'application/json'); showToast('JSON exported successfully'); };
  const handleCopyRow = (app: AppResearch) => {
    navigator.clipboard.writeText(JSON.stringify(app, null, 2));
    showToast(`Copied ${app.name} data`);
  };

  // Summary stats
  const totalApps = researchData.length;
  const categories = new Set(researchData.map(a => a.category)).size;
  const selfServeCount = researchData.filter(a => ['Self-Serve', 'Freemium', 'Free Tier', 'Open Source'].includes(a.access_model)).length;
  const mcpCount = researchData.filter(a => a.mcp_available).length;
  const readyCount = researchData.filter(a => a.buildability === 'Ready' || a.buildability === 'Feasible').length;
  const avgConfidence = totalApps > 0 ? Math.round(researchData.reduce((s, a) => s + a.confidence_score, 0) / totalApps) : 0;

  const CATEGORY_OPTIONS = [
    'CRM and Sales', 'Support and Helpdesk', 'Communications and Messaging',
    'Marketing, Ads, Email and Social', 'Ecommerce', 'Data, SEO and Scraping',
    'Developer, Infra and Data Platforms', 'Productivity and Project Management',
    'Finance and Fintech', 'AI, Research and Media-native',
  ];

  const elapsedMs = pipelineStatus.started_at ? Date.now() - new Date(pipelineStatus.started_at).getTime() : 0;
  const averageMsPerApp = pipelineStatus.completed > 0 ? elapsedMs / pipelineStatus.completed : 0;
  const remainingApps = Math.max((pipelineStatus.total || 0) - pipelineStatus.completed, 0);
  const remainingMs = averageMsPerApp > 0 ? averageMsPerApp * remainingApps : 0;
  const progressPct = pipelineStatus.total > 0 ? Math.round((pipelineStatus.completed / pipelineStatus.total) * 100) : 0;
  const filledBlocks = Math.round(progressPct / 5);
  const progressBlocks = `${'\u2588'.repeat(filledBlocks)}${'\u2591'.repeat(20 - filledBlocks)}`;
  const formatDuration = (ms: number) => {
    if (!ms || ms < 0 || !Number.isFinite(ms)) return 'Pending';
    const totalSeconds = Math.floor(ms / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return minutes > 0 ? `${minutes}m ${seconds}s` : `${seconds}s`;
  };
  const downloadLogs = () => {
    const content = liveLogs.map(log => `[${new Date(log.timestamp).toLocaleTimeString()}] ${log.level} ${log.app_name ? `[${log.app_name}] ` : ''}${log.message}`).join('\n');
    downloadFile(content, `pipeline-logs-${new Date().toISOString().replace(/[:.]/g, '-')}.log`, 'text/plain');
  };

  // Button CSS class helper
  const btnStateClass = (key: string) => {
    const s = actionState[key];
    if (s === 'loading') return 'btn-loading';
    if (s === 'success') return 'btn-success';
    if (s === 'failure') return 'btn-failure';
    return '';
  };

  // Pipeline steps
  const pipelineSteps = [
    { icon: Layers, name: 'Input: 100 Apps', desc: 'Parse assignment list with categories, websites, and hints' },
    { icon: Search, name: 'Web Search Agent', desc: 'Search developer docs, API references, and authentication pages via Serper API' },
    { icon: FileSearch, name: 'Documentation Parser', desc: 'Fetch and extract structured content from developer portals using BeautifulSoup' },
    { icon: Key, name: 'Auth Analyzer', desc: 'LLM specialist identifies OAuth2, API key, Bearer token, and other auth methods' },
    { icon: Globe, name: 'MCP Detector', desc: 'Scan GitHub, npm, and MCP registries for Model Context Protocol servers' },
    { icon: Brain, name: 'LLM Reasoning', desc: 'Gemini 2.5 Flash extracts structured data: access model, API breadth, buildability' },
    { icon: Target, name: 'Confidence Scorer', desc: 'Self-evaluate finding reliability based on evidence quality and consistency' },
    { icon: ShieldCheck, name: 'Verification Loop', desc: 'Automated cross-check, browser verification via Playwright, human review sample' },
    { icon: BarChart3, name: 'Pattern Analysis', desc: 'Compute distributions, cross-tabs, blocker rankings, and opportunity mapping' },
    { icon: CheckCircle2, name: 'Structured Output', desc: 'Export validated JSON dataset with 12+ fields per app, ready for dashboard' },
  ];

  return (
    <div className="app-container">
      {/* Sidebar */}
      <aside className="sidebar">
        <div style={{ marginBottom: 32 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
            <div style={{ width: 32, height: 32, borderRadius: 'var(--radius-md)', background: 'var(--gradient-hero)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Cpu size={18} color="white" />
            </div>
            <div>
              <div style={{ fontWeight: 700, fontSize: '0.95rem', letterSpacing: '-0.02em' }}>Composio</div>
              <div style={{ fontSize: '0.7rem', color: 'var(--text-tertiary)' }}>AI Product Ops</div>
            </div>
          </div>
        </div>
        <nav style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          {navItems.map(item => (
            <a
              key={item.id}
              href={`#${item.id}`}
              style={{
                display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px',
                borderRadius: 'var(--radius-md)', fontSize: '0.85rem', fontWeight: 500,
                color: activeSection === item.id ? 'var(--text-primary)' : 'var(--text-tertiary)',
                background: activeSection === item.id ? 'var(--bg-glass-hover)' : 'transparent',
                textDecoration: 'none', transition: 'all var(--transition-fast)',
              }}
            >
              <item.icon size={16} />
              {item.label}
            </a>
          ))}
        </nav>
        <div style={{ marginTop: 'auto', paddingTop: 24, borderTop: '1px solid var(--border-primary)' }}>
          <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>
            Built with LangGraph, Gemini, React, and TypeScript. 100 apps researched, verified, and analyzed.
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="main-content">

        {/* === HERO === */}
        <section id="hero" className="section" style={{ paddingTop: 60, paddingBottom: 40 }}>
          <motion.div initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8 }}>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '6px 14px', borderRadius: 'var(--radius-full)', background: 'rgba(99, 102, 241, 0.1)', border: '1px solid rgba(99, 102, 241, 0.2)', marginBottom: 24, fontSize: '0.8rem', color: 'var(--accent-indigo)', fontWeight: 500 }}>
              <Bot size={14} /> AI Product Ops Research Platform
            </div>
            <h1 style={{ fontSize: '3.5rem', fontWeight: 900, letterSpacing: '-0.04em', lineHeight: 1.1, marginBottom: 16, maxWidth: 800 }}>
              <span style={{ background: 'var(--gradient-hero)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent', backgroundClip: 'text' }}>100 Apps Researched.</span>
              <br />Patterns Discovered.
            </h1>
            <p style={{ fontSize: '1.15rem', color: 'var(--text-secondary)', maxWidth: 650, lineHeight: 1.7, marginBottom: 32 }}>
              An AI-powered research pipeline that autonomously analyzed 100 SaaS applications for Composio integration feasibility - capturing auth methods, API surfaces, MCP availability, and buildability verdicts.
            </p>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
              <a href="#research" className="btn btn-primary" style={{ padding: '12px 24px' }}>
                <Table2 size={16} /> Explore Research Data
              </a>
              <a href="#patterns" className="btn btn-secondary" style={{ padding: '12px 24px' }}>
                <BarChart3 size={16} /> View Patterns
              </a>
              <a href="#agent" className="btn btn-secondary" style={{ padding: '12px 24px' }}>
                <Brain size={16} /> Agent Architecture
              </a>
            </div>
          </motion.div>
        </section>

        {/* === EXECUTIVE SUMMARY === */}
        <section id="executive" className="section" style={{ paddingTop: 20 }}>
          <div className="section-header">
            <h2 className="section-title">Executive Summary</h2>
            <p className="section-subtitle">{analytics.executive_summary}</p>
          </div>
          <div className="stats-grid">
            <StatCard icon={Globe} value={totalApps} label="Apps Researched" color="#6366f1" />
            <StatCard icon={Layers} value={categories} label="Categories" color="#a855f7" />
            <StatCard icon={Key} value={Object.keys(analytics.auth_distribution).length} label="Auth Methods Found" color="#3b82f6" />
            <StatCard icon={Unlock} value={selfServeCount} label="Self-Serve Apps" color="#10b981" />
            <StatCard icon={Cpu} value={mcpCount} label="MCP Available" color="#06b6d4" />
            <StatCard icon={Zap} value={readyCount} label="Ready / Feasible" color="#f59e0b" />
            <StatCard icon={Target} value={avgConfidence} suffix="%" label="Avg Confidence" color="#ec4899" />
            <StatCard icon={ShieldCheck} value={Math.round(verificationData.final_accuracy)} suffix="%" label="Verified Accuracy" color="#10b981" />
          </div>
        </section>

        {/* === RESEARCH TABLE === */}
        <section id="research" className="section">
          <div className="section-header">
            <h2 className="section-title">Research Dataset</h2>
            <p className="section-subtitle">Complete findings for all {totalApps} apps. Search, filter, sort, and export.</p>
          </div>

          {/* Table Controls */}
          <div className="glass-card" style={{ padding: 16, marginBottom: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <div style={{ position: 'relative', flex: '1 1 300px' }}>
                <Search size={16} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
                <input className="search-input" placeholder="Search apps, categories, auth methods..." value={globalFilter} onChange={e => setGlobalFilter(e.target.value)} />
              </div>
              <select className="btn btn-secondary" value={categoryFilter} onChange={e => setCategoryFilter(e.target.value)} style={{ fontSize: '0.8rem' }}>
                <option value="all">All Categories</option>
                {Object.keys(analytics.category_distribution).map(cat => <option key={cat} value={cat}>{cat}</option>)}
              </select>
              <select className="btn btn-secondary" value={buildabilityFilter} onChange={e => setBuildabilityFilter(e.target.value)} style={{ fontSize: '0.8rem' }}>
                <option value="all">All Buildability</option>
                <option value="Ready">Ready</option>
                <option value="Feasible">Feasible</option>
                <option value="Challenging">Challenging</option>
                <option value="Blocked">Blocked</option>
              </select>
              <button className="btn btn-secondary" onClick={() => setShowColumnToggle(!showColumnToggle)}>
                <Columns3 size={14} /> Columns
              </button>
              <button className="btn btn-secondary" onClick={handleExportCSV}><Download size={14} /> CSV</button>
              <button className="btn btn-secondary" onClick={handleExportJSON}><FileJson size={14} /> JSON</button>
            </div>

            {/* Column toggle */}
            <AnimatePresence>
              {showColumnToggle && (
                <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} style={{ overflow: 'hidden', marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--border-primary)' }}>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {table.getAllLeafColumns().map(col => (
                      <button key={col.id} className={`btn ${col.getIsVisible() ? 'btn-primary' : 'btn-ghost'}`} onClick={col.getToggleVisibilityHandler()} style={{ padding: '4px 10px', fontSize: '0.75rem' }}>
                        {col.getIsVisible() ? <Eye size={12} /> : <EyeOff size={12} />}
                        {typeof col.columnDef.header === 'string' ? col.columnDef.header : col.id}
                      </button>
                    ))}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Table */}
          <div className="glass-card" style={{ overflow: 'auto' }}>
            <table className="research-table">
              <thead>
                {table.getHeaderGroups().map(hg => (
                  <tr key={hg.id}>
                    {hg.headers.map(header => (
                      <th key={header.id} className={header.column.getIsSorted() ? 'sorted' : ''} onClick={header.column.getToggleSortingHandler()} style={{ width: header.getSize() }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                          {flexRender(header.column.columnDef.header, header.getContext())}
                          {header.column.getIsSorted() === 'asc' ? <ChevronUp size={12} /> : header.column.getIsSorted() === 'desc' ? <ChevronDown size={12} /> : <ArrowUpDown size={12} style={{ opacity: 0.3 }} />}
                        </div>
                      </th>
                    ))}
                    <th style={{ width: 70 }}></th>
                  </tr>
                ))}
              </thead>
              <tbody>
                {table.getRowModel().rows.map(row => (
                  <tr key={row.id}>
                    {row.getVisibleCells().map(cell => (
                      <td key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</td>
                    ))}
                    <td>
                      <div style={{ display: 'flex', gap: 2 }}>
                        <button
                          className="btn btn-ghost"
                          onClick={() => handleRunSingleFromTable(row.original.name)}
                          disabled={pipelineStatus.running || !backendOnline}
                          style={{ padding: 4, opacity: (pipelineStatus.running || !backendOnline) ? 0.3 : 1 }}
                          title={`Research ${row.original.name}`}
                        >
                          <Zap size={14} style={{ color: 'var(--accent-indigo)' }} />
                        </button>
                        <button className="btn btn-ghost" onClick={() => handleCopyRow(row.original)} style={{ padding: 4 }} title="Copy row data">
                          <Copy size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 16, color: 'var(--text-tertiary)', fontSize: '0.85rem' }}>
            <span>Showing {table.getRowModel().rows.length} of {filteredData.length} apps</span>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <button className="btn btn-ghost" onClick={() => table.previousPage()} disabled={!table.getCanPreviousPage()}>← Previous</button>
              <span>Page {table.getState().pagination.pageIndex + 1} of {table.getPageCount()}</span>
              <button className="btn btn-ghost" onClick={() => table.nextPage()} disabled={!table.getCanNextPage()}>Next →</button>
              <select className="btn btn-ghost" value={table.getState().pagination.pageSize} onChange={e => table.setPageSize(Number(e.target.value))} style={{ fontSize: '0.8rem' }}>
                {[10, 25, 50, 100].map(size => <option key={size} value={size}>{size} rows</option>)}
              </select>
            </div>
          </div>
        </section>

        {/* === PATTERN ANALYSIS === */}
        <section id="patterns" className="section">
          <div className="section-header">
            <h2 className="section-title">Pattern Analysis</h2>
            <p className="section-subtitle">Distributions, trends, and cross-category insights from the research data.</p>
          </div>

          <div className="charts-grid">
            {/* Auth Distribution */}
            <motion.div className="glass-card chart-container" initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }}>
              <h4 style={{ marginBottom: 4 }}>Authentication Distribution</h4>
              <p style={{ color: 'var(--text-tertiary)', fontSize: '0.8rem', marginBottom: 16 }}>Auth methods across all 100 apps</p>
              <ResponsiveContainer width="100%" height={280}>
                <PieChart>
                  <Pie data={authChartData} cx="50%" cy="50%" outerRadius={100} innerRadius={55} dataKey="value" paddingAngle={2} label={({ name, value }) => `${name} (${value})`} labelLine={false} style={{ fontSize: '0.7rem' }}>
                    {authChartData.map((entry, i) => <Cell key={i} fill={entry.fill} />)}
                  </Pie>
                  <Tooltip contentStyle={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-primary)', borderRadius: 8 }} />
                </PieChart>
              </ResponsiveContainer>
            </motion.div>

            {/* Buildability Distribution */}
            <motion.div className="glass-card chart-container" initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }}>
              <h4 style={{ marginBottom: 4 }}>Buildability Verdict</h4>
              <p style={{ color: 'var(--text-tertiary)', fontSize: '0.8rem', marginBottom: 16 }}>Can these apps become agent toolkits?</p>
              <ResponsiveContainer width="100%" height={280}>
                <PieChart>
                  <Pie data={buildChartData} cx="50%" cy="50%" outerRadius={100} innerRadius={55} dataKey="value" paddingAngle={2} label={({ name, value }) => `${name} (${value})`} labelLine={false} style={{ fontSize: '0.7rem' }}>
                    {buildChartData.map((entry, i) => <Cell key={i} fill={entry.fill} />)}
                  </Pie>
                  <Tooltip contentStyle={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-primary)', borderRadius: 8 }} />
                </PieChart>
              </ResponsiveContainer>
            </motion.div>

            {/* API Type */}
            <motion.div className="glass-card chart-container" initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }}>
              <h4 style={{ marginBottom: 4 }}>API Type Distribution</h4>
              <p style={{ color: 'var(--text-tertiary)', fontSize: '0.8rem', marginBottom: 16 }}>REST vs GraphQL vs Others</p>
              <ResponsiveContainer width="100%" height={280}>
                <BarChart data={apiChartData} layout="vertical" margin={{ left: 80 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border-primary)" />
                  <XAxis type="number" tick={{ fill: 'var(--text-tertiary)', fontSize: 12 }} />
                  <YAxis dataKey="name" type="category" tick={{ fill: 'var(--text-secondary)', fontSize: 11 }} width={80} />
                  <Tooltip contentStyle={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-primary)', borderRadius: 8 }} />
                  <Bar dataKey="value" fill="#6366f1" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </motion.div>

            {/* Access Model */}
            <motion.div className="glass-card chart-container" initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }}>
              <h4 style={{ marginBottom: 4 }}>Access Model</h4>
              <p style={{ color: 'var(--text-tertiary)', fontSize: '0.8rem', marginBottom: 16 }}>Self-serve vs gated access</p>
              <ResponsiveContainer width="100%" height={280}>
                <BarChart data={accessChartData} layout="vertical" margin={{ left: 100 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border-primary)" />
                  <XAxis type="number" tick={{ fill: 'var(--text-tertiary)', fontSize: 12 }} />
                  <YAxis dataKey="name" type="category" tick={{ fill: 'var(--text-secondary)', fontSize: 11 }} width={100} />
                  <Tooltip contentStyle={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-primary)', borderRadius: 8 }} />
                  <Bar dataKey="value" fill="#10b981" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </motion.div>

            {/* Blocker Ranking */}
            <motion.div className="glass-card chart-container" initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }}>
              <h4 style={{ marginBottom: 4 }}>Top Integration Blockers</h4>
              <p style={{ color: 'var(--text-tertiary)', fontSize: '0.8rem', marginBottom: 16 }}>Most common reasons preventing agent toolkit buildability</p>
              <ResponsiveContainer width="100%" height={280}>
                <BarChart data={blockerChartData} layout="vertical" margin={{ left: 130 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border-primary)" />
                  <XAxis type="number" tick={{ fill: 'var(--text-tertiary)', fontSize: 12 }} />
                  <YAxis dataKey="name" type="category" tick={{ fill: 'var(--text-secondary)', fontSize: 10 }} width={130} />
                  <Tooltip contentStyle={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-primary)', borderRadius: 8 }} />
                  <Bar dataKey="count" fill="#f43f5e" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </motion.div>

            {/* MCP Adoption by Category */}
            <motion.div className="glass-card chart-container" initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }}>
              <h4 style={{ marginBottom: 4 }}>MCP Adoption by Category</h4>
              <p style={{ color: 'var(--text-tertiary)', fontSize: '0.8rem', marginBottom: 16 }}>% of apps with existing MCP servers</p>
              <ResponsiveContainer width="100%" height={280}>
                <BarChart data={mcpByCatData} layout="vertical" margin={{ left: 80 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border-primary)" />
                  <XAxis type="number" tick={{ fill: 'var(--text-tertiary)', fontSize: 12 }} unit="%" />
                  <YAxis dataKey="name" type="category" tick={{ fill: 'var(--text-secondary)', fontSize: 11 }} width={80} />
                  <Tooltip contentStyle={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-primary)', borderRadius: 8 }} formatter={(value: number) => `${value}%`} />
                  <Bar dataKey="value" radius={[0, 4, 4, 0]}>
                    {mcpByCatData.map((entry, i) => <Cell key={i} fill={entry.fill} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </motion.div>
          </div>
        </section>

        {/* === AI AGENT === */}
        <section id="agent" className="section">
          <div className="section-header">
            <h2 className="section-title">AI Research Agent</h2>
            <p className="section-subtitle">
              Live research pipeline — search, parse, analyze, verify. Run research on any app and watch results stream in real-time.
              {backendOnline
                ? <span style={{ color: '#10b981', marginLeft: 8, fontSize: '0.8rem' }}>Backend Online</span>
                : <span style={{ color: '#ef4444', marginLeft: 8, fontSize: '0.8rem' }}>Backend Offline{backendError ? `: ${backendError}` : ''}</span>
              }
            </p>
          </div>

          {/* --- Run Research Controls --- */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 24, marginBottom: 32 }}>
            {/* Research Single App */}
            <div className="glass-card" style={{ padding: 24 }}>
              <h4 style={{ marginBottom: 16, display: 'flex', alignItems: 'center', gap: 8 }}>
                <Search size={18} style={{ color: 'var(--accent-indigo)' }} />
                Research an App
              </h4>
              <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
                <input
                  type="text"
                  value={researchInput}
                  onChange={e => setResearchInput(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && handleRunSingle()}
                  placeholder="e.g. Salesforce, GitHub, Stripe..."
                  disabled={pipelineStatus.running || !backendOnline}
                  style={{
                    flex: 1, padding: '10px 14px', borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--border-primary)', background: 'var(--bg-primary)',
                    color: 'var(--text-primary)', fontSize: '0.875rem', fontFamily: 'var(--font-sans)',
                    outline: 'none',
                  }}
                />
                <button
                  className={`btn ${btnStateClass('research')}`}
                  onClick={handleRunSingle}
                  disabled={pipelineStatus.running || !backendOnline || !researchInput.trim()}
                  style={{
                    background: 'var(--accent-indigo)', color: 'white', border: 'none',
                    padding: '10px 20px', cursor: 'pointer', fontWeight: 600,
                    opacity: (pipelineStatus.running || !backendOnline || !researchInput.trim()) ? 0.5 : 1,
                  }}
                >
                  {actionState.research === 'loading' ? <Loader2 size={14} style={{ marginRight: 4, animation: 'spin 1s linear infinite' }} /> : actionState.research === 'success' ? <Check size={14} style={{ marginRight: 4 }} /> : <Zap size={14} style={{ marginRight: 4 }} />}
                  {actionState.research === 'loading' ? 'Starting...' : actionState.research === 'success' ? 'Started!' : actionState.research === 'failure' ? 'Retry Research' : 'Research'}
                </button>
              </div>

              {/* Add New App */}
              <button
                className="btn btn-ghost"
                onClick={() => setShowAddForm(!showAddForm)}
                style={{ fontSize: '0.8rem', marginBottom: showAddForm ? 12 : 0 }}
              >
                {showAddForm ? '− Cancel' : '+ Add New App (not in list)'}
              </button>

              {showAddForm && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 8 }}
                >
                  <input
                    type="text" value={newAppName} onChange={e => setNewAppName(e.target.value)}
                    placeholder="App Name" disabled={pipelineStatus.running}
                    style={{
                      padding: '8px 12px', borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border-primary)', background: 'var(--bg-primary)',
                      color: 'var(--text-primary)', fontSize: '0.8rem', fontFamily: 'var(--font-sans)',
                    }}
                  />
                  <input
                    type="text" value={newAppWebsite} onChange={e => setNewAppWebsite(e.target.value)}
                    placeholder="Website (e.g. example.com/docs)" disabled={pipelineStatus.running}
                    style={{
                      padding: '8px 12px', borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border-primary)', background: 'var(--bg-primary)',
                      color: 'var(--text-primary)', fontSize: '0.8rem', fontFamily: 'var(--font-sans)',
                    }}
                  />
                  <select
                    value={newAppCategory} onChange={e => setNewAppCategory(e.target.value)}
                    style={{
                      padding: '8px 12px', borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border-primary)', background: 'var(--bg-primary)',
                      color: 'var(--text-primary)', fontSize: '0.8rem', fontFamily: 'var(--font-sans)',
                    }}
                  >
                    {CATEGORY_OPTIONS.map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                  <button
                    className={`btn ${btnStateClass('add')}`}
                    onClick={handleAddApp}
                    disabled={pipelineStatus.running || !newAppName.trim() || !newAppWebsite.trim()}
                    style={{
                      background: '#10b981', color: 'white', border: 'none',
                      padding: '8px 16px', cursor: 'pointer', fontWeight: 600, fontSize: '0.8rem',
                      opacity: (pipelineStatus.running || !newAppName.trim() || !newAppWebsite.trim()) ? 0.5 : 1,
                    }}
                  >
                    {actionState.add === 'loading' ? <><Loader2 size={12} style={{ marginRight: 4, animation: 'spin 1s linear infinite' }} /> Adding...</> : actionState.add === 'success' ? <><Check size={12} style={{ marginRight: 4 }} /> Added!</> : actionState.add === 'failure' ? 'Retry Add & Research' : 'Add & Research'}
                  </button>
                </motion.div>
              )}
            </div>

            {/* Bulk Actions + Status */}
            <div className="glass-card" style={{ padding: 24 }}>
              <h4 style={{ marginBottom: 16, display: 'flex', alignItems: 'center', gap: 8 }}>
                <Workflow size={18} style={{ color: '#a855f7' }} />
                Pipeline Controls
              </h4>
              <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
                <button
                  className={`btn ${btnStateClass('researchAll')}`}
                  onClick={handleRunAll}
                  disabled={pipelineStatus.running || !backendOnline}
                  style={{
                    background: '#a855f7', color: 'white', border: 'none',
                    padding: '10px 18px', cursor: 'pointer', fontWeight: 600, fontSize: '0.85rem',
                    opacity: (pipelineStatus.running || !backendOnline) ? 0.5 : 1,
                  }}
                >
                  {actionState.researchAll === 'loading' ? <Loader2 size={14} style={{ marginRight: 4, animation: 'spin 1s linear infinite' }} /> : <Layers size={14} style={{ marginRight: 4 }} />}
                  {actionState.researchAll === 'loading' ? 'Starting...' : actionState.researchAll === 'success' ? 'Started!' : 'Research All 100'}
                </button>
                <button
                  className={`btn ${btnStateClass('verify')}`}
                  onClick={handleVerify}
                  disabled={pipelineStatus.running || !backendOnline}
                  style={{
                    background: '#10b981', color: 'white', border: 'none',
                    padding: '10px 18px', cursor: 'pointer', fontWeight: 600, fontSize: '0.85rem',
                    opacity: (pipelineStatus.running || !backendOnline) ? 0.5 : 1,
                  }}
                >
                  {actionState.verify === 'loading' ? <Loader2 size={14} style={{ marginRight: 4, animation: 'spin 1s linear infinite' }} /> : <ShieldCheck size={14} style={{ marginRight: 4 }} />}
                  {actionState.verify === 'loading' ? 'Starting...' : actionState.verify === 'success' ? 'Started!' : 'Run Verification'}
                </button>
                <button
                  className="btn btn-ghost"
                  onClick={refreshData}
                  disabled={refreshing}
                  style={{ fontSize: '0.85rem', opacity: refreshing ? 0.5 : 1 }}
                >
                  {refreshing ? 'Refreshing...' : 'Refresh Data'}
                </button>
              </div>

              {/* Pipeline Status */}
              <motion.div
                initial={{ opacity: 0 }} animate={{ opacity: 1 }}
                style={{ padding: 16, background: 'var(--bg-tertiary)', borderRadius: 'var(--radius-md)', marginBottom: 12 }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                  <span style={{ fontSize: '0.85rem', fontWeight: 700, color: pipelineStatus.state === 'Failed' ? '#ef4444' : pipelineStatus.running ? 'var(--accent-indigo)' : 'var(--text-secondary)' }}>
                    {pipelineStatus.running && <span className="pipeline-pulse" style={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', background: '#10b981', marginRight: 8, animation: 'pulse 1.5s infinite' }} />}
                    Pipeline Status: {pipelineStatus.state}
                  </span>
                  <span style={{ fontSize: '0.8rem', color: 'var(--text-tertiary)', fontVariantNumeric: 'tabular-nums' }}>
                    {pipelineStatus.completed}/{pipelineStatus.total || 0}
                  </span>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10, marginBottom: 12, fontSize: '0.78rem' }}>
                  <div><strong>Current App:</strong> {pipelineStatus.current_app || 'None'}</div>
                  <div><strong>Current Step:</strong> {pipelineStatus.step || 'Idle'}</div>
                  <div><strong>Researched:</strong> {pipelineStatus.completed}</div>
                  <div><strong>Remaining:</strong> {remainingApps}</div>
                  <div><strong>Elapsed Time:</strong> {formatDuration(elapsedMs)}</div>
                  <div><strong>Estimated Time Remaining:</strong> {formatDuration(remainingMs)}</div>
                  <div><strong>Confidence:</strong> {pipelineStatus.confidence_score == null ? 'Pending' : `${pipelineStatus.confidence_score}%`}</div>
                  <div><strong>Mode:</strong> {pipelineStatus.operation || 'None'}</div>
                </div>

                <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: 8 }}>
                  {progressBlocks} {pipelineStatus.completed} / {pipelineStatus.total || 0} Apps
                </div>
                <div style={{ width: '100%', height: 6, background: 'var(--bg-primary)', borderRadius: 4, overflow: 'hidden', marginBottom: 12 }}>
                  <div style={{ height: '100%', width: `${progressPct}%`, borderRadius: 4, background: pipelineStatus.state === 'Failed' ? '#ef4444' : '#6366f1' }} />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8, fontSize: '0.75rem' }}>
                  <div style={{ padding: 8, background: 'var(--bg-primary)', borderRadius: 'var(--radius-sm)' }}><strong>Previous Node</strong><br />{pipelineStatus.previous_node || 'None'}</div>
                  <div style={{ padding: 8, background: 'var(--bg-primary)', borderRadius: 'var(--radius-sm)', color: 'var(--accent-indigo)' }}><strong>Current Node</strong><br />{pipelineStatus.current_node || 'None'}</div>
                  <div style={{ padding: 8, background: 'var(--bg-primary)', borderRadius: 'var(--radius-sm)' }}><strong>Next Node</strong><br />{pipelineStatus.next_node || 'None'}</div>
                </div>

                {pipelineStatus.operation === 'verification' && (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 8, marginTop: 12, fontSize: '0.75rem' }}>
                    <div>Apps Verified<br /><strong>{pipelineStatus.verification_metrics.apps_verified ?? 0}</strong></div>
                    <div>Accuracy Before<br /><strong>{pipelineStatus.verification_metrics.accuracy_before ?? 0}%</strong></div>
                    <div>Accuracy After<br /><strong>{pipelineStatus.verification_metrics.accuracy_after ?? 0}%</strong></div>
                    <div>Corrections<br /><strong>{pipelineStatus.verification_metrics.corrections ?? 0}</strong></div>
                    <div>False Positives<br /><strong>{pipelineStatus.verification_metrics.false_positives ?? 0}</strong></div>
                    <div>False Negatives<br /><strong>{pipelineStatus.verification_metrics.false_negatives ?? 0}</strong></div>
                    <div>Updated Confidence<br /><strong>{pipelineStatus.verification_metrics.updated_confidence ?? 0}%</strong></div>
                  </div>
                )}
              </motion.div>

              {pipelineStatus.errors.length > 0 && (
                <div style={{ marginTop: 8, padding: 12, background: 'rgba(239,68,68,0.08)', borderRadius: 'var(--radius-md)', fontSize: '0.75rem', color: '#ef4444' }}>
                  {pipelineStatus.errors.slice(-3).map((e, i) => <div key={i}>Error: {e}</div>)}
                </div>
              )}
            </div>
          </div>

          {/* --- Live Log Viewer --- */}
          <div className="glass-card" style={{ padding: 24, marginBottom: 32 }}>
            <h4 style={{ marginBottom: 12, display: 'flex', alignItems: 'center', gap: 8 }}>
              <SquareTerminal size={18} style={{ color: '#10b981' }} />
              Live Pipeline Logs
              {pipelineStatus.running && (
                <span style={{ fontSize: '0.7rem', padding: '2px 8px', borderRadius: 12, background: 'rgba(16,185,129,0.12)', color: '#10b981', fontWeight: 600 }}>
                  STREAMING
                </span>
              )}
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginLeft: 'auto' }}>{liveLogs.length} entries</span>
              <button className="btn btn-ghost" onClick={() => setLiveLogs([])} style={{ fontSize: '0.7rem', padding: '4px 8px' }}>Clear Logs</button>
              <button className="btn btn-ghost" onClick={() => setPausedStreaming(v => !v)} style={{ fontSize: '0.7rem', padding: '4px 8px' }}>{pausedStreaming ? 'Resume Streaming' : 'Pause Streaming'}</button>
              <button className="btn btn-ghost" onClick={downloadLogs} disabled={liveLogs.length === 0} style={{ fontSize: '0.7rem', padding: '4px 8px', opacity: liveLogs.length === 0 ? 0.5 : 1 }}>Download Logs</button>
            </h4>
            <div
              ref={logContainerRef}
              style={{
                height: 240, overflow: 'auto', fontFamily: 'var(--font-mono)', fontSize: '0.75rem',
                background: 'var(--bg-primary)', borderRadius: 'var(--radius-md)', padding: 16,
                lineHeight: 1.7, border: '1px solid var(--border-primary)',
              }}
            >
              {liveLogs.length === 0 && (
                <div style={{ color: 'var(--text-muted)', fontStyle: 'italic' }}>
                  {backendOnline
                    ? pausedStreaming ? 'Streaming display is paused. Resume to append new backend log events.' : 'No logs yet. Start a research pipeline to see live output here.'
                    : 'Start the backend server (python server.py) to enable live research.'}
                </div>
              )}
              {liveLogs.map((log, i) => (
                <div key={i} className={`log-entry log-entry-${log.level === 'ERROR' ? 'error' : log.level === 'WARN' ? 'warn' : 'info'}`}>
                  <span style={{ color: 'var(--text-muted)', marginRight: 8 }}>
                    [{new Date(log.timestamp).toLocaleTimeString()}]
                  </span>
                  <span style={{ marginRight: 8, fontWeight: 700, fontSize: '0.68rem' }}>{log.level}</span>
                  {log.app_name && (
                    <span style={{ color: 'var(--accent-indigo)', marginRight: 6 }}>[{log.app_name}]</span>
                  )}
                  {log.message}
                </div>
              ))}
            </div>
          </div>

          {/* --- Pipeline Architecture + Tech Stack (kept from original) --- */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 32 }}>
            {/* Pipeline Flow */}
            <div>
              <h4 style={{ marginBottom: 20, color: 'var(--text-secondary)' }}>Pipeline Architecture</h4>
              {pipelineSteps.map((step, i) => (
                <div key={i}>
                  <motion.div
                    className="pipeline-step"
                    initial={{ opacity: 0, x: -20 }}
                    whileInView={{ opacity: 1, x: 0 }}
                    viewport={{ once: true }}
                    transition={{ delay: i * 0.08 }}
                  >
                    <div style={{ width: 36, height: 36, borderRadius: 'var(--radius-md)', background: 'rgba(99, 102, 241, 0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      <step.icon size={18} style={{ color: 'var(--accent-indigo)' }} />
                    </div>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: '0.875rem', marginBottom: 2 }}>{step.name}</div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)', lineHeight: 1.4 }}>{step.desc}</div>
                    </div>
                  </motion.div>
                  {i < pipelineSteps.length - 1 && <div className="pipeline-connector" />}
                </div>
              ))}
            </div>

            {/* Tech Stack + Where Human Needed */}
            <div>
              <h4 style={{ marginBottom: 20, color: 'var(--text-secondary)' }}>Technology Stack</h4>
              <div className="glass-card" style={{ padding: 24, marginBottom: 24 }}>
                {[
                  ['LangGraph', 'Pipeline orchestration with state management and conditional edges'],
                  ['Gemini 2.5 Flash', 'LLM for information extraction, auth analysis, and buildability reasoning'],
                  ['Serper API', 'Web search for finding developer documentation pages'],
                  ['Playwright', 'Browser automation for JS-rendered pages and access model verification'],
                  ['BeautifulSoup', 'HTML parsing and content extraction from documentation pages'],
                  ['SQLite', 'Caching layer for search results, page content, and research state'],
                  ['Pydantic v2', 'Structured output validation with 12+ typed fields per app'],
                  ['FastAPI + SSE', 'REST API + Server-Sent Events for live log streaming'],
                  ['React + TypeScript', 'Dashboard with TanStack Table, Recharts, and Framer Motion'],
                ].map(([name, desc]) => (
                  <div key={name} style={{ display: 'flex', gap: 12, padding: '10px 0', borderBottom: '1px solid var(--border-primary)' }}>
                    <span style={{ fontWeight: 600, fontSize: '0.85rem', minWidth: 140, color: 'var(--accent-indigo)' }}>{name}</span>
                    <span style={{ fontSize: '0.8rem', color: 'var(--text-tertiary)' }}>{desc}</span>
                  </div>
                ))}
              </div>

              <h4 style={{ marginBottom: 16, color: 'var(--text-secondary)' }}>Where Humans Were Needed</h4>
              <div className="glass-card" style={{ padding: 24 }}>
                {[
                  ['🔍 Ambiguous APIs', 'Some apps (Pumble, Fanbasis, iPayX) have minimal public docs. Human judgment was needed to determine if an API truly exists or is just undocumented.'],
                  ['🔐 Gated Verification', 'For partner-gated apps (DealCloud, PitchBook, Gladly), confirming access requirements required reading enterprise landing pages.'],
                  ['🤔 Buildability Judgment', 'The "Feasible vs Challenging" line required human assessment of how much wrapper code would be needed.'],
                  ['✅ Sample Verification', '20-app sample was manually verified against official docs to measure agent accuracy.'],
                ].map(([title, desc]) => (
                  <div key={title} style={{ marginBottom: 16 }}>
                    <div style={{ fontWeight: 600, fontSize: '0.9rem', marginBottom: 4 }}>{title}</div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-tertiary)', lineHeight: 1.5 }}>{desc}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* === VERIFICATION === */}
        <section id="verification" className="section">
          <div className="section-header">
            <h2 className="section-title">Verification & Accuracy</h2>
            <p className="section-subtitle">How we verified the agent's findings and measured accuracy improvement across verification loops.</p>
          </div>

          {/* Accuracy Gauges */}
          <div style={{ display: 'flex', justifyContent: 'center', gap: 48, marginBottom: 48, flexWrap: 'wrap' }}>
            <div style={{ textAlign: 'center' }}>
              <AccuracyGauge value={verificationData.initial_accuracy} label="First Pass" size={150} />
              <div style={{ marginTop: 8, color: 'var(--text-tertiary)', fontSize: '0.8rem' }}>Initial Agent Output</div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', color: 'var(--text-muted)' }}>→</div>
            <div style={{ textAlign: 'center' }}>
              <AccuracyGauge value={verificationData.post_auto_verification_accuracy} label="Auto Verified" size={150} />
              <div style={{ marginTop: 8, color: 'var(--text-tertiary)', fontSize: '0.8rem' }}>After Automated Loops</div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', color: 'var(--text-muted)' }}>→</div>
            <div style={{ textAlign: 'center' }}>
              <AccuracyGauge value={verificationData.final_accuracy} label="Final" size={150} />
              <div style={{ marginTop: 8, color: 'var(--text-tertiary)', fontSize: '0.8rem' }}>After Human Review</div>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 24 }}>
            {/* Verification Pipeline */}
            <div className="glass-card" style={{ padding: 24 }}>
              <h4 style={{ marginBottom: 16 }}>Verification Pipeline</h4>
              {[
                { step: 'Automated Cross-Check', desc: 'URL accessibility, internal consistency, confidence calibration', icon: Bot },
                { step: 'Browser Verification', desc: 'Playwright visits 30 dev portals to confirm auth & access', icon: Globe },
                { step: 'Human Review', desc: '20-app stratified sample (2 per category) against official docs', icon: Eye },
                { step: 'Accuracy Computation', desc: 'Field-level accuracy, false positives/negatives, corrections', icon: BarChart3 },
              ].map((item, i) => (
                <div key={i}>
                  <div className="pipeline-step" style={{ marginBottom: 0 }}>
                    <div style={{ width: 32, height: 32, borderRadius: 'var(--radius-md)', background: 'rgba(16, 185, 129, 0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <item.icon size={16} style={{ color: '#10b981' }} />
                    </div>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: '0.85rem' }}>{item.step}</div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)' }}>{item.desc}</div>
                    </div>
                  </div>
                  {i < 3 && <div className="pipeline-connector" style={{ marginLeft: 14 }} />}
                </div>
              ))}
            </div>

            {/* Field Accuracy */}
            <div className="glass-card" style={{ padding: 24 }}>
              <h4 style={{ marginBottom: 16 }}>Per-Field Accuracy</h4>
              {Object.entries(verificationData.field_accuracy).map(([field, acc]) => (
                <div key={field} style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
                  <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', minWidth: 100, textTransform: 'capitalize' }}>{field.replace('_', ' ')}</span>
                  <div style={{ flex: 1, height: 6, background: 'var(--bg-tertiary)', borderRadius: 4, overflow: 'hidden' }}>
                    <motion.div
                      style={{ height: '100%', borderRadius: 4, background: acc >= 90 ? '#10b981' : acc >= 80 ? '#3b82f6' : '#f59e0b' }}
                      initial={{ width: 0 }}
                      whileInView={{ width: `${acc}%` }}
                      viewport={{ once: true }}
                      transition={{ duration: 1, ease: 'easeOut' }}
                    />
                  </div>
                  <span style={{ fontSize: '0.8rem', fontWeight: 600, color: acc >= 90 ? '#10b981' : acc >= 80 ? '#3b82f6' : '#f59e0b', minWidth: 40, textAlign: 'right' }}>{acc}%</span>
                </div>
              ))}

              <div style={{ marginTop: 24, padding: 16, background: 'var(--bg-tertiary)', borderRadius: 'var(--radius-md)' }}>
                <h5 style={{ fontSize: '0.85rem', marginBottom: 8, color: 'var(--accent-rose)' }}>Notable Corrections</h5>
                {verificationData.corrections.slice(0, 3).map((c, i) => (
                  <div key={i} style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)', marginBottom: 6, paddingLeft: 8, borderLeft: '2px solid var(--accent-rose)' }}>
                    <strong>{c.app_name}</strong>: {c.field_name} changed from "{c.agent_value}" → "{c.verified_value}"
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Methodology */}
          <div className="glass-card" style={{ padding: 24, marginTop: 24 }}>
            <h4 style={{ marginBottom: 8 }}>Verification Methodology</h4>
            <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', lineHeight: 1.7 }}>{verificationData.methodology}</p>
          </div>
        </section>

        {/* === INSIGHTS === */}
        <section id="insights" className="section">
          <div className="section-header">
            <h2 className="section-title">Key Insights & Recommendations</h2>
            <p className="section-subtitle">AI-generated observations, opportunities, and strategic recommendations from the research.</p>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(350px, 1fr))', gap: 16 }}>
            {analytics.insights.map((insight, i) => {
              const catColors = { observation: '#3b82f6', challenge: '#f59e0b', opportunity: '#10b981', recommendation: '#a855f7' };
              const catIcons = { observation: Eye, challenge: AlertTriangle, opportunity: Zap, recommendation: Target };
              const Icon = catIcons[insight.category] || Eye;
              const color = catColors[insight.category] || '#6b7280';

              return (
                <motion.div
                  key={insight.id}
                  className="glass-card"
                  style={{ padding: 24 }}
                  initial={{ opacity: 0, y: 20 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ delay: i * 0.05 }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                    <div style={{ width: 28, height: 28, borderRadius: 'var(--radius-sm)', background: `${color}15`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <Icon size={14} style={{ color }} />
                    </div>
                    <span className="badge" style={{ background: `${color}12`, color, borderColor: `${color}30`, textTransform: 'capitalize' }}>{insight.category}</span>
                  </div>
                  <h4 style={{ fontSize: '1rem', marginBottom: 8, lineHeight: 1.3 }}>{insight.title}</h4>
                  <p style={{ fontSize: '0.8rem', color: 'var(--text-tertiary)', lineHeight: 1.6 }}>{insight.description}</p>
                </motion.div>
              );
            })}
          </div>
        </section>

        {/* === DOCUMENTATION === */}
        <section id="documentation" className="section">
          <div className="section-header">
            <h2 className="section-title">Documentation</h2>
            <p className="section-subtitle">Architecture, tech stack, design decisions, and how to reproduce.</p>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 24 }}>
            <div className="glass-card" style={{ padding: 24 }}>
              <h4 style={{ marginBottom: 16, color: 'var(--accent-indigo)' }}>🏗️ Architecture</h4>
              <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', lineHeight: 1.8 }}>
                <p>The platform consists of three components:</p>
                <p style={{ marginTop: 8 }}><strong>1. Research Agent (Python)</strong> — A LangGraph-orchestrated pipeline with specialized sub-agents for web search, documentation parsing, auth analysis, MCP detection, and buildability assessment. Uses Gemini 2.5 Flash for LLM reasoning and SQLite for caching.</p>
                <p style={{ marginTop: 8 }}><strong>2. FastAPI Backend (server.py)</strong> — REST API + SSE (Server-Sent Events) server that exposes the pipeline as live endpoints. Supports researching individual apps, bulk research, verification, and real-time log streaming.</p>
                <p style={{ marginTop: 8 }}><strong>3. Dashboard (React/TypeScript)</strong> — A Vite-powered SPA that connects to the backend via API and SSE. Uses TanStack Table for the interactive data grid, Recharts for analytics visualization, and Framer Motion for animations. Falls back to static JSON if backend is offline.</p>
              </div>
            </div>

            <div className="glass-card" style={{ padding: 24 }}>
              <h4 style={{ marginBottom: 16, color: 'var(--accent-emerald)' }}>🔧 How to Run</h4>
              <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.8rem', lineHeight: 2, color: 'var(--text-secondary)' }}>
                <div style={{ background: 'var(--bg-primary)', padding: 16, borderRadius: 'var(--radius-md)', marginBottom: 12 }}>
                  <div style={{ color: 'var(--text-muted)' }}># 1. Install & configure the agent</div>
                  <div>cd agent</div>
                  <div>pip install -r requirements.txt</div>
                  <div>cp .env.example .env</div>
                  <div style={{ color: 'var(--text-muted)' }}># Edit .env with your API keys</div>
                  <div style={{ marginTop: 8, color: 'var(--text-muted)' }}># 2. Start the backend API server</div>
                  <div>python server.py</div>
                  <div style={{ color: 'var(--text-muted)' }}># → http://localhost:8000/docs</div>
                  <div style={{ marginTop: 8, color: 'var(--text-muted)' }}># 3. Launch dashboard (new terminal)</div>
                  <div>cd ../dashboard</div>
                  <div>npm install</div>
                  <div>npm run dev</div>
                  <div style={{ marginTop: 8, color: 'var(--text-muted)' }}># 4. Use the dashboard to trigger research!</div>
                  <div style={{ color: 'var(--text-muted)' }}># Or use CLI: python main.py research --all</div>
                </div>
              </div>
            </div>

            <div className="glass-card" style={{ padding: 24 }}>
              <h4 style={{ marginBottom: 16, color: 'var(--accent-amber)' }}>⚠️ Limitations</h4>
              <ul style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', lineHeight: 1.8, paddingLeft: 16 }}>
                <li>Some apps have rapidly changing APIs — data reflects research date</li>
                <li>MCP ecosystem evolves weekly — new servers may exist beyond what was found</li>
                <li>Gated apps (Paygent, iPayX) have low confidence due to limited public docs</li>
                <li>Buildability assessment is subjective — "Feasible" vs "Challenging" varies by team</li>
                <li>Free tier availability changes — some apps may alter pricing since research</li>
              </ul>
            </div>

            <div className="glass-card" style={{ padding: 24 }}>
              <h4 style={{ marginBottom: 16, color: 'var(--accent-purple)' }}>🚀 Future Improvements</h4>
              <ul style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', lineHeight: 1.8, paddingLeft: 16 }}>
                <li>Real-time re-verification cron job to keep data fresh</li>
                <li>Composio SDK integration to auto-build toolkits for Ready apps</li>
                <li>Interactive buildability simulator with effort estimation</li>
                <li>Community contribution system for crowd-verified accuracy</li>
                <li>Auto-generated integration starter templates per app</li>
                <li>Webhook-based monitoring for API documentation changes</li>
              </ul>
            </div>
          </div>
        </section>

        {/* Footer */}
        <footer style={{ padding: '40px 0', borderTop: '1px solid var(--border-primary)', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.8rem' }}>
          <p>Built for Composio AI Product Ops Intern Assignment</p>
          <p style={{ marginTop: 4 }}>Powered by LangGraph • Gemini • React • TypeScript • TanStack Table • Recharts • Framer Motion</p>
        </footer>
      </main>

      {/* Modals & Toasts */}
      <AnimatePresence>
        {selectedApp && <AppModal app={selectedApp} onClose={() => setSelectedApp(null)} />}
      </AnimatePresence>
      <AnimatePresence>
        {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
      </AnimatePresence>
    </div>
  );
}
