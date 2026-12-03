import { SystemSettings } from '../types';

// Shown until GET /api/settings answers (then replaced by the real values).
export const DEFAULT_SETTINGS: SystemSettings = {
  heartbeatTimeoutSec: 90,
  internetTestPeriodSec: 60,
  emailEnabled: true,
  emailRecipients: [],
  escalateAfterMin: 15,
  brokerHost: 'mqtt.campus-av.local',
  brokerPort: 8883,
  brokerTls: true,
  themePreference: 'light',
};
