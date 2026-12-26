import mongoose from 'mongoose';
import { Request, Response } from 'express';
import { AgentRegistry } from '../services/agents/agentRegistry';
import { AgentOrchestrator } from '../services/agents/agentOrchestrator';
import { AgentPolicyEngine } from '../services/agents/agentPolicyEngine';
import { CopilotContextService } from '../services/CopilotContextService';
import { AgentActivity } from '../models/AgentActivity';
import { AgentPolicy } from '../models/AgentPolicy';
import { FarmTask } from '../models/FarmTask';
import { User } from '../models/User';

export class AgentController {
  /**
   * GET /api/agents/status
   */
  static async getStatus(req: Request, res: Response): Promise<void> {
    try {
      const userId = (req as any).user.id;
      const context = await CopilotContextService.getFarmContext(userId).catch(() => null);

      const latestActivities = await AgentActivity.find({ user: userId })
        .sort({ createdAt: -1 })
        .limit(50)
        .lean();

      const lastByAgent = new Map<string, any>();
      for (const act of latestActivities) {
        const key = act.agentId || act.agentType;
        if (key && !lastByAgent.has(key)) {
          lastByAgent.set(key, act);
        }
      }

      const agents = AgentRegistry.getAllAgents().map(a => {
        const readiness = a.checkAvailability && context
          ? a.checkAvailability(context)
          : {
              available: false,
              status: 'UNAVAILABLE' as const,
              missingInputs: ['farmContext'],
              contextSummary: 'Unable to load farm telemetry context.'
            };
        const lastAct = lastByAgent.get(a.id);

        return {
          id: a.id,
          name: a.name,
          description: a.description,
          purpose: a.purpose,
          capabilities: a.capabilities,
          requiredDataSources: a.requiredDataSources,
          status: readiness.status,
          available: readiness.available,
          missingInputs: readiness.missingInputs,
          contextSummary: readiness.contextSummary,
          lastExecution: lastAct
            ? {
                activityId: lastAct._id.toString(),
                taskId: lastAct.taskId ? lastAct.taskId.toString() : null,
                status: lastAct.status,
                eventType: lastAct.eventType,
                observation: lastAct.observation,
                timestamp: lastAct.completedAt || lastAct.createdAt
              }
            : null
        };
      });

      const [pendingTasksCount, activeTasksCount, recentActivityCount] = await Promise.all([
        FarmTask.countDocuments({ user: userId, status: 'WAITING_APPROVAL' }),
        FarmTask.countDocuments({
          user: userId,
          status: { $in: ['PENDING', 'APPROVED', 'QUEUED', 'IN_PROGRESS', 'TODO', 'FAILED'] }
        }),
        AgentActivity.countDocuments({ user: userId })
      ]);

      res.json({
        success: true,
        data: {
          agents,
          pendingTasksCount,
          activeTasksCount,
          recentActivityCount,
          lastEvaluatedAt: new Date().toISOString()
        }
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  /**
   * GET /api/agents/activity
   */
  static async getActivity(req: Request, res: Response): Promise<void> {
    try {
      const userId = (req as any).user.id;
      const limit = Math.min(Math.max(Number(req.query.limit) || 15, 1), 100);
      const page = Math.max(Number(req.query.page) || 1, 1);
      const filter: any = { user: userId };

      if (typeof req.query.agentType === 'string' && req.query.agentType.trim()) {
        filter.agentType = req.query.agentType.trim();
      }
      if (typeof req.query.status === 'string' && req.query.status.trim()) {
        filter.status = req.query.status.trim();
      }

      const [total, activities] = await Promise.all([
        AgentActivity.countDocuments(filter),
        AgentActivity.find(filter)
          .sort({ createdAt: -1 })
          .skip((page - 1) * limit)
          .limit(limit)
          .lean()
      ]);

      const normalized = activities.map((act: any) => ({
        ...act,
        agentId: act.agentId || act.agentType,
        taskId: act.taskId ? act.taskId.toString() : null
      }));

      res.json({
        success: true,
        count: normalized.length,
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
        hasMore: page * limit < total,
        data: normalized
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  /**
   * GET /api/agents/tasks
   */
  static async getTasks(req: Request, res: Response): Promise<void> {
    try {
      const userId = (req as any).user.id;
      const tasks = await FarmTask.find({ user: userId }).sort({ createdAt: -1 }).lean();

      const pendingApprovals = tasks.filter((t: any) => t.status === 'WAITING_APPROVAL');
      const activeTasks = tasks.filter((t: any) =>
        ['PENDING', 'APPROVED', 'QUEUED', 'IN_PROGRESS', 'TODO', 'FAILED'].includes(t.status)
      );
      const completedTasks = tasks.filter((t: any) => t.status === 'COMPLETED').slice(0, 10);
      const cancelledTasks = tasks.filter((t: any) => t.status === 'CANCELLED' || t.status === 'DISMISSED').slice(0, 10);

      res.json({
        success: true,
        data: {
          pendingApprovals,
          activeTasks,
          completedTasks,
          cancelledTasks,
          allTasks: tasks
        }
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  /**
   * POST /api/agents/tasks/:id/approve
   */
  static async approveTask(req: Request, res: Response): Promise<void> {
    try {
      const userId = (req as any).user.id;
      const taskId = req.params.id;

      if (!mongoose.Types.ObjectId.isValid(taskId)) {
        res.status(400).json({ success: false, error: 'Invalid task identifier format.' });
        return;
      }

      const userRec = await User.findById(userId).lean();
      const userName = userRec?.name || 'Farmer';

      const task = await FarmTask.findOne({ _id: taskId, user: userId });
      if (!task) {
        res.status(404).json({ success: false, error: 'Task not found' });
        return;
      }

      if (task.status !== 'WAITING_APPROVAL' && task.status !== 'PENDING') {
        res.status(409).json({
          success: false,
          error: `Task cannot be approved from current status: ${task.status}`
        });
        return;
      }

      task.status = 'APPROVED';
      task.approvalRequired = false;
      task.approvedBy = userName;
      task.progress = Math.max(task.progress || 0, 10);
      await task.save();

      // Update linked audit activity via taskId or activityId without creating duplicate rows
      const activityQuery = task.activityId
        ? { _id: task.activityId, user: userId }
        : {
            user: userId,
            $or: [
              { taskId: task._id },
              { 'action.summary': task.title, status: 'WAITING_APPROVAL' as const }
            ]
          };

      await AgentActivity.updateMany(activityQuery, {
        taskId: task._id,
        agentId: task.agentType || 'system',
        status: 'VERIFIED',
        approvedBy: userName,
        completedAt: new Date()
      });

      res.json({
        success: true,
        message: 'Agent recommendation approved and ready for execution.',
        data: task
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  /**
   * POST /api/agents/tasks/:id/reject
   */
  static async rejectTask(req: Request, res: Response): Promise<void> {
    try {
      const userId = (req as any).user.id;
      const taskId = req.params.id;

      if (!mongoose.Types.ObjectId.isValid(taskId)) {
        res.status(400).json({ success: false, error: 'Invalid task identifier format.' });
        return;
      }

      const task = await FarmTask.findOne({ _id: taskId, user: userId });
      if (!task) {
        res.status(404).json({ success: false, error: 'Task not found' });
        return;
      }

      if (task.status === 'COMPLETED' || task.status === 'CANCELLED') {
        res.status(409).json({
          success: false,
          error: `Task is already ${task.status.toLowerCase()}.`
        });
        return;
      }

      task.status = 'CANCELLED';
      task.cancelledAt = new Date();
      task.completed = false;
      await task.save();

      const activityQuery = task.activityId
        ? { _id: task.activityId, user: userId }
        : {
            user: userId,
            $or: [
              { taskId: task._id },
              { 'action.summary': task.title, status: 'WAITING_APPROVAL' as const }
            ]
          };

      await AgentActivity.updateMany(activityQuery, {
        taskId: task._id,
        agentId: task.agentType || 'system',
        status: 'REJECTED',
        completedAt: new Date()
      });

      res.json({
        success: true,
        message: 'Agent recommendation rejected.',
        data: task
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  /**
   * POST /api/agents/tasks/:id/start
   */
  static async startTask(req: Request, res: Response): Promise<void> {
    try {
      const userId = (req as any).user.id;
      const updatedTask = await AgentOrchestrator.executeTask(userId, req.params.id, 'start');
      res.json({
        success: true,
        message:
          updatedTask.status === 'COMPLETED'
            ? 'Agent task executed and completed successfully.'
            : `Task status updated to ${updatedTask.status}.`,
        data: updatedTask
      });
    } catch (err: any) {
      res.status(err.statusCode || 500).json({ success: false, error: err.message });
    }
  }

  /**
   * POST /api/agents/tasks/:id/retry
   */
  static async retryTask(req: Request, res: Response): Promise<void> {
    try {
      const userId = (req as any).user.id;
      const updatedTask = await AgentOrchestrator.executeTask(userId, req.params.id, 'retry');
      res.json({
        success: true,
        message:
          updatedTask.status === 'COMPLETED'
            ? 'Task retry succeeded.'
            : `Task retry finished with status ${updatedTask.status}.`,
        data: updatedTask
      });
    } catch (err: any) {
      res.status(err.statusCode || 500).json({ success: false, error: err.message });
    }
  }

  /**
   * POST /api/agents/tasks/:id/cancel
   */
  static async cancelTask(req: Request, res: Response): Promise<void> {
    try {
      const userId = (req as any).user.id;
      const taskId = req.params.id;

      if (!mongoose.Types.ObjectId.isValid(taskId)) {
        res.status(400).json({ success: false, error: 'Invalid task identifier format.' });
        return;
      }

      const task = await FarmTask.findOne({ _id: taskId, user: userId });
      if (!task) {
        res.status(404).json({ success: false, error: 'Task not found' });
        return;
      }

      if (task.status === 'COMPLETED' || task.status === 'CANCELLED') {
        res.status(409).json({
          success: false,
          error: `Cannot cancel a task with status ${task.status}.`
        });
        return;
      }

      task.status = 'CANCELLED';
      task.cancelledAt = new Date();
      task.completed = false;
      await task.save();

      if (task.activityId) {
        await AgentActivity.findByIdAndUpdate(task.activityId, {
          taskId: task._id,
          agentId: task.agentType || 'system',
          status: 'CANCELLED',
          completedAt: new Date()
        });
      } else {
        await AgentActivity.updateMany(
          { user: userId, taskId: task._id },
          { status: 'CANCELLED', completedAt: new Date() }
        );
      }

      res.json({
        success: true,
        message: 'Task cancelled.',
        data: task
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  /**
   * GET /api/agents/policies
   */
  static async getPolicies(req: Request, res: Response): Promise<void> {
    try {
      const userId = (req as any).user.id;
      const policy = await AgentPolicyEngine.getUserPolicy(userId);
      res.json({
        success: true,
        data: policy
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  /**
   * PUT /api/agents/policies
   */
  static async updatePolicies(req: Request, res: Response): Promise<void> {
    try {
      const userId = (req as any).user.id;
      const { autoAlertsEnabled, autoRemindersEnabled, autoTaskCreationEnabled, expertConsultationPolicy, externalActionsEnabled } = req.body;

      const policy = await AgentPolicy.findOneAndUpdate(
        { user: userId },
        {
          user: userId,
          ...(autoAlertsEnabled !== undefined && { autoAlertsEnabled }),
          ...(autoRemindersEnabled !== undefined && { autoRemindersEnabled }),
          ...(autoTaskCreationEnabled !== undefined && { autoTaskCreationEnabled }),
          ...(expertConsultationPolicy && { expertConsultationPolicy }),
          ...(externalActionsEnabled !== undefined && { externalActionsEnabled })
        },
        { upsert: true, new: true }
      );

      res.json({
        success: true,
        message: 'Agent policy preferences updated.',
        data: policy
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  /**
   * POST /api/agents/run and POST /api/agents/run/:agentId
   */
  static async triggerRun(req: Request, res: Response): Promise<void> {
    try {
      const userId = (req as any).user.id;
      const agentId = (req.params.agentId || req.body?.agentId || undefined) as string | undefined;
      const result = await AgentOrchestrator.runOrchestrator(userId, 'MANUAL_TRIGGER', undefined, agentId);

      res.json({
        success: true,
        message: agentId
          ? `Agent "${agentId}" evaluation completed.`
          : 'Agent intelligence cycle executed successfully.',
        data: result
      });
    } catch (err: any) {
      const status = /Unknown agent/i.test(err?.message || '') ? 404 : 500;
      res.status(status).json({ success: false, error: err.message });
    }
  }
}
