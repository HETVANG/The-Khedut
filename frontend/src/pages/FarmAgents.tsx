import React, { useState, useEffect, useRef } from 'react';
import { api, extractApiError } from '../services/api';
import { useTranslation } from 'react-i18next';
import {
  Brain,
  ShieldAlert,
  Droplets,
  TrendingUp,
  Activity,
  CheckCircle2,
  XCircle,
  Clock,
  Settings,
  RefreshCw,
  Play,
  RotateCcw,
  Ban,
  AlertTriangle,
  Sparkles,
  Bot,
  Layers,
  FileText,
  ChevronLeft,
  ChevronRight,
  Loader2
} from 'lucide-react';

interface AgentStatusItem {
  id: string;
  name: string;
  description: string;
  purpose?: string;
  capabilities?: string[];
  requiredDataSources?: string[];
  status: 'ACTIVE' | 'LIMITED_DATA' | 'UNAVAILABLE' | string;
  available?: boolean;
  missingInputs?: string[];
  contextSummary?: string;
  lastExecution?: {
    activityId?: string;
    taskId?: string | null;
    status: string;
    eventType: string;
    observation: string;
    timestamp: string;
  } | null;
}

interface AgentActivityItem {
  _id: string;
  agentId?: string;
  agentType: string;
  taskId?: string | null;
  eventType: string;
  observation: string;
  reasoningSummary: string;
  action?: {
    toolName?: string;
    summary?: string;
  };
  status: 'OBSERVED' | 'ANALYZING' | 'PLANNED' | 'WAITING_APPROVAL' | 'EXECUTED' | 'REJECTED' | 'FAILED' | 'VERIFIED' | 'CANCELLED';
  approvalRequired: boolean;
  approvedBy?: string;
  errorMessage?: string | null;
  executionDurationMs?: number | null;
  createdAt: string;
}

interface AgentTaskItem {
  _id: string;
  title: string;
  reason: string;
  priority: 'high' | 'medium' | 'low';
  dueDate: string;
  status: string;
  progress?: number;
  approvalRequired: boolean;
  approvedBy?: string | null;
  agentType?: string;
  explanation?: string;
  executionSummary?: string | null;
  failureReason?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
  retryCount?: number;
}

interface AgentPolicyData {
  autoAlertsEnabled: boolean;
  autoRemindersEnabled: boolean;
  autoTaskCreationEnabled: boolean;
  expertConsultationPolicy: 'ALWAYS_ASK' | 'AUTO_RECOMMEND';
  externalActionsEnabled: boolean;
}

const AUDIT_PAGE_SIZE = 10;

