import mongoose from 'mongoose';
import { AgentRegistry } from './agentRegistry';
import { AgentExecutor } from './agentExecutor';
import { AgentVerifier } from './agentVerifier';
import { AgentActivity } from '../../models/AgentActivity';
import { FarmTask } from '../../models/FarmTask';
import { CopilotContextService } from '../CopilotContextService';
import { farmEventBus, FarmEventPayload } from './agentEvents';

export interface AgentRunItemResult {
  agentId: string;
  agentName: string;
  status: 'EXECUTED' | 'WAITING_APPROVAL' | 'FAILED' | 'REJECTED' | 'NO_ACTION' | 'UNAVAILABLE';
  summary: string;
  taskId?: string | null;
  activityId?: string | null;
}

export class AgentOrchestrator {
  private static isInitialized = false;

  /**
   * Initialize event subscribers for automated farm events
   */
  static init() {
    if (this.isInitialized) return;
    this.isInitialized = true;

    farmEventBus.on('farmEvent', async (payload: FarmEventPayload) => {
      try {
        await this.runOrchestrator(payload.userId, payload.type, payload.metadata);
      } catch (err) {
        console.error('[AgentOrchestrator] Error processing event payload:', err);
      }
    });
  }

  /**
   * Core Orchestration Cycle (all agents or a targeted single agent)
   */
  static async runOrchestrator(
    userId: string,
    eventType: string = 'SCHEDULED_DAILY_RUN',
    metadata?: any,
    targetAgentId?: string
  ): Promise<{
    processedAgentsCount: number;
    activitiesCount: number;
    pendingApprovalsCount: number;
    results: AgentRunItemResult[];
  }> {
    const allAgents = AgentRegistry.getAllAgents();
    const agents = targetAgentId
      ? allAgents.filter(a => a.id === targetAgentId)
      : allAgents;

    if (targetAgentId && agents.length === 0) {
      throw new Error(`Unknown agent identifier: ${targetAgentId}`);
    }

    const context = await CopilotContextService.getFarmContext(userId);
    const farmId = context.farm.id;

    let activitiesCount = 0;
    let pendingApprovalsCount = 0;
    const results: AgentRunItemResult[] = [];

    for (const agent of agents) {
      try {
        const availability = agent.checkAvailability ? agent.checkAvailability(context) : null;

        // 1. Perception & Reasoning -> Generate Plan
        const plan = await agent.evaluate(userId, eventType, metadata);
        if (!plan || plan.steps.length === 0) {
          results.push({
            agentId: agent.id,
            agentName: agent.name,
            status: availability?.status === 'UNAVAILABLE' ? 'UNAVAILABLE' : 'NO_ACTION',
            summary: availability?.contextSummary || 'No urgent action needed from current telemetry.'
          });
          continue;
        }

        // Create initial Audit Activity Record (PLANNED)
        const activityDoc = await AgentActivity.create({
          user: userId,
          farm: farmId,
          agentId: agent.id,
          agentType: agent.id as any,
          eventType: eventType,
          observation: plan.objective,
          reasoningSummary: plan.explanation,
          evidence: plan.evidence,
          status: 'PLANNED',
          approvalRequired: plan.requiresApproval
        });

        activitiesCount++;

        // 2. Policy Check & Tool Execution Loop
        for (const step of plan.steps) {
          const execRes = await AgentExecutor.executeStep(userId, step);

          if (execRes.status === 'WAITING_APPROVAL') {
            pendingApprovalsCount++;

            let linkedTaskId: any = null;
            if (farmId && (step.toolName === 'createFarmTask' || step.toolName === 'requestExpertConsultation')) {
              const title =
                step.toolName === 'requestExpertConsultation'
                  ? `Expert Consultation: ${step.parameters?.topic || 'Crop Health Advisory'}`
                  : (step.parameters?.title || 'Agent Recommended Task');

              const existingOpenTask = await FarmTask.findOne({
                user: userId,
                farm: farmId,
                title,
                agentType: agent.id,
                status: { $in: ['WAITING_APPROVAL', 'PENDING', 'APPROVED', 'QUEUED', 'IN_PROGRESS', 'TODO'] }
              }).lean();

              if (existingOpenTask) {
                linkedTaskId = existingOpenTask._id;
              } else {
                const createdTask = await FarmTask.create({
                  user: userId,
                  farm: farmId,
                  title,
                  reason: step.parameters?.reason || plan.objective,
                  priority: step.toolName === 'requestExpertConsultation' ? 'high' : (step.parameters?.priority || 'medium'),
                  dueDate: step.parameters?.dueDate || new Date().toISOString().split('T')[0],
                  category: step.toolName === 'requestExpertConsultation' ? 'disease_check' : (step.parameters?.category || 'general'),
                  status: 'WAITING_APPROVAL',
                  progress: 0,
                  approvalRequired: true,
                  agentType: agent.id,
                  cropCycleId: step.parameters?.cropCycleId || null,
                  activityId: activityDoc._id,
                  actionTool: step.toolName,
                  actionParameters: step.parameters || null,
                  evidence: step.parameters?.evidence || plan.evidence || null,
                  explanation: step.parameters?.explanation || plan.explanation
                });
                linkedTaskId = createdTask._id;
              }
            }

            await AgentActivity.findByIdAndUpdate(activityDoc._id, {
              status: 'WAITING_APPROVAL',
              approvalRequired: true,
              taskId: linkedTaskId,
              agentId: agent.id,
              action: {
                toolName: step.toolName,
                parameters: step.parameters,
                summary: step.description
              }
            });

            results.push({
              agentId: agent.id,
              agentName: agent.name,
              status: 'WAITING_APPROVAL',
              summary: plan.objective,
              taskId: linkedTaskId ? linkedTaskId.toString() : null,
              activityId: activityDoc._id.toString()
            });
          } else if (execRes.status === 'EXECUTED') {
            // 3. Verification
            const verified = await AgentVerifier.verifyResult(step.toolName, execRes.result);
            const linkedTaskId =
              (step.toolName === 'createFarmTask' || step.toolName === 'requestExpertConsultation') && execRes.result?._id
                ? execRes.result._id
                : null;

            if (linkedTaskId) {
              await FarmTask.findByIdAndUpdate(linkedTaskId, {
                status: 'PENDING',
                progress: 0,
                activityId: activityDoc._id,
                actionTool: step.toolName,
                actionParameters: step.parameters || null
              });
            }

            await AgentActivity.findByIdAndUpdate(activityDoc._id, {
              status: verified ? 'VERIFIED' : 'EXECUTED',
              taskId: linkedTaskId,
              agentId: agent.id,
              completedAt: new Date(),
              action: {
                toolName: step.toolName,
                parameters: step.parameters,
                summary: step.description
              }
            });

            results.push({
              agentId: agent.id,
              agentName: agent.name,
              status: 'EXECUTED',
              summary: plan.objective,
              taskId: linkedTaskId ? linkedTaskId.toString() : null,
              activityId: activityDoc._id.toString()
            });
          } else if (execRes.status === 'FAILED' || execRes.status === 'REJECTED') {
            await AgentActivity.findByIdAndUpdate(activityDoc._id, {
              status: execRes.status,
              agentId: agent.id,
              errorMessage: execRes.error || null,
              completedAt: new Date(),
              action: {
                toolName: step.toolName,
                parameters: step.parameters,
                summary: step.description
              }
            });

            results.push({
              agentId: agent.id,
              agentName: agent.name,
              status: execRes.status,
              summary: execRes.error || plan.objective,
              activityId: activityDoc._id.toString()
            });
          }
        }
      } catch (agentErr: any) {
        console.error(`[AgentOrchestrator] Error running agent ${agent.id}:`, agentErr);
        results.push({
          agentId: agent.id,
          agentName: agent.name,
          status: 'FAILED',
          summary: agentErr?.message || 'Agent evaluation error'
        });
      }
    }

    return {
      processedAgentsCount: agents.length,
      activitiesCount,
      pendingApprovalsCount,
      results
    };
  }

