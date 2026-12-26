import dotenv from 'dotenv';
// Load environment variables before importing app and db
dotenv.config();

import dns from 'dns';
// Resolve MongoDB Atlas SRV connection strings via Cloudflare and Google DNS
try {
  dns.setServers(['1.1.1.1', '8.8.8.8']);
} catch (dnsErr) {
  console.warn('[DNS Config Warning] Failed to set public DNS servers:', dnsErr);
}

import app from './app';
import { connectDB } from './config/db';
import { marketSyncService } from './services/MarketSyncService';
import { EnvValidator } from './config/envValidator';
import { DiseaseIntelligenceService } from './services/disease/diseaseIntelligenceService';

const PORT = process.env.PORT || 5000;

const startServer = async () => {
  try {
    // Validate required environment configurations before connecting to database
    EnvValidator.auditStartup();

    await connectDB();

    const server = app.listen(PORT, () => {
      console.log(`[Server] THE KHEDUT Server listening on port ${PORT}`);
      console.log(`[Server] Environment: ${process.env.NODE_ENV || 'development'}`);
    });

    try {
      marketSyncService.scheduleDailySync();
      marketSyncService.syncLatestPrices().catch(syncErr => {
        console.warn('[Server] Initial background market sync failed:', syncErr);
      });
    } catch (syncErr) {
      console.warn('[Server] Market sync initialization failed. The app will continue running.', syncErr);
    }

    // Periodic 7-day retention cleanup for expired disease scans and orphaned images
    const runScanRetentionSweep = () => {
      DiseaseIntelligenceService.cleanupExpiredScans().catch(err => {
        console.warn('[Server] Disease scan retention cleanup warning:', err);
      });
    };
    runScanRetentionSweep();
    const scanRetentionTimer = setInterval(runScanRetentionSweep, 6 * 60 * 60 * 1000);
    if (typeof scanRetentionTimer.unref === 'function') {
      scanRetentionTimer.unref();
    }

    process.on('SIGTERM', () => {
      console.log('[Server] SIGTERM received. Shutting down server gracefully...');
      server.close(() => {
        console.log('[Server] Closed remaining connections. Exiting process.');
        process.exit(0);
      });
    });

    process.on('unhandledRejection', (reason, promise) => {
      console.error(`[Server Error] Unhandled Promise Rejection at: ${promise}, reason: ${reason}`);
    });
  } catch (err) {
    console.error('[Server Bootstrap Error] Database connection failed. Express server will not start:', err);
    process.exit(1);
  }
};

startServer();
