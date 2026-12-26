import { Schema, model } from 'mongoose';

const FarmTaskSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    farm: { type: Schema.Types.ObjectId, ref: 'Farm', required: true, index: true },
    title: { type: String, required: true, trim: true },
    reason: { type: String, required: true, trim: true },
    priority: { type: String, enum: ['high', 'medium', 'low'], default: 'medium' },
    durationMinutes: { type: Number, default: 30 },
    dueDate: { type: String, required: true }, // Format YYYY-MM-DD
    planType: { type: String, enum: ['daily', 'weekly'], default: 'daily', index: true },
    completed: { type: Boolean, default: false },
    category: { type: String, enum: ['irrigation', 'fertilizer', 'disease_check', 'weather_prep', 'market', 'general'], default: 'general' },
    // Agentic automation extensions
    status: {
      type: String,
      enum: [
        'PENDING',
        'APPROVED',
        'QUEUED',
        'IN_PROGRESS',
        'COMPLETED',
        'FAILED',
        'CANCELLED',
        'WAITING_APPROVAL',
        'TODO',
        'DISMISSED'
      ],
      default: 'PENDING',
      index: true
    },
    progress: { type: Number, default: 0, min: 0, max: 100 },
    approvalRequired: { type: Boolean, default: false },
    approvedBy: { type: String, default: null },
    agentType: { type: String, default: null },
    cropCycleId: { type: Schema.Types.ObjectId, ref: 'CropCycle', default: null },
    activityId: { type: Schema.Types.ObjectId, ref: 'AgentActivity', default: null },
    actionTool: { type: String, default: null },
    actionParameters: { type: Schema.Types.Mixed, default: null },
    executionSummary: { type: String, default: null },
    failureReason: { type: String, default: null },
    startedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    cancelledAt: { type: Date, default: null },
    retryCount: { type: Number, default: 0 },
    evidence: { type: Schema.Types.Mixed, default: null },
    explanation: { type: String, default: null }
  },
  { timestamps: true }
);

FarmTaskSchema.index({ farm: 1, user: 1, status: 1 });
FarmTaskSchema.index({ farm: 1, completed: 1, createdAt: -1 });

export const FarmTask = model('FarmTask', FarmTaskSchema);