export const FarmAgents: React.FC = () => {
  const { t } = useTranslation();

  const [activeTab, setActiveTab] = useState<'insights' | 'activities' | 'policies'>('insights');
  const [agents, setAgents] = useState<AgentStatusItem[]>([]);
  const [activities, setActivities] = useState<AgentActivityItem[]>([]);
  const [activityPage, setActivityPage] = useState(1);
  const [activityTotalPages, setActivityTotalPages] = useState(1);
  const [activityTotal, setActivityTotal] = useState(0);
  const [activityAgentFilter, setActivityAgentFilter] = useState('');

  const [pendingApprovals, setPendingApprovals] = useState<AgentTaskItem[]>([]);
  const [activeTasks, setActiveTasks] = useState<AgentTaskItem[]>([]);
  const [completedTasks, setCompletedTasks] = useState<AgentTaskItem[]>([]);
  const [policy, setPolicy] = useState<AgentPolicyData>({
    autoAlertsEnabled: true,
    autoRemindersEnabled: true,
    autoTaskCreationEnabled: false,
    expertConsultationPolicy: 'ALWAYS_ASK',
    externalActionsEnabled: false
  });

  const [loading, setLoading] = useState(true);
  const [runningAgentId, setRunningAgentId] = useState<string | null>(null);
  const [runningAll, setRunningAll] = useState(false);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [bannerMessage, setBannerMessage] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);
  const taskActionLockRef = useRef<Set<string>>(new Set());

  const fetchActivityLog = async (pageToLoad = activityPage, agentFilter = activityAgentFilter) => {
    const params = new URLSearchParams({
      page: String(pageToLoad),
      limit: String(AUDIT_PAGE_SIZE)
    });
    if (agentFilter) params.set('agentType', agentFilter);

    const actRes = await api.get(`/agents/activity?${params.toString()}`);
    if (actRes.data?.success) {
      setActivities(actRes.data.data || []);
      setActivityTotal(actRes.data.total ?? (actRes.data.data || []).length);
      setActivityTotalPages(actRes.data.totalPages || 1);
      setActivityPage(actRes.data.page || pageToLoad);
    }
  };

  const fetchAgentData = async (pageOverride = activityPage, filterOverride = activityAgentFilter) => {
    try {
      setLoading(true);
      const [statusRes, tasksRes, policyRes] = await Promise.all([
        api.get('/agents/status'),
        api.get('/agents/tasks'),
        api.get('/agents/policies'),
        fetchActivityLog(pageOverride, filterOverride)
      ]);

      if (statusRes.data?.success) {
        setAgents(statusRes.data.data.agents || []);
      }
      if (tasksRes.data?.success) {
        setPendingApprovals(tasksRes.data.data.pendingApprovals || []);
        setActiveTasks(tasksRes.data.data.activeTasks || []);
        setCompletedTasks(tasksRes.data.data.completedTasks || []);
      }
      if (policyRes.data?.success) {
        setPolicy(policyRes.data.data || policy);
      }
    } catch (err: any) {
      console.error('[FarmAgents] Error fetching agent data:', err);
      setBannerMessage({
        type: 'error',
        text: extractApiError(err, t('agents.error_load', 'Failed to load agent intelligence data.'))
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAgentData(1, '');
  }, []);

  const handleRunAgentCycle = async (targetAgentId?: string) => {
    if (runningAll || runningAgentId) return;
    setBannerMessage(null);
    try {
      if (targetAgentId) {
        setRunningAgentId(targetAgentId);
      } else {
        setRunningAll(true);
      }

      const endpoint = targetAgentId ? `/agents/run/${targetAgentId}` : '/agents/run';
      const res = await api.post(endpoint);

      if (res.data?.success) {
        const resultData = res.data.data;
        await fetchAgentData(1, activityAgentFilter);
        setBannerMessage({
          type: 'success',
          text: targetAgentId
            ? t('agents.run_single_success', {
                defaultValue: 'Agent evaluation finished ({{activities}} log updates, {{approvals}} approvals queued).',
                activities: resultData?.activitiesCount ?? 0,
                approvals: resultData?.pendingApprovalsCount ?? 0
              })
            : t('agents.run_all_success', {
                defaultValue: 'Evaluated {{agents}} agents ({{activities}} log updates, {{approvals}} pending approvals).',
                agents: resultData?.processedAgentsCount ?? 5,
                activities: resultData?.activitiesCount ?? 0,
                approvals: resultData?.pendingApprovalsCount ?? 0
              })
        });
      }
    } catch (err: any) {
      console.error('[FarmAgents] Error running agent evaluation:', err);
      setBannerMessage({
        type: 'error',
        text: extractApiError(err, t('agents.error_run', 'Agent evaluation failed.'))
      });
    } finally {
      setRunningAll(false);
      setRunningAgentId(null);
    }
  };

  const runTaskTransition = async (
    taskId: string,
    action: 'approve' | 'reject' | 'start' | 'retry' | 'cancel'
  ) => {
    if (taskActionLockRef.current.has(taskId) || actionLoading === taskId) return;
    taskActionLockRef.current.add(taskId);
    setActionLoading(taskId);
    setBannerMessage(null);

    try {
      const res = await api.post(`/agents/tasks/${taskId}/${action}`);
      if (res.data?.success) {
        await fetchAgentData(activityPage, activityAgentFilter);
        const updated = res.data.data;
        setBannerMessage({
          type: updated?.status === 'FAILED' ? 'error' : 'success',
          text: updated?.failureReason || res.data.message || t('agents.task_updated', 'Task status updated.')
        });
      }
    } catch (err: any) {
      console.error(`[FarmAgents] Failed task action ${action}:`, err);
      setBannerMessage({
        type: 'error',
        text: extractApiError(err, t('agents.error_task_action', 'Could not update task status.'))
      });
      await fetchAgentData(activityPage, activityAgentFilter);
    } finally {
      taskActionLockRef.current.delete(taskId);
      setActionLoading(null);
    }
  };

  const handlePolicyToggle = async (key: keyof AgentPolicyData, val: any) => {
    const previous = policy;
    const updated = { ...policy, [key]: val };
    setPolicy(updated);
    setBannerMessage(null);
    try {
      const res = await api.put('/agents/policies', updated);
      if (res.data?.success) {
        setBannerMessage({
          type: 'success',
          text: t('agents.policy_saved', 'Agent policy preferences updated.')
        });
      }
    } catch (err: any) {
      setPolicy(previous);
      console.error('[FarmAgents] Failed to update policy:', err);
      setBannerMessage({
        type: 'error',
        text: extractApiError(err, t('agents.error_policy', 'Failed to update agent policy settings.'))
      });
    }
  };

  const getAgentIcon = (id: string) => {
    switch (id) {
      case 'farm_monitoring':
        return <Activity className="w-5 h-5 text-emerald-500" />;
      case 'crop_health':
        return <ShieldAlert className="w-5 h-5 text-amber-500" />;
      case 'irrigation':
        return <Droplets className="w-5 h-5 text-blue-500" />;
      case 'market':
        return <TrendingUp className="w-5 h-5 text-emerald-500" />;
      case 'planning':
        return <Brain className="w-5 h-5 text-purple-500" />;
      default:
        return <Bot className="w-5 h-5 text-brand-500" />;
    }
  };

  const getAgentDisplayName = (agent: AgentStatusItem) =>
    t(`agents.agent_${agent.id}_name`, agent.name);

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'ACTIVE':
      case 'COMPLETED':
      case 'VERIFIED':
      case 'EXECUTED':
        return 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300';
      case 'LIMITED_DATA':
      case 'WAITING_APPROVAL':
      case 'PENDING':
      case 'TODO':
        return 'bg-amber-100 text-amber-700 dark:bg-amber-950/70 dark:text-amber-300';
      case 'APPROVED':
      case 'QUEUED':
      case 'IN_PROGRESS':
        return 'bg-blue-100 text-blue-700 dark:bg-blue-950/70 dark:text-blue-300';
      case 'FAILED':
      case 'REJECTED':
        return 'bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300';
      case 'UNAVAILABLE':
      case 'CANCELLED':
      case 'DISMISSED':
      default:
        return 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300';
    }
  };

  const getStatusLabel = (status: string) => {
    const keyMap: Record<string, string> = {
      ACTIVE: t('agents.status_active', 'Active'),
      LIMITED_DATA: t('agents.status_limited', 'Limited Data'),
      UNAVAILABLE: t('agents.status_unavailable', 'Unavailable'),
      PENDING: t('agents.status_pending', 'Pending'),
      APPROVED: t('agents.status_approved', 'Approved'),
      QUEUED: t('agents.status_queued', 'Queued'),
      IN_PROGRESS: t('agents.status_in_progress', 'In Progress'),
      COMPLETED: t('agents.status_completed', 'Completed'),
      FAILED: t('agents.status_failed', 'Failed'),
      CANCELLED: t('agents.status_cancelled', 'Cancelled'),
      WAITING_APPROVAL: t('agents.status_waiting_approval', 'Waiting Approval'),
      TODO: t('agents.status_pending', 'Pending'),
      VERIFIED: t('agents.status_verified', 'Verified'),
      EXECUTED: t('agents.status_executed', 'Executed'),
      REJECTED: t('agents.status_rejected', 'Rejected')
    };
    return keyMap[status] || status;
  };

  const handlePageChange = async (nextPage: number) => {
    if (nextPage < 1 || nextPage > activityTotalPages) return;
    try {
      await fetchActivityLog(nextPage, activityAgentFilter);
    } catch (err: any) {
      setBannerMessage({
        type: 'error',
        text: extractApiError(err, t('agents.error_load', 'Failed to load audit log.'))
      });
    }
  };

  const handleFilterChange = async (nextAgent: string) => {
    setActivityAgentFilter(nextAgent);
    try {
      await fetchActivityLog(1, nextAgent);
    } catch (err: any) {
      setBannerMessage({
        type: 'error',
        text: extractApiError(err, t('agents.error_load', 'Failed to load audit log.'))
      });
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 p-4 md:p-6 transition-colors">
      {/* Compact Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-2xl bg-brand-500/10 dark:bg-brand-500/20 text-brand-600 dark:text-brand-400 shrink-0">
            <Bot className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl md:text-2xl font-bold tracking-tight">
              {t('agents.title', 'Farm AI Agents')}
            </h1>
            <p className="text-xs md:text-sm text-slate-500 dark:text-slate-400">
              {t('agents.subtitle', 'Your intelligent farming assistants')}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => fetchAgentData(activityPage, activityAgentFilter)}
            disabled={loading}
            className="flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors shadow-xs disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            <span>{t('agents.refresh', 'Refresh')}</span>
          </button>

          <button
            type="button"
            onClick={() => handleRunAgentCycle()}
            disabled={runningAll || Boolean(runningAgentId)}
            className="flex items-center gap-2 px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white font-semibold text-xs sm:text-sm transition-colors shadow-md shadow-brand-600/20 disabled:opacity-50"
          >
            {runningAll ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
            <span>{runningAll ? t('agents.evaluating', 'Evaluating...') : t('agents.run_evaluation', 'Run All Agents')}</span>
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {bannerMessage && (
        <div
          role="status"
          className={`mb-5 px-4 py-3 rounded-2xl border text-xs sm:text-sm font-medium flex items-center justify-between gap-3 ${
            bannerMessage.type === 'error'
              ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900/50 text-rose-700 dark:text-rose-300'
              : bannerMessage.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/50 text-emerald-700 dark:text-emerald-300'
              : 'bg-blue-50 dark:bg-blue-950/30 border-blue-200 dark:border-blue-900/50 text-blue-700 dark:text-blue-300'
          }`}
        >
          <span>{bannerMessage.text}</span>
          <button
            type="button"
            onClick={() => setBannerMessage(null)}
            className="text-xs font-bold underline shrink-0"
          >
            {t('common.dismiss', 'Dismiss')}
          </button>
        </div>
      )}

      {/* 5 AI Agents Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 mb-8">
        {agents.map(ag => {
          const isRunningThis = runningAgentId === ag.id;
          return (
            <div
              key={ag.id}
              data-testid={`agent-card-${ag.id}`}
              className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700/70 p-5 shadow-xs flex flex-col justify-between gap-4"
            >
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="p-2 rounded-xl bg-slate-100 dark:bg-slate-900 shrink-0">
                      {getAgentIcon(ag.id)}
                    </div>
                    <div className="min-w-0">
                      <h3 className="font-bold text-sm text-slate-900 dark:text-slate-100 leading-snug">
                        {getAgentDisplayName(ag)}
                      </h3>
                    </div>
                  </div>
                  <span className={`shrink-0 flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full ${getStatusBadge(ag.status)}`}>
                    {ag.status === 'ACTIVE' && <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />}
                    {getStatusLabel(ag.status)}
                  </span>
                </div>

                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed whitespace-normal break-words">
                  {t(`agents.agent_${ag.id}_desc`, ag.description)}
                </p>

                {ag.purpose && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed whitespace-normal break-words">
                    <strong className="text-slate-700 dark:text-slate-200">{t('agents.purpose_label', 'Purpose')}: </strong>
                    {t(`agents.agent_${ag.id}_purpose`, ag.purpose)}
                  </p>
                )}

                {Array.isArray(ag.capabilities) && ag.capabilities.length > 0 && (
                  <div className="space-y-1 pt-0.5">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                      {t('agents.capabilities_label', 'Responsibilities & Actions')}
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {ag.capabilities.map(cap => (
                        <span
                          key={cap}
                          className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300 text-[10px] font-semibold"
                        >
                          {cap}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {Array.isArray(ag.requiredDataSources) && ag.requiredDataSources.length > 0 && (
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">
                    <strong className="text-slate-600 dark:text-slate-300">Data Sources:</strong> {ag.requiredDataSources.join(', ')}
                  </p>
                )}

                {ag.contextSummary && (
                  <div className="text-[11px] bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-700/60 rounded-xl px-3 py-2 text-slate-600 dark:text-slate-300">
                    <span className="font-semibold text-slate-700 dark:text-slate-200">
                      {t('agents.context_label', 'Farm Context')}:{' '}
                    </span>
                    {ag.contextSummary}
                  </div>
                )}
              </div>

              <div className="pt-3 border-t border-slate-100 dark:border-slate-700/60 flex items-center justify-between gap-2">
                <div className="text-[11px] text-slate-500 dark:text-slate-400 min-w-0 truncate">
                  {ag.lastExecution ? (
                    <span>
                      {t('agents.last_run', 'Last Run')}: {getStatusLabel(ag.lastExecution.status)} &bull;{' '}
                      {new Date(ag.lastExecution.timestamp).toLocaleDateString()}
                    </span>
                  ) : (
                    <span>{t('agents.no_runs_yet', 'Not executed yet')}</span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => handleRunAgentCycle(ag.id)}
                  disabled={runningAll || Boolean(runningAgentId)}
                  className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-brand-50 hover:bg-brand-100 dark:bg-brand-950/50 dark:hover:bg-brand-900/60 text-brand-700 dark:text-brand-300 border border-brand-200/70 dark:border-brand-800/50 text-xs font-bold transition-colors disabled:opacity-50"
                >
                  {isRunningThis ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                  <span>{isRunningThis ? t('agents.running_short', 'Running...') : t('agents.run_agent', 'Run Agent')}</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-800 mb-6">
        <button
          type="button"
          onClick={() => setActiveTab('insights')}
          className={`flex items-center gap-2 px-4 py-2.5 border-b-2 font-medium text-sm transition-colors ${
            activeTab === 'insights'
              ? 'border-brand-600 text-brand-600 dark:text-brand-400'
              : 'border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
          }`}
        >
          <Sparkles className="w-4 h-4" />
          <span>
            {t('agents.tab_approvals_tasks', 'Tasks & Approvals')} ({pendingApprovals.length + activeTasks.length})
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('activities')}
          className={`flex items-center gap-2 px-4 py-2.5 border-b-2 font-medium text-sm transition-colors ${
            activeTab === 'activities'
              ? 'border-brand-600 text-brand-600 dark:text-brand-400'
              : 'border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
          }`}
        >
          <FileText className="w-4 h-4" />
          <span>
            {t('agents.tab_audit_log', 'Agent Activity Audit Log')} ({activityTotal ?? 0})
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('policies')}
          className={`flex items-center gap-2 px-4 py-2.5 border-b-2 font-medium text-sm transition-colors ${
            activeTab === 'policies'
              ? 'border-brand-600 text-brand-600 dark:text-brand-400'
              : 'border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
          }`}
        >
          <Settings className="w-4 h-4" />
          <span>{t('agents.tab_policies', 'Policy & Automation Rules')}</span>
        </button>
      </div>

      {/* Tab Contents */}
      {loading && agents.length === 0 ? (
        <div className="flex items-center justify-center py-20">
          <RefreshCw className="w-8 h-8 text-brand-600 animate-spin" />
        </div>
      ) : activeTab === 'insights' ? (
        <div className="space-y-6">
          {/* Pending Approvals Section */}
          <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700/60 p-6 shadow-xs">
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 mb-1 flex items-center gap-2">
              <Clock className="w-5 h-5 text-amber-500" />
              <span>{t('agents.pending_approvals_title', 'Pending Farmer Approvals')}</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-5">
              {t('agents.pending_approvals_desc', 'Actions recommended by agents that require your explicit approval before execution.')}
            </p>

            {pendingApprovals.length === 0 ? (
              <div className="text-center py-10 border-2 border-dashed border-slate-200 dark:border-slate-700 rounded-2xl p-6">
                <CheckCircle2 className="w-9 h-9 text-emerald-500 mx-auto mb-2" />
                <h4 className="text-sm font-bold text-slate-800 dark:text-slate-200">
                  {t('agents.no_pending_approvals', 'No Pending Approvals')}
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {t('agents.no_pending_approvals_desc', 'Run agent evaluation or update policy preferences to review new recommendations.')}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {pendingApprovals.map(item => (
                  <div
                    key={item._id}
                    className="bg-slate-50 dark:bg-slate-900/60 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`px-2.5 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                            item.priority === 'high'
                              ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-400'
                              : 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-400'
                          }`}
                        >
                          {item.priority} &bull; {item.agentType || 'Agent'}
                        </span>
                        <span className="font-mono text-[10px] text-slate-400">#{item._id.slice(-6)}</span>
                      </div>
                      <span className="text-xs text-slate-400 shrink-0">
                        {t('agents.due_label', 'Due')}: {item.dueDate}
                      </span>
                    </div>

                    <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">{item.title}</h3>
                    <p className="text-xs text-slate-600 dark:text-slate-300">{item.reason}</p>

                    {item.explanation && (
                      <div className="text-xs text-slate-500 dark:text-slate-400 bg-white dark:bg-slate-800 p-3 rounded-xl border border-slate-200/80 dark:border-slate-700/60">
                        <strong className="text-slate-700 dark:text-slate-300 block mb-0.5">
                          {t('agents.reasoning_label', 'Agent Reasoning')}:
                        </strong>
                        {item.explanation}
                      </div>
                    )}

                    <div className="flex items-center justify-end gap-3 pt-2">
                      <button
                        type="button"
                        onClick={() => runTaskTransition(item._id, 'reject')}
                        disabled={actionLoading === item._id}
                        className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors disabled:opacity-50"
                      >
                        {t('agents.reject_btn', 'Reject')}
                      </button>
                      <button
                        type="button"
                        onClick={() => runTaskTransition(item._id, 'approve')}
                        disabled={actionLoading === item._id}
                        className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs transition-colors shadow-sm disabled:opacity-50"
                      >
                        {actionLoading === item._id ? t('agents.processing', 'Processing...') : t('agents.approve_btn', 'Approve Action')}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Active Tasks Section */}
          <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700/60 p-6 shadow-xs">
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 mb-1 flex items-center gap-2">
              <Layers className="w-5 h-5 text-brand-600" />
              <span>{t('agents.active_tasks_title', 'Active Agent Tasks')}</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
              {t('agents.active_tasks_desc', 'Start approved or pending agent tasks to execute workflows and record verified outcomes.')}
            </p>

            {activeTasks.length === 0 ? (
              <p className="text-xs text-slate-400 py-4">{t('agents.no_active_tasks', 'No active agent tasks queued.')}</p>
            ) : (
              <div className="space-y-3">
                {activeTasks.map(task => {
                  const canStart = ['PENDING', 'APPROVED', 'TODO', 'QUEUED'].includes(task.status);
                  const canRetry = task.status === 'FAILED';
                  const canCancel = ['PENDING', 'APPROVED', 'QUEUED', 'IN_PROGRESS', 'TODO', 'FAILED'].includes(task.status);
                  const isBusy = actionLoading === task._id;
                  const progressVal = typeof task.progress === 'number' ? task.progress : (task.status === 'IN_PROGRESS' ? 50 : 0);

                  return (
                    <div
                      key={task._id}
                      data-testid={`agent-task-${task._id}`}
                      className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-4 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/40 text-xs"
                    >
                      <div className="space-y-1.5 flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                            ID #{task._id.slice(-6)}
                          </span>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${getStatusBadge(task.status)}`}>
                            {getStatusLabel(task.status)}
                          </span>
                          {task.agentType && (
                            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                              {task.agentType}
                            </span>
                          )}
                          <span className="text-[11px] text-slate-400">
                            {t('agents.due_label', 'Due')}: {task.dueDate}
                          </span>
                        </div>

                        <h4 className="font-bold text-sm text-slate-900 dark:text-slate-100">{task.title}</h4>
                        <p className="text-slate-600 dark:text-slate-300">{task.reason}</p>

                        {(task.status === 'IN_PROGRESS' || task.status === 'QUEUED' || progressVal > 0) && (
                          <div className="pt-1 max-w-md">
                            <div className="flex items-center justify-between text-[10px] text-slate-500 mb-1">
                              <span>{t('agents.progress_label', 'Execution Progress')}</span>
                              <span>{progressVal}%</span>
                            </div>
                            <div className="h-1.5 w-full bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                              <div
                                className="h-full bg-brand-600 transition-all duration-300"
                                style={{ width: `${Math.min(100, Math.max(0, progressVal))}%` }}
                              />
                            </div>
                          </div>
                        )}

                        {task.failureReason && (
                          <div className="flex items-center gap-1.5 text-rose-600 dark:text-rose-400 font-semibold pt-1">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                            <span>{task.failureReason}</span>
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {canStart && (
                          <button
                            type="button"
                            onClick={() => runTaskTransition(task._id, 'start')}
                            disabled={isBusy}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white font-bold text-xs transition-colors disabled:opacity-50"
                          >
                            {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                            <span>{t('agents.start_btn', 'Start')}</span>
                          </button>
                        )}
                        {canRetry && (
                          <button
                            type="button"
                            onClick={() => runTaskTransition(task._id, 'retry')}
                            disabled={isBusy}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs transition-colors disabled:opacity-50"
                          >
                            {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5" />}
                            <span>{t('agents.retry_btn', 'Retry')}</span>
                          </button>
                        )}
                        {canCancel && (
                          <button
                            type="button"
                            onClick={() => runTaskTransition(task._id, 'cancel')}
                            disabled={isBusy}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 font-semibold text-xs transition-colors disabled:opacity-50"
                          >
                            <Ban className="w-3.5 h-3.5" />
                            <span>{t('agents.cancel_btn', 'Cancel')}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Recently Completed Tasks */}
            {completedTasks.length > 0 && (
              <div className="mt-6 pt-5 border-t border-slate-200 dark:border-slate-700/70 space-y-2.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {t('agents.recent_completed_title', 'Recently Completed Tasks')}
                </h3>
                <div className="space-y-2">
                  {completedTasks.slice(0, 5).map(task => (
                    <div
                      key={task._id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl bg-emerald-50/40 dark:bg-emerald-950/20 border border-emerald-200/60 dark:border-emerald-900/40 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[10px] text-slate-400">#{task._id.slice(-6)}</span>
                          <span className="font-bold text-slate-800 dark:text-slate-100">{task.title}</span>
                        </div>
                        {task.executionSummary && (
                          <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">{task.executionSummary}</p>
                        )}
                      </div>
                      <span className="px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 font-bold text-[10px] uppercase shrink-0">
                        {getStatusLabel(task.status)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      ) : activeTab === 'activities' ? (
        /* AUDIT LOG TAB */
        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700/60 p-6 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 mb-0.5">
                {t('agents.audit_title', 'Agent Activity Audit Log')}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {t('agents.audit_desc', 'Trace every agent evaluation, linked task ID, tool action, and verification outcome.')}
              </p>
            </div>

            <select
              value={activityAgentFilter}
              onChange={e => handleFilterChange(e.target.value)}
              aria-label={t('agents.filter_by_agent', 'Filter by Agent')}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200"
            >
              <option value="">{t('agents.all_agents', 'All Agents')}</option>
              {agents.map(a => (
                <option key={a.id} value={a.id}>
                  {getAgentDisplayName(a)}
                </option>
              ))}
            </select>
          </div>

          {activities.length === 0 ? (
            <div className="text-center py-12 border-2 border-dashed border-slate-200 dark:border-slate-700 rounded-2xl">
              <FileText className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                {t('agents.no_audit_entries', 'No agent audit records found yet.')}
              </p>
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-700 text-slate-400 uppercase text-[10px]">
                      <th className="py-3 px-3 font-bold">{t('agents.col_timestamp', 'Timestamp')}</th>
                      <th className="py-3 px-3 font-bold">{t('agents.col_agent', 'Agent')}</th>
                      <th className="py-3 px-3 font-bold">{t('agents.col_task_id', 'Task ID')}</th>
                      <th className="py-3 px-3 font-bold">{t('agents.col_event', 'Event Type')}</th>
                      <th className="py-3 px-3 font-bold">{t('agents.col_observation', 'Observation')}</th>
                      <th className="py-3 px-3 font-bold">{t('agents.col_action', 'Action / Tool')}</th>
                      <th className="py-3 px-3 font-bold">{t('agents.col_status', 'Status')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {activities.map(act => (
                      <tr key={act._id} className="hover:bg-slate-50/60 dark:hover:bg-slate-900/40 transition-colors">
                        <td className="py-3 px-3 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {new Date(act.createdAt).toLocaleString()}
                        </td>
                        <td className="py-3 px-3 font-bold text-slate-800 dark:text-slate-200 capitalize whitespace-nowrap">
                          {(act.agentId || act.agentType).replace(/_/g, ' ')}
                        </td>
                        <td className="py-3 px-3 font-mono text-[11px] text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {act.taskId ? `#${act.taskId.slice(-6)}` : '—'}
                        </td>
                        <td className="py-3 px-3 font-medium text-slate-600 dark:text-slate-400 whitespace-nowrap">
                          {act.eventType}
                        </td>
                        <td className="py-3 px-3 text-slate-800 dark:text-slate-200 max-w-xs">
                          <p className="line-clamp-2">{act.observation}</p>
                        </td>
                        <td className="py-3 px-3 text-slate-600 dark:text-slate-400 font-mono whitespace-nowrap">
                          {act.action?.toolName || 'N/A'}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${getStatusBadge(act.status)}`}>
                            {getStatusLabel(act.status)}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Pagination Controls */}
              <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-700/60 text-xs text-slate-500 dark:text-slate-400">
                <span>
                  {t('agents.pagination_summary', {
                    defaultValue: 'Page {{page}} of {{totalPages}} ({{total}} records)',
                    page: activityPage,
                    totalPages: activityTotalPages,
                    total: activityTotal
                  })}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handlePageChange(activityPage - 1)}
                    disabled={activityPage <= 1}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-700"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    <span>{t('common.previous', 'Previous')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handlePageChange(activityPage + 1)}
                    disabled={activityPage >= activityTotalPages}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-700"
                  >
                    <span>{t('common.next', 'Next')}</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      ) : (
        /* POLICIES TAB */
        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700/60 p-6 shadow-xs space-y-6">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 mb-1">
              {t('agents.policies_title', 'Agent Policy & Permission Settings')}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t('agents.policies_desc', 'Configure strict permission boundaries for agent recommendations and automated actions.')}
            </p>
          </div>

          <div className="space-y-4 max-w-2xl">
            <div className="flex items-center justify-between gap-4 p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/40">
              <div>
                <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {t('agents.policy_alerts', 'Automatic Weather & Risk Alerts')}
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {t('agents.policy_alerts_desc', 'Allow agents to automatically send notifications for high weather risks or severe disease scans.')}
                </p>
              </div>
              <input
                type="checkbox"
                checked={policy.autoAlertsEnabled}
                onChange={e => handlePolicyToggle('autoAlertsEnabled', e.target.checked)}
                className="w-5 h-5 accent-brand-600 rounded cursor-pointer shrink-0"
              />
            </div>

            <div className="flex items-center justify-between gap-4 p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/40">
              <div>
                <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {t('agents.policy_reminders', 'Automatic Reminders')}
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {t('agents.policy_reminders_desc', 'Allow agents to schedule routine inspection reminders.')}
                </p>
              </div>
              <input
                type="checkbox"
                checked={policy.autoRemindersEnabled}
                onChange={e => handlePolicyToggle('autoRemindersEnabled', e.target.checked)}
                className="w-5 h-5 accent-brand-600 rounded cursor-pointer shrink-0"
              />
            </div>

            <div className="flex items-center justify-between gap-4 p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/40">
              <div>
                <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {t('agents.policy_auto_tasks', 'Automatic Task Creation (Without Approval)')}
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {t('agents.policy_auto_tasks_desc', 'Allow agents to directly add tasks to your active list without queuing for approval first.')}
                </p>
              </div>
              <input
                type="checkbox"
                checked={policy.autoTaskCreationEnabled}
                onChange={e => handlePolicyToggle('autoTaskCreationEnabled', e.target.checked)}
                className="w-5 h-5 accent-brand-600 rounded cursor-pointer shrink-0"
              />
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/40">
              <div>
                <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {t('agents.policy_expert', 'Expert Consultation Policy')}
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {t('agents.policy_expert_desc', 'How specialist consultation requests are handled when severe crop risks are identified.')}
                </p>
              </div>
              <select
                value={policy.expertConsultationPolicy}
                onChange={e => handlePolicyToggle('expertConsultationPolicy', e.target.value)}
                className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 text-xs font-semibold shrink-0"
              >
                <option value="ALWAYS_ASK">{t('agents.policy_always_ask', 'Always Ask (Requires Approval)')}</option>
                <option value="AUTO_RECOMMEND">{t('agents.policy_auto_recommend', 'Auto Recommend')}</option>
              </select>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default FarmAgents;
