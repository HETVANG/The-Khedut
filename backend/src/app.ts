import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { errorHandler } from './middleware/errorHandler';

// Import Routers
import authRoutes from './routes/authRoutes';
import cropRoutes from './routes/cropRoutes';
import diseaseRoutes from './routes/diseaseRoutes';
import weatherRoutes from './routes/weatherRoutes';
import marketRoutes from './routes/marketRoutes';
import expenseRoutes from './routes/expenseRoutes';
import forumRoutes from './routes/forumRoutes';
import communityRoutes from './routes/communityRoutes';
import appointmentRoutes from './routes/appointmentRoutes';
import reportRoutes from './routes/reportRoutes';
import schemeRoutes from './routes/schemeRoutes';
import chatbotRoutes from './routes/chatbotRoutes';
import billingRoutes from './routes/billingRoutes';
import paymentRoutes from './routes/paymentRoutes';
import adminRoutes from './routes/adminRoutes';
import videoConsultationRoutes from './routes/videoConsultationRoutes';
import copilotRoutes from './routes/copilotRoutes';
import predictiveRoutes from './routes/predictiveRoutes';
import irrigationRoutes from './routes/irrigationRoutes';
import cropCycleRoutes from './routes/cropCycleRoutes';
import agentRoutes from './routes/agentRoutes';
import regionRoutes from './routes/regionRoutes';
import knowledgeRoutes from './routes/knowledgeRoutes';
import knowledgeGraphRoutes from './routes/knowledgeGraphRoutes';
import decisionRoutes from './routes/decisionRoutes';
import notificationRoutes from './routes/notificationRoutes';
import proactiveRoutes from './routes/proactiveRoutes';
import multiFarmRoutes from './routes/multiFarmRoutes';
import organizationRoutes from './routes/organizationRoutes';
import marketplaceRoutes from './routes/marketplaceRoutes';
import providerRoutes from './routes/providerRoutes';
import partnerRoutes from './routes/partnerRoutes';
import productIntelligenceRoutes from './routes/productIntelligenceRoutes';
import onboardingRoutes from './routes/onboardingRoutes';
import growthRoutes from './routes/growthRoutes';
import successRoutes from './routes/successRoutes';
import outcomeRoutes from './routes/outcomeRoutes';
import automationRoutes from './routes/automationRoutes';
import aiRoutes from './routes/aiRoutes';
import supportRoutes from './routes/supportRoutes';
import { requestIdMiddleware } from './middleware/requestIdMiddleware';
import { ObservabilityService } from './services/observabilityService';
import { AgentOrchestrator } from './services/agents/agentOrchestrator';
import { authenticate } from './middleware/auth';
import { PaymentController } from './controllers/PaymentController';
import { noSqlSanitizer } from './middleware/sanitize';
import { generalLimiter, paymentLimiter } from './middleware/rateLimiters';

// Initialize Agent Orchestrator event listeners
AgentOrchestrator.init();

const app = express();

// Trust single proxy hop for Render reverse proxy setup (must be set before express-rate-limit)
app.set('trust proxy', 1);

// Security Middlewares
app.use(helmet({
  crossOriginEmbedderPolicy: false,
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  frameguard: { action: 'sameorigin' },
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  hsts: process.env.NODE_ENV === 'production' ? { maxAge: 31536000, includeSubDomains: true, preload: true } : false
}));
app.use(requestIdMiddleware);
app.use(cors({
  origin: (origin, callback) => {
    const envOrigins = [
      process.env.CLIENT_URL,
      process.env.FRONTEND_URL,
      process.env.APP_URL,
      process.env.ALLOWED_ORIGINS
    ]
      .filter(Boolean)
      .flatMap(val => (val as string).split(','))
      .map(s => s.trim().replace(/\/$/, ''))
      .filter(Boolean);

    const defaultOrigins = [
      'http://localhost:5173',
      'http://localhost:3000',
      'http://127.0.0.1:5173',
      'http://127.0.0.1:3000',
      'https://localhost',
      'http://localhost',
      'capacitor://localhost',
      'ionic://localhost',
      'https://the-khedut-jet.vercel.app',
      'https://the-khedut.vercel.app',
      'https://thekhedut.vercel.app',
      'https://thekhedut.app',
      'https://www.thekhedut.app',
      'https://the-khedut.com',
      'https://www.the-khedut.com',
      'https://thekhedut.com',
      'https://www.thekhedut.com',
      'https://krishi-mitra-ai-henna.vercel.app',
      'https://krishimitra-ai.vercel.app',
      'https://krishimitra.vercel.app'
    ];

    const allowedOrigins = Array.from(new Set([...envOrigins, ...defaultOrigins]));

    if (!origin) {
      return callback(null, true);
    }

    const normalizedOrigin = origin.replace(/\/$/, '');
    const isCapacitorOrigin =
      normalizedOrigin === 'https://localhost' ||
      normalizedOrigin === 'http://localhost' ||
      normalizedOrigin === 'capacitor://localhost' ||
      normalizedOrigin.startsWith('capacitor://') ||
      normalizedOrigin.startsWith('ionic://');

    // Allow all official project Vercel deployments (including branch/preview URLs)
    const isVercelDeployment = /^https:\/\/(the-khedut|thekhedut|krishi-mitra|krishimitra)[a-z0-9-]*\.vercel\.app$/.test(normalizedOrigin);

    const isAllowed =
      allowedOrigins.includes(normalizedOrigin) ||
      isCapacitorOrigin ||
      isVercelDeployment ||
      (process.env.NODE_ENV === 'development') ||
      (process.env.NODE_ENV === 'test');

    if (isAllowed) {
      callback(null, true);
    } else {
      console.warn(`[CORS Warning] Rejected unauthorized origin: ${origin}`);
      callback(null, false);
    }
  },
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: [
    'Content-Type',
    'Authorization',
    'X-Requested-With',
    'Accept',
    'X-Request-Id',
    'Accept-Language',
    'Cache-Control',
    'Pragma'
  ],
  exposedHeaders: ['Retry-After', 'X-Request-Id'],
  credentials: true
}));

