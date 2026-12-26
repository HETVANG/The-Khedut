import assert from 'assert';
import mongoose from 'mongoose';
import { OrganizationService } from '../services/organizationService';
import { AgentRegistry } from '../services/agents/agentRegistry';
import { AgentOrchestrator } from '../services/agents/agentOrchestrator';
import { AgentController } from '../controllers/AgentController';
import { FarmTask } from '../models/FarmTask';
import { AgentActivity } from '../models/AgentActivity';
import { CopilotContextService } from '../services/CopilotContextService';

async function runOrgAndAgentLifecycleRegressionTests() {
  console.log('--- RUNNING ORGANIZATION & AGENT LIFECYCLE REGRESSION TESTS ---');

  const userId = new mongoose.Types.ObjectId().toString();
  const otherUserId = new mongoose.Types.ObjectId().toString();

  // 1. Organization validation & duplicate submission prevention
  await assert.rejects(
    () => OrganizationService.createOrganization(userId, { name: ' ' }),
    /at least 2 characters/i,
    'Empty organization name should fail with clean validation message'
  );

  await assert.rejects(
    () => OrganizationService.createOrganization(userId, { name: 'Valid Org', type: 'INVALID_TYPE' }),
    /Invalid organization type/i,
    'Invalid organization type should fail cleanly'
  );

  const org1 = await OrganizationService.createOrganization(userId, {
    name: 'Nashik Grape Growers FPO',
    type: 'FPO',
    region: 'Maharashtra'
  });
  const org2 = await OrganizationService.createOrganization(userId, {
    name: 'Nashik Grape Growers FPO',
    type: 'FPO',
    region: 'Maharashtra'
  });
  assert.ok(org1.id, 'Organization ID returned');
  assert.strictEqual(org1.id, org2.id, 'Rapid duplicate submission within cooldown returns idempotent existing org');
  console.log('[PASS] Organization creation validation & duplicate-submit guard verified');

  // 2. All 5 AI Agents metadata & real context availability
  const agents = AgentRegistry.getAllAgents();
  assert.strictEqual(agents.length, 5, 'Exactly 5 specialized AI agents registered');

  const incompleteContext = {
    farm: { id: null, name: '' },
    weather: { available: false },
    disease: { available: false },
    market: { available: false },
    cropCycles: []
  };
  const richContext = {
    farm: { id: new mongoose.Types.ObjectId().toString(), name: 'Sahyadri Plot' },
    weather: { available: true, tempCelsius: 31, rainProbability: 15 },
    disease: { available: true, latestDiagnosis: { disease: 'Leaf Rust', severity: 'moderate', crop: 'Wheat' } },
    market: { available: true, avgPrice: 2800, commodity: 'Wheat', unit: 'Qtl', marketName: 'Nashik' },
    cropCycles: [{ id: 'c1', cropName: 'Wheat', currentStage: 'Tillering' }]
  };

  for (const agent of agents) {
    assert.ok(agent.purpose && agent.purpose.length > 10, `${agent.id} defines purpose`);
    assert.ok(Array.isArray(agent.capabilities) && agent.capabilities.length > 0, `${agent.id} defines capabilities`);
    assert.ok(typeof agent.checkAvailability === 'function', `${agent.id} checks real availability`);

    const lowStatus = agent.checkAvailability!(incompleteContext);
    assert.strictEqual(lowStatus.status, 'UNAVAILABLE', `${agent.id} reports UNAVAILABLE when farm/context absent`);

    const activeStatus = agent.checkAvailability!(richContext);
    assert.strictEqual(activeStatus.status, 'ACTIVE', `${agent.id} reports ACTIVE when real telemetry exists`);
  }
  console.log('[PASS] All 5 AI Agents real status, purpose, capabilities, and context checks verified');

  // 3. Task execution lifecycle & invalid ObjectId / unauthorized isolation checks (stubbed DB layer)
  const taskId = new mongoose.Types.ObjectId();
  const farmId = new mongoose.Types.ObjectId();
  const activityId = new mongoose.Types.ObjectId();

  const mockTaskDoc: any = {
    _id: taskId,
    user: userId,
    farm: farmId,
    title: 'Inspect Wheat for Leaf Rust',
    reason: 'Pathology check',
    priority: 'medium',
    dueDate: '2026-12-25',
    status: 'APPROVED',
    progress: 10,
    completed: false,
    agentType: 'crop_health',
    activityId,
    retryCount: 0,
    failureReason: null,
    executionSummary: null,
    approvedBy: 'Ramesh',
    save: async function () { return this; }
  };

  const origFindOne = FarmTask.findOne;
  const origActivityUpdate = AgentActivity.findByIdAndUpdate;
  const origGetFarmContext = CopilotContextService.getFarmContext;

  const updatedActivities: any[] = [];

  (FarmTask as any).findOne = async (query: any) => {
    if (String(query.user) !== userId) return null;
    if (String(query._id) === taskId.toString()) return mockTaskDoc;
    return null;
  };
  (AgentActivity as any).findByIdAndUpdate = async (id: any, update: any) => {
    updatedActivities.push({ id: id.toString(), update });
    return {};
  };
  (CopilotContextService as any).getFarmContext = async () => richContext;

  try {
    // 3a. Unauthorized user cannot start another farmer's task
    await assert.rejects(
      () => AgentOrchestrator.executeTask(otherUserId, taskId.toString(), 'start'),
      (err: any) => err.statusCode === 404,
      'Other user must not start task belonging to another farmer'
    );

    // 3b. Invalid ObjectId produces clean 400 error (not unhandled CastError)
    await assert.rejects(
      () => AgentOrchestrator.executeTask(userId, 'not-an-object-id', 'start'),
      (err: any) => err.statusCode === 400,
      'Invalid ObjectId rejects cleanly with status 400'
    );

    // 3c. Approved task transitions through QUEUED -> IN_PROGRESS -> COMPLETED and updates linked audit activity
    const completed = await AgentOrchestrator.executeTask(userId, taskId.toString(), 'start');
    assert.strictEqual(completed.status, 'COMPLETED');
    assert.strictEqual(completed.progress, 100);
    assert.strictEqual(completed.completed, true);
    assert.ok(completed.executionSummary && completed.executionSummary.includes('Crop Health Agent'));
    assert.strictEqual(updatedActivities.length, 1);
    assert.strictEqual(updatedActivities[0].update.taskId.toString(), taskId.toString());
    assert.strictEqual(updatedActivities[0].update.status, 'VERIFIED');

    // 3d. Starting already completed task fails with 409 Conflict
    await assert.rejects(
      () => AgentOrchestrator.executeTask(userId, taskId.toString(), 'start'),
      (err: any) => err.statusCode === 409,
      'Duplicate execution on COMPLETED task is prevented'
    );

    // 3e. Simulating FAILED -> RETRY -> COMPLETED transition
    mockTaskDoc.status = 'FAILED';
    mockTaskDoc.completed = false;
    mockTaskDoc.failureReason = 'Temporary error';
    const retried = await AgentOrchestrator.executeTask(userId, taskId.toString(), 'retry');
    assert.strictEqual(retried.status, 'COMPLETED');
    assert.strictEqual(retried.retryCount, 1);
    assert.strictEqual(retried.failureReason, null);

    // 3f. Waiting approval cannot be started directly without farmer approval
    mockTaskDoc.status = 'WAITING_APPROVAL';
    await assert.rejects(
      () => AgentOrchestrator.executeTask(userId, taskId.toString(), 'start'),
      (err: any) => err.statusCode === 403,
      'Task waiting for approval requires explicit approval before start'
    );

    // 3g. Controller cancelTask invalid-ID returns clean HTTP 400
    let capturedStatus = 200;
    let capturedBody: any = null;
    const mockRes: any = {
      status(code: number) {
        capturedStatus = code;
        return this;
      },
      json(body: any) {
        capturedBody = body;
      }
    };
    await AgentController.cancelTask(
      { user: { id: userId }, params: { id: 'bad-id' } } as any,
      mockRes
    );
    assert.strictEqual(capturedStatus, 400);
    assert.strictEqual(capturedBody.success, false);

    console.log('[PASS] Task state machine, authorization, audit linkage & invalid transition guards verified');
  } finally {
    (FarmTask as any).findOne = origFindOne;
    (AgentActivity as any).findByIdAndUpdate = origActivityUpdate;
    (CopilotContextService as any).getFarmContext = origGetFarmContext;
  }

  console.log('\n=== ORGANIZATION & AGENT LIFECYCLE REGRESSION SUITE: ALL PASSED ===');
}

runOrgAndAgentLifecycleRegressionTests()
  .then(() => process.exit(0))
  .catch(err => {
    console.error('REGRESSION SUITE FAILURE:', err);
    process.exit(1);
  });
