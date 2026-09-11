import { reconcileService } from '../../services/reconcile.service.js';
import type { RailReconcileJob } from '../types.js';

export async function processRailReconcile(_job: RailReconcileJob): Promise<void> {
  await reconcileService.sweep();
}