// Rate Limiter to guard against DOS (Tier 1: General API)
app.use('/api', generalLimiter);

// Request Parsing
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ limit: '10mb', extended: true }));

// NoSQL Injection Sanitizer (Strips recursive $ and . operator keys)
app.use(noSqlSanitizer);

// Binding Routes
app.use('/api/auth', authRoutes);
app.use('/api/crops', cropRoutes);
app.use('/api/diseases', diseaseRoutes);
app.use('/api/weather', weatherRoutes);
app.use('/api/market', marketRoutes);
app.use('/api/mandi', marketRoutes);
app.use('/api/expenses', expenseRoutes);
app.use('/api/forum', forumRoutes);
app.use('/api/community', communityRoutes);
app.use('/api/appointments', appointmentRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/schemes', schemeRoutes);
app.use('/api/chatbot', chatbotRoutes);
app.use('/api/copilot', copilotRoutes);
app.use('/api/predictions', predictiveRoutes);
app.use('/api/irrigation', irrigationRoutes);
app.use('/api/crop-cycles', cropCycleRoutes);
app.use('/api/agents', agentRoutes);
app.use('/api/regions', regionRoutes);
app.use('/api/knowledge', knowledgeRoutes);
app.use('/api/knowledge-graph', knowledgeGraphRoutes);
app.use('/api/decisions', decisionRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/proactive', proactiveRoutes);
app.use('/api', multiFarmRoutes);
app.use('/api/organizations', organizationRoutes);
app.use('/api/marketplace', marketplaceRoutes);
app.use('/api/admin/providers', providerRoutes);
app.use('/api/admin/partners', partnerRoutes);
app.use('/api/product-intelligence', productIntelligenceRoutes);
app.use('/api/onboarding', onboardingRoutes);
app.use('/api/growth', growthRoutes);
app.use('/api/share', growthRoutes);
app.use('/api/success', successRoutes);
app.use('/api/outcomes', outcomeRoutes);
app.use('/api/automation', automationRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/billing', billingRoutes);
app.use('/api/payments', paymentRoutes);
app.post('/api/create-order', authenticate, paymentLimiter, PaymentController.createOrder);
app.post('/api/verify-payment', authenticate, paymentLimiter, PaymentController.verify);
app.use('/api/admin', adminRoutes);
app.use('/api/video-consultation', videoConsultationRoutes);
app.use('/api/support', supportRoutes);

// Production Root & Health Endpoints
app.get('/', (req, res) => {
  res.status(200).json({
    status: 'online',
    service: 'THE KHEDUT API Server',
    environment: process.env.NODE_ENV || 'development',
    timestamp: new Date().toISOString()
  });
});

app.head('/', (req, res) => {
  res.status(200).end();
});

app.get('/health', (req, res) => {
  const telemetry = ObservabilityService.getTelemetry();
  res.json({ success: true, telemetry });
});

app.get('/health/live', (req, res) => {
  res.status(200).json({ status: 'live', uptime: process.uptime(), timestamp: new Date() });
});

app.get('/health/ready', (req, res) => {
  const telemetry = ObservabilityService.getTelemetry();
  if (telemetry.status === 'UNAVAILABLE') {
    return res.status(503).json({ status: 'not_ready', telemetry });
  }
  res.status(200).json({ status: 'ready', telemetry });
});

// 404 handler for unrecognized routes
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: `Cannot ${req.method} ${req.originalUrl}`
  });
});

// Centralized error handler
app.use(errorHandler);

export default app;
