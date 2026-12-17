/**
 * Imported first by tree.worker.ts, so the network is off before any other worker code
 * runs (ES modules run their imports in order).
 */
import { lockNetwork } from './lock-network';

lockNetwork(self);
