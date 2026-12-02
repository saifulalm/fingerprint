// Sync routes — menu Sinkronisasi (overview, riwayat, backfill, pengaturan).
import { Router } from 'express';
import {
  getOverview,
  getHistory,
  postRunNow,
  getSettings,
  putSettings,
  postProbe,
  deleteJob,
} from '../controllers/syncController.js';
import { asyncHandler } from '../middleware/asyncHandler.js';

const router = Router();

router.get('/overview', asyncHandler(getOverview));
router.get('/history', asyncHandler(getHistory));
router.delete('/history/:id', asyncHandler(deleteJob));
router.post('/run', asyncHandler(postRunNow));
router.get('/settings', asyncHandler(getSettings));
router.put('/settings', asyncHandler(putSettings));
router.post('/probe', asyncHandler(postProbe));

export default router;
