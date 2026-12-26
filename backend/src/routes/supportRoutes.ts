import { Router } from 'express';
import { SupportController } from '../controllers/SupportController';
import { supportLimiter } from '../middleware/rateLimiters';

const router = Router();

router.post('/contact', supportLimiter, SupportController.submitContact);

export default router;