  /**
   * Execute or retry an authorized agent task through the lifecycle state machine:
   * (PENDING | APPROVED | TODO | QUEUED | FAILED) -> QUEUED -> IN_PROGRESS -> COMPLETED | FAILED
   */
  static async executeTask(
    userId: string,
    taskId: string,
    mode: 'start' | 'retry' = 'start'
  ) {
    if (!mongoose.Types.ObjectId.isValid(taskId)) {
      const err: any = new Error('Invalid task identifier format.');
      err.statusCode = 400;
      throw err;
    }

    const task = await FarmTask.findOne({ _id: taskId, user: userId });
    if (!task) {
      const err: any = new Error('Task not found or access denied.');
      err.statusCode = 404;
      throw err;
    }

    if (mode === 'retry') {
      if (task.status !== 'FAILED') {
        const err: any = new Error(`Only FAILED tasks can be retried. Current status: ${task.status}`);
        err.statusCode = 409;
        throw err;
      }
      task.retryCount = (task.retryCount || 0) + 1;
    } else {
      if (task.status === 'WAITING_APPROVAL') {
        const err: any = new Error('This task requires farmer approval before starting.');
        err.statusCode = 403;
        throw err;
      }
      if (task.status === 'IN_PROGRESS') {
        const err: any = new Error('Task execution is already in progress.');
        err.statusCode = 409;
        throw err;
      }
      if (task.status === 'COMPLETED' || task.status === 'CANCELLED' || task.status === 'DISMISSED') {
        const err: any = new Error(`Cannot start a ${task.status.toLowerCase()} task.`);
        err.statusCode = 409;
        throw err;
      }
      if (!['PENDING', 'APPROVED', 'QUEUED', 'TODO'].includes(task.status)) {
        const err: any = new Error(`Unsupported task transition from ${task.status}.`);
        err.statusCode = 409;
        throw err;
      }
    }

    const execStartedAt = Date.now();
    task.status = 'QUEUED';
    task.progress = 20;
    task.failureReason = null;
    await task.save();

    task.status = 'IN_PROGRESS';
    task.progress = 55;
    task.startedAt = new Date();
    await task.save();

    const validAgentTypes = new Set(['farm_monitoring', 'crop_health', 'irrigation', 'market', 'planning', 'system']);
    const resolvedAgentType = validAgentTypes.has(task.agentType || '') ? (task.agentType as string) : 'system';

    try {
      const farmContext = await CopilotContextService.getFarmContext(userId, task.farm?.toString());
      if (!farmContext?.farm?.id) {
        throw new Error('Associated farm profile could not be loaded for task execution.');
      }

      let summaryParts: string[] = [];
      const agent = task.agentType ? AgentRegistry.getAgent(task.agentType) : undefined;

      if (agent) {
        const plan = await agent.evaluate(userId, mode === 'retry' ? 'TASK_RETRY_EXECUTION' : 'TASK_MANUAL_EXECUTION');
        if (plan) {
          summaryParts.push(`${agent.name}: ${plan.explanation}`);
        } else {
          const readiness = agent.checkAvailability ? agent.checkAvailability(farmContext) : null;
          summaryParts.push(
            readiness?.contextSummary || `${agent.name} verified current farm state for "${task.title}".`
          );
        }
      } else {
        summaryParts.push(`Verified "${task.title}" against farm "${farmContext.farm.name}".`);
      }

      if (farmContext.weather?.available) {
        summaryParts.push(
          `Weather snapshot: ${farmContext.weather.tempCelsius ?? '--'}°C, ${farmContext.weather.rainProbability ?? 0}% rain risk.`
        );
      }

      const executionSummary = summaryParts.join(' ');
      const durationMs = Math.max(1, Date.now() - execStartedAt);

      task.status = 'COMPLETED';
      task.progress = 100;
      task.completed = true;
      task.completedAt = new Date();
      task.executionSummary = executionSummary;
      task.failureReason = null;

      // Link single audit record cleanly without creating duplicates
      if (task.activityId) {
        await AgentActivity.findByIdAndUpdate(task.activityId, {
          taskId: task._id,
          agentId: resolvedAgentType,
          status: 'VERIFIED',
          errorMessage: null,
          executionDurationMs: durationMs,
          completedAt: new Date(),
          reasoningSummary: executionSummary
        });
      } else {
        const existingActivity = await AgentActivity.findOne({ user: userId, taskId: task._id });
        if (existingActivity) {
          existingActivity.status = 'VERIFIED';
          existingActivity.errorMessage = null;
          existingActivity.executionDurationMs = durationMs;
          existingActivity.completedAt = new Date();
          existingActivity.reasoningSummary = executionSummary;
          await existingActivity.save();
          task.activityId = existingActivity._id;
        } else {
          const createdActivity = await AgentActivity.create({
            user: userId,
            farm: task.farm,
            taskId: task._id,
            agentId: resolvedAgentType,
            agentType: resolvedAgentType as any,
            eventType: mode === 'retry' ? 'TASK_RETRY_EXECUTED' : 'TASK_EXECUTED',
            observation: task.title,
            reasoningSummary: executionSummary,
            action: {
              toolName: task.actionTool || 'executeFarmTask',
              parameters: task.actionParameters || { taskId: task._id.toString() },
              summary: task.title
            },
            status: 'VERIFIED',
            approvalRequired: false,
            approvedBy: task.approvedBy || null,
            executionDurationMs: durationMs,
            completedAt: new Date()
          });
          task.activityId = createdActivity._id;
        }
      }

      await task.save();
      return task;
    } catch (execErr: any) {
      const durationMs = Math.max(1, Date.now() - execStartedAt);
      const failureMessage = execErr?.message || 'Task workflow execution failed.';

      task.status = 'FAILED';
      task.completed = false;
      task.progress = 55;
      task.failureReason = failureMessage;
      task.completedAt = new Date();

      if (task.activityId) {
        await AgentActivity.findByIdAndUpdate(task.activityId, {
          taskId: task._id,
          agentId: resolvedAgentType,
          status: 'FAILED',
          errorMessage: failureMessage,
          executionDurationMs: durationMs,
          completedAt: new Date()
        });
      } else {
        const createdActivity = await AgentActivity.create({
          user: userId,
          farm: task.farm,
          taskId: task._id,
          agentId: resolvedAgentType,
          agentType: resolvedAgentType as any,
          eventType: 'TASK_EXECUTION_FAILED',
          observation: task.title,
          reasoningSummary: failureMessage,
          action: {
            toolName: task.actionTool || 'executeFarmTask',
            parameters: task.actionParameters || { taskId: task._id.toString() },
            summary: task.title
          },
          status: 'FAILED',
          errorMessage: failureMessage,
          executionDurationMs: durationMs,
          completedAt: new Date()
        });
        task.activityId = createdActivity._id;
      }

      await task.save();
      return task;
    }
  }
}
