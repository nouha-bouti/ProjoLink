import {
  AccountPermissions,
  AlertItem,
  AuditLogItem,
  BaseRole,
  BuildingId,
  CommandLogItem,
  IncidentRecord,
  Language,
  MqttMessage,
  RoleDefinition,
  Room,
  SystemSettings,
  TimelineBlock,
  UserAccount,
} from '../types';

const BUILDING_NAMES: Record<BuildingId, string> = {
  S: 'Science Wing',
  A: 'Amphitheaters',
  B: 'Business Hall',
  C: 'Computer Labs',
};

const PROJECTOR_MODELS = [
  'Epson EB-2250U',
  'Panasonic PT-VMZ50',
  'BenQ MH733',
  'Christie DHD630-GS',
  'Epson EB-L630U',
];

function buildTimeline24h(
  faultTarget: 'none' | 'projector_recent' | 'internet_recent' | 'brief_dip',
  hasLiveSession: boolean
): TimelineBlock[] {
  const blocks: TimelineBlock[] = [];
  for (let h = 0; h < 24; h++) {
    const isClassHour = (h >= 8 && h <= 12) || (h >= 14 && h <= 17);
    const sessionActive = hasLiveSession && h === 23 ? 'active' : isClassHour && h % 2 === 0 ? 'active' : 'idle';

    let gateway: 'ok' | 'fault' = 'ok';
    let internet: 'ok' | 'fault' = 'ok';
    let projector: 'ok' | 'fault' = 'ok';

    if (faultTarget === 'projector_recent' && h >= 21) {
      projector = 'fault';
    } else if (faultTarget === 'internet_recent' && h >= 22) {
      internet = 'fault';
    } else if (faultTarget === 'brief_dip' && h === 15) {
      internet = 'fault';
    }

    blocks.push({
      hour: h,
      gateway,
      internet,
      projector,
      session: sessionActive,
    });
  }
  return blocks;
}

interface RoomSeed {
  id: string;
  building: BuildingId;
  floor: number;
  live: boolean;
  fault?: 'projector' | 'internet';
  mapPos: { x: number; y: number; w: number; h: number };
}

const ROOM_SEEDS: RoomSeed[] = [
  // Building S (16 rooms across floors 0..3)
  { id: 'S01', building: 'S', floor: 0, live: true, mapPos: { x: 6, y: 12, w: 20, h: 32 } },
  { id: 'S02', building: 'S', floor: 0, live: false, mapPos: { x: 29, y: 12, w: 20, h: 32 } },
  { id: 'S03', building: 'S', floor: 0, live: false, mapPos: { x: 52, y: 12, w: 20, h: 32 } },
  { id: 'S04', building: 'S', floor: 0, live: true, mapPos: { x: 75, y: 12, w: 19, h: 32 } },
  { id: 'S05', building: 'S', floor: 0, live: false, mapPos: { x: 6, y: 58, w: 28, h: 28 } },
  { id: 'S06', building: 'S', floor: 0, live: false, mapPos: { x: 38, y: 58, w: 28, h: 28 } },
  { id: 'S07', building: 'S', floor: 1, live: false, mapPos: { x: 6, y: 12, w: 20, h: 32 } },
  { id: 'S08', building: 'S', floor: 1, live: true, mapPos: { x: 29, y: 12, w: 20, h: 32 } },
  { id: 'S09', building: 'S', floor: 1, live: false, mapPos: { x: 52, y: 12, w: 20, h: 32 } },
  { id: 'S10', building: 'S', floor: 1, live: false, mapPos: { x: 75, y: 12, w: 19, h: 32 } },
  { id: 'S11', building: 'S', floor: 1, live: false, mapPos: { x: 6, y: 58, w: 42, h: 28 } },
  { id: 'S12', building: 'S', floor: 1, live: false, fault: 'projector', mapPos: { x: 52, y: 58, w: 42, h: 28 } },
  { id: 'S13', building: 'S', floor: 2, live: true, mapPos: { x: 8, y: 16, w: 26, h: 30 } },
  { id: 'S14', building: 'S', floor: 2, live: false, mapPos: { x: 38, y: 16, w: 26, h: 30 } },
  { id: 'S15', building: 'S', floor: 2, live: false, mapPos: { x: 68, y: 16, w: 26, h: 30 } },
  { id: 'S16', building: 'S', floor: 3, live: false, mapPos: { x: 14, y: 22, w: 72, h: 52 } },

  // Building A (10 rooms)
  { id: 'A01', building: 'A', floor: 0, live: true, mapPos: { x: 6, y: 14, w: 42, h: 34 } },
  { id: 'A02', building: 'A', floor: 0, live: false, mapPos: { x: 52, y: 14, w: 42, h: 34 } },
  { id: 'A03', building: 'A', floor: 0, live: false, mapPos: { x: 6, y: 56, w: 28, h: 30 } },
  { id: 'A04', building: 'A', floor: 0, live: false, mapPos: { x: 37, y: 56, w: 28, h: 30 } },
  { id: 'A05', building: 'A', floor: 1, live: true, mapPos: { x: 8, y: 14, w: 39, h: 34 } },
  { id: 'A06', building: 'A', floor: 1, live: false, mapPos: { x: 53, y: 14, w: 39, h: 34 } },
  { id: 'A07', building: 'A', floor: 1, live: false, mapPos: { x: 8, y: 56, w: 39, h: 30 } },
  { id: 'A08', building: 'A', floor: 2, live: false, mapPos: { x: 12, y: 18, w: 36, h: 60 } },
  { id: 'A09', building: 'A', floor: 2, live: false, mapPos: { x: 52, y: 18, w: 36, h: 60 } },
  { id: 'A10', building: 'A', floor: 3, live: false, mapPos: { x: 18, y: 20, w: 64, h: 56 } },

  // Building B (8 rooms)
  { id: 'B01', building: 'B', floor: 0, live: false, mapPos: { x: 6, y: 14, w: 28, h: 34 } },
  { id: 'B02', building: 'B', floor: 0, live: false, mapPos: { x: 37, y: 14, w: 28, h: 34 } },
  { id: 'B03', building: 'B', floor: 1, live: false, mapPos: { x: 6, y: 14, w: 42, h: 34 } },
  { id: 'B04', building: 'B', floor: 1, live: false, fault: 'internet', mapPos: { x: 52, y: 14, w: 42, h: 34 } },
  { id: 'B05', building: 'B', floor: 1, live: false, mapPos: { x: 6, y: 56, w: 42, h: 30 } },
  { id: 'B06', building: 'B', floor: 2, live: true, mapPos: { x: 10, y: 18, w: 38, h: 58 } },
  { id: 'B07', building: 'B', floor: 2, live: false, mapPos: { x: 52, y: 18, w: 38, h: 58 } },
  { id: 'B08', building: 'B', floor: 3, live: false, mapPos: { x: 15, y: 20, w: 70, h: 56 } },

  // Building C (6 rooms)
  { id: 'C01', building: 'C', floor: 0, live: false, mapPos: { x: 8, y: 14, w: 40, h: 34 } },
  { id: 'C02', building: 'C', floor: 0, live: false, mapPos: { x: 52, y: 14, w: 40, h: 34 } },
  { id: 'C03', building: 'C', floor: 1, live: false, mapPos: { x: 8, y: 56, w: 40, h: 30 } },
  { id: 'C04', building: 'C', floor: 1, live: false, mapPos: { x: 52, y: 56, w: 40, h: 30 } },
  { id: 'C05', building: 'C', floor: 2, live: false, mapPos: { x: 14, y: 20, w: 34, h: 56 } },
  { id: 'C06', building: 'C', floor: 2, live: false, mapPos: { x: 52, y: 20, w: 34, h: 56 } },
];

export const INITIAL_ROOMS: Room[] = ROOM_SEEDS.map((seed, idx) => {
  const isS12 = seed.id === 'S12';
  const isB04 = seed.id === 'B04';
  const model = PROJECTOR_MODELS[idx % PROJECTOR_MODELS.length];
  const connectionMode = idx % 3 === 0 ? 'Wi-Fi client' : 'Ethernet';

  return {
    id: seed.id,
    name: `Room ${seed.id}`,
    building: seed.building,
    buildingName: BUILDING_NAMES[seed.building],
    floor: seed.floor,
    leds: {
      gateway: 'ok',
      internet: seed.fault === 'internet' ? 'fault' : 'ok',
      projector: seed.fault === 'projector' ? 'fault' : 'ok',
      session: seed.live ? 'active' : 'idle',
    },
    gatewayVersion: idx % 5 === 0 ? 'v2.3.8' : 'v2.4.1',
    lastUpdate: idx % 5 === 0 ? '2026-11-12' : '2026-11-21',
    lastHeartbeatSec: isS12 ? 9 : isB04 ? 14 : 4 + (idx % 18),
    latencyMs: isB04 ? 0 : 11 + (idx % 19),
    wifiSignalDbm: -48 - (idx % 18),
    wifiChannel: [1, 6, 11, 36, 44][idx % 5],
    wifiSsid: `Campus-Proj-${seed.id}`,
    internetTest: isB04 ? 'DNS timeout' : idx % 2 === 0 ? 'Pass (18 ms)' : 'Pass (22 ms)',
    projectorReachable: isS12 ? 'No reply on PJLink (port 4352)' : 'PJLink OK · Lamp warm',
    projectorModel: model,
    connectionMode,
    pjlinkSupported: true,
    faultSinceMin: isS12 ? 6 : isB04 ? 11 : undefined,
    diagnosisHeadline: isS12
      ? 'The gateway is fine; the projector stopped answering 6 min ago.'
      : isB04
      ? 'The gateway and projector are reachable locally, but campus uplink DNS timed out 11 min ago.'
      : seed.live
      ? 'Presentation in progress. Gateway, campus Internet, and projector are steady.'
      : 'All four checks are quiet and healthy. Ready for the next class.',
    diagnosisNextStep: isS12
      ? 'Re-test the projector link or check if the classroom breaker/cable at the ceiling mount was switched off.'
      : isB04
      ? 'Re-run the Internet test from here; if DNS still fails, inspect the floor switch port in B1.'
      : 'No action needed.',
    events: isS12
      ? [
          { id: 'e1', time: '10:42', title: 'Projector not answering (PJLink check failed)', kind: 'fault' },
          { id: 'e2', time: '10:35', title: 'Teacher session ended cleanly', kind: 'session' },
          { id: 'e3', time: '09:15', title: 'Teacher session started (Wi-Fi client)', kind: 'session' },
          { id: 'e4', time: '08:02', title: 'Daily morning self-test passed', kind: 'recovery' },
          { id: 'e5', time: 'Yesterday', title: 'Gateway firmware updated to v2.4.1', kind: 'command' },
        ]
      : isB04
      ? [
          { id: 'e1', time: '10:37', title: 'Campus Internet check timed out (DNS)', kind: 'fault' },
          { id: 'e2', time: '10:12', title: 'Session ended · 42 min duration', kind: 'session' },
          { id: 'e3', time: '09:30', title: 'Session started on Campus-Proj-B04', kind: 'session' },
          { id: 'e4', time: '08:00', title: 'Morning heartbeat steady', kind: 'recovery' },
          { id: 'e5', time: 'Yesterday', title: 'Uplink brief dip (14 s) auto-recovered', kind: 'recovery' },
        ]
      : [
          { id: 'e1', time: seed.live ? '10:15' : '09:50', title: seed.live ? 'Live presentation started' : 'Previous session closed cleanly', kind: 'session' },
          { id: 'e2', time: '08:05', title: 'Morning Internet & PJLink check passed', kind: 'recovery' },
          { id: 'e3', time: 'Yesterday', title: 'Routine MQTT keepalive verified', kind: 'command' },
        ],
    timeline24h: buildTimeline24h(
      isS12 ? 'projector_recent' : isB04 ? 'internet_recent' : idx === 3 ? 'brief_dip' : 'none',
      seed.live
    ),
    mapPos: seed.mapPos,
  };
});

export const INITIAL_ALERTS: AlertItem[] = [
  {
    id: 'ALT-1042',
    roomId: 'S12',
    title: 'Projector not answering',
    detail: 'Gateway S12 is online and Internet is steady, but the Epson EB-2250U stopped replying on Ethernet.',
    severity: 'critical',
    status: 'active',
    openedAt: '10:42',
    durationMinutes: 6,
    notes: '',
    ledsSnapshot: { gateway: 'ok', internet: 'ok', projector: 'fault', session: 'idle' },
    suggestedFix: 'Run a projector re-test; if unreachable, inspect ceiling AC power or Ethernet patch in S12.',
  },
  {
    id: 'ALT-1037',
    roomId: 'B04',
    title: 'Campus Internet lost during standby',
    detail: 'Gateway B04 cannot resolve campus DNS while local Wi-Fi AP and projector remain reachable.',
    severity: 'warning',
    status: 'active',
    openedAt: '10:37',
    durationMinutes: 11,
    notes: 'Teachers can still cast locally, but cloud slides will stall.',
    ledsSnapshot: { gateway: 'ok', internet: 'fault', projector: 'ok', session: 'idle' },
    suggestedFix: 'Re-run Internet test and verify VLAN 42 uplink on Business Hall Floor 1 switch.',
  },
  {
    id: 'ALT-0918',
    roomId: 'A04',
    title: 'Brief Wi-Fi channel interference',
    detail: 'Packet retry spike lasted 38 seconds on channel 6; technician switched gateway to channel 36.',
    severity: 'warning',
    status: 'acknowledged',
    openedAt: '09:18',
    durationMinutes: 14,
    assignedTo: 'Nadia Mansouri',
    notes: 'Monitoring channel 36 stability until noon.',
    ledsSnapshot: { gateway: 'ok', internet: 'ok', projector: 'ok', session: 'idle' },
    suggestedFix: 'Keep on 5 GHz channel 36 and verify RSSI stays above -60 dBm.',
  },
  {
    id: 'ALT-0811',
    roomId: 'S04',
    title: 'Projector standby wake delay',
    detail: 'Projector took 19 seconds to answer after morning wake-on-LAN; recovered automatically.',
    severity: 'warning',
    status: 'resolved',
    openedAt: '08:11',
    durationMinutes: 3,
    assignedTo: 'Karim Benali',
    notes: 'Lamp warm-up threshold adjusted to 25 s.',
    ledsSnapshot: { gateway: 'ok', internet: 'ok', projector: 'ok', session: 'idle' },
    suggestedFix: 'Resolved — no further action.',
  },
];

export const INITIAL_INCIDENTS: IncidentRecord[] = [
  {
    id: 'INC-47',
    roomId: 'S12',
    faultType: 'Projector not answering',
    startedAt: 'Today · 10:42',
    dateISO: '2026-11-25',
    detectedAfterSec: 16,
    recoveredAfterMin: 0,
    durationMin: 6,
    resolvedBy: 'Open',
    timeline: [
      { time: '10:42:04', label: 'PJLink status poll timed out (attempt 1/3)', kind: 'info' },
      { time: '10:42:20', label: 'Fault confirmed after 16 s · LED 3 turned red', kind: 'fault' },
      { time: '10:42:21', label: 'Alert dispatched to Karim Benali', kind: 'info' },
    ],
  },
  {
    id: 'INC-46',
    roomId: 'B04',
    faultType: 'Internet drop',
    startedAt: 'Today · 10:37',
    dateISO: '2026-11-25',
    detectedAfterSec: 21,
    recoveredAfterMin: 0,
    durationMin: 11,
    resolvedBy: 'Open',
    timeline: [
      { time: '10:37:00', label: 'Uplink probe failed DNS resolution', kind: 'info' },
      { time: '10:37:21', label: 'Internet LED switched to fault · local projection kept alive', kind: 'fault' },
    ],
  },
  {
    id: 'INC-45',
    roomId: 'S04',
    faultType: 'Projector not answering',
    startedAt: 'Today · 08:11',
    dateISO: '2026-11-25',
    detectedAfterSec: 14,
    recoveredAfterMin: 3,
    durationMin: 3,
    resolvedBy: 'Karim Benali',
    timeline: [
      { time: '08:11:02', label: 'PJLink timeout during morning warm-up', kind: 'fault' },
      { time: '08:12:40', label: 'Karim issued Re-test projector command', kind: 'info' },
      { time: '08:14:05', label: 'Projector answered OK · incident closed', kind: 'ok' },
    ],
  },
  {
    id: 'INC-44',
    roomId: 'A02',
    faultType: 'Internet drop',
    startedAt: 'Yesterday · 15:24',
    dateISO: '2026-11-24',
    detectedAfterSec: 18,
    recoveredAfterMin: 4,
    durationMin: 4,
    resolvedBy: 'Auto-recovered',
    timeline: [
      { time: '15:24:10', label: 'Campus switch port renegotiated', kind: 'fault' },
      { time: '15:28:12', label: 'Uplink restored · Internet check passed (18 ms)', kind: 'ok' },
    ],
  },
  {
    id: 'INC-43',
    roomId: 'C03',
    faultType: 'Gateway offline',
    startedAt: 'Yesterday · 11:09',
    dateISO: '2026-11-24',
    detectedAfterSec: 90,
    recoveredAfterMin: 7,
    durationMin: 7,
    resolvedBy: 'Yacine Haddad',
    timeline: [
      { time: '11:09:00', label: 'Heartbeat missed for 90 s', kind: 'fault' },
      { time: '11:14:20', label: 'PoE port cycled on floor C1 switch', kind: 'info' },
      { time: '11:16:04', label: 'Gateway booted and reconnected to MQTT broker', kind: 'ok' },
    ],
  },
  {
    id: 'INC-42',
    roomId: 'S09',
    faultType: 'Wi-Fi interference',
    startedAt: 'Nov 23 · 14:15',
    dateISO: '2026-11-23',
    detectedAfterSec: 22,
    recoveredAfterMin: 5,
    durationMin: 5,
    resolvedBy: 'Nadia Mansouri',
    timeline: [
      { time: '14:15:08', label: 'High channel utilization detected on ch 11', kind: 'fault' },
      { time: '14:20:02', label: 'Switched gateway AP to 5 GHz ch 44', kind: 'ok' },
    ],
  },
  {
    id: 'INC-41',
    roomId: 'B02',
    faultType: 'Projector not answering',
    startedAt: 'Nov 22 · 09:41',
    dateISO: '2026-11-22',
    detectedAfterSec: 15,
    recoveredAfterMin: 9,
    durationMin: 9,
    resolvedBy: 'Karim Benali',
    timeline: [
      { time: '09:41:12', label: 'Projector disconnected from room switch', kind: 'fault' },
      { time: '09:50:18', label: 'Patch cable reseated by technician', kind: 'ok' },
    ],
  },
  {
    id: 'INC-40',
    roomId: 'A07',
    faultType: 'Internet drop',
    startedAt: 'Nov 21 · 16:04',
    dateISO: '2026-11-21',
    detectedAfterSec: 19,
    recoveredAfterMin: 2,
    durationMin: 2,
    resolvedBy: 'Auto-recovered',
    timeline: [
      { time: '16:04:05', label: 'Brief DHCP lease renewal stall', kind: 'fault' },
      { time: '16:06:11', label: 'Internet check passed (19 ms)', kind: 'ok' },
    ],
  },
];

export const INITIAL_COMMANDS: CommandLogItem[] = [
  {
    id: 'CMD-891',
    rooms: ['S04'],
    action: 'retest_projector',
    actionLabel: 'Re-test projector',
    issuedBy: 'Karim Benali',
    timestamp: '08:12:40',
    status: 'confirmed',
    detail: 'PJLink reply OK (14 ms)',
  },
  {
    id: 'CMD-890',
    rooms: ['A04'],
    action: 'restart_service',
    actionLabel: 'Restart service',
    issuedBy: 'Nadia Mansouri',
    timestamp: '09:20:11',
    status: 'confirmed',
    detail: 'projolink-cast restarted in 3.2 s',
  },
  {
    id: 'CMD-889',
    rooms: ['B04'],
    action: 'retest_internet',
    actionLabel: 'Re-run Internet test',
    issuedBy: 'Karim Benali',
    timestamp: '10:39:05',
    status: 'failed',
    detail: 'DNS lookup timed out on 10.42.0.1',
  },
];

export const ROLE_PRESETS: Record<Exclude<BaseRole, 'Custom'>, AccountPermissions> = {
  Admin: {
    viewDashboard: true,
    acknowledgeAlerts: true,
    sendCommands: true,
    overrideBlockedCommands: true,
    manageRooms: true,
    exportData: true,
    manageAccounts: true,
  },
  Technician: {
    viewDashboard: true,
    acknowledgeAlerts: true,
    sendCommands: true,
    overrideBlockedCommands: false,
    manageRooms: true,
    exportData: true,
    manageAccounts: false,
  },
  'Read-only': {
    viewDashboard: true,
    acknowledgeAlerts: false,
    sendCommands: false,
    overrideBlockedCommands: false,
    manageRooms: false,
    exportData: false,
    manageAccounts: false,
  },
};

export const INITIAL_ROLES: RoleDefinition[] = [
  {
    id: 'ROLE-ADMIN',
    name: 'Admin',
    summary: 'Runs the system. Everything, including accounts and settings.',
    builtIn: true,
    baseRole: 'Admin',
    permissions: { ...ROLE_PRESETS.Admin },
  },
  {
    id: 'ROLE-TECH',
    name: 'Technician',
    summary: 'Fixes rooms. Views everything, acknowledges alerts, sends commands, edits rooms.',
    builtIn: true,
    baseRole: 'Technician',
    permissions: { ...ROLE_PRESETS.Technician },
  },
  {
    id: 'ROLE-READONLY',
    name: 'Read-only',
    summary: 'Watches. Views dashboards and history only, no actions.',
    builtIn: true,
    baseRole: 'Read-only',
    permissions: { ...ROLE_PRESETS['Read-only'] },
  },
];

export const INITIAL_USERS: UserAccount[] = [
  {
    id: 'USR-1',
    firstName: 'Karim',
    lastName: 'Benali',
    name: 'Karim Benali',
    email: 'karim.benali@univ-constantine2.dz',
    phone: '+213 555 14 22 09',
    role: 'Admin',
    status: 'active',
    lastLogin: '2 min ago',
    isCurrentUser: true,
    roomScope: { allRooms: true, buildings: [], rooms: [] },
    permissions: { ...ROLE_PRESETS.Admin },
  },
  {
    id: 'USR-2',
    firstName: 'Rania',
    lastName: 'Zebiri',
    name: 'Rania Zebiri',
    email: 'rania.zebiri@univ-constantine2.dz',
    phone: '+213 555 82 11 40',
    role: 'Admin',
    status: 'active',
    lastLogin: '18 min ago',
    roomScope: { allRooms: true, buildings: [], rooms: [] },
    permissions: { ...ROLE_PRESETS.Admin },
  },
  {
    id: 'USR-3',
    firstName: 'Nadia',
    lastName: 'Mansouri',
    name: 'Nadia Mansouri',
    email: 'nadia.mansouri@univ-constantine2.dz',
    phone: '+213 554 09 33 17',
    role: 'Technician',
    status: 'active',
    lastLogin: '2 h ago',
    roomScope: { allRooms: true, buildings: [], rooms: [] },
    permissions: { ...ROLE_PRESETS.Technician },
  },
  {
    id: 'USR-4',
    firstName: 'Yacine',
    lastName: 'Haddad',
    name: 'Yacine Haddad',
    email: 'yacine.haddad@univ-constantine2.dz',
    role: 'Technician',
    status: 'active',
    lastLogin: 'Yesterday',
    roomScope: { allRooms: false, buildings: ['B', 'C'], rooms: [] },
    permissions: { ...ROLE_PRESETS.Technician },
  },
  {
    id: 'USR-5',
    firstName: 'Sofiane',
    lastName: 'Larbi',
    name: 'Sofiane Larbi',
    email: 'sofiane.larbi@univ-constantine2.dz',
    role: 'Technician',
    status: 'active',
    lastLogin: '4 h ago',
    roomScope: { allRooms: false, buildings: ['S'], rooms: [] },
    permissions: { ...ROLE_PRESETS.Technician },
  },
  {
    id: 'USR-6',
    firstName: 'Amira',
    lastName: 'Bouzid',
    name: 'Amira Bouzid',
    email: 'amira.bouzid@univ-constantine2.dz',
    role: 'Technician',
    status: 'active',
    lastLogin: '1 d ago',
    roomScope: { allRooms: false, buildings: ['A'], rooms: [] },
    permissions: { ...ROLE_PRESETS.Technician },
  },
  {
    id: 'USR-7',
    firstName: 'Mehdi',
    lastName: 'Kaci',
    name: 'Mehdi Kaci',
    email: 'mehdi.kaci@univ-constantine2.dz',
    role: 'Technician',
    status: 'invited',
    inviteExpired: true,
    inviteToken: 'inv-mk-48h-expired',
    inviteSentAt: '3 d ago',
    lastLogin: 'Invitation expired',
    roomScope: { allRooms: false, buildings: ['B'], rooms: [] },
    permissions: { ...ROLE_PRESETS.Technician },
  },
  {
    id: 'USR-8',
    firstName: 'Lina',
    lastName: 'Charef',
    name: 'Lina Charef',
    email: 'lina.charef@univ-constantine2.dz',
    role: 'Technician',
    status: 'invited',
    inviteExpired: true,
    inviteToken: 'inv-lc-48h-expired',
    inviteSentAt: '4 d ago',
    lastLogin: 'Invitation expired',
    roomScope: { allRooms: true, buildings: [], rooms: [] },
    permissions: { ...ROLE_PRESETS.Technician },
  },
  {
    id: 'USR-9',
    firstName: 'Walid',
    lastName: 'Bensaid',
    name: 'Walid Bensaid',
    email: 'walid.bensaid@univ-constantine2.dz',
    role: 'Technician',
    status: 'active',
    lastLogin: '5 h ago',
    roomScope: { allRooms: true, buildings: [], rooms: [] },
    permissions: { ...ROLE_PRESETS.Technician },
  },
  {
    id: 'USR-10',
    firstName: 'Tarek',
    lastName: 'Messaoudi',
    name: 'Tarek Messaoudi',
    email: 'tarek.messaoudi@univ-constantine2.dz',
    role: 'Technician',
    status: 'disabled',
    lastLogin: 'Nov 10',
    roomScope: { allRooms: true, buildings: [], rooms: [] },
    permissions: { ...ROLE_PRESETS.Technician },
  },
  {
    id: 'USR-11',
    firstName: 'Samira',
    lastName: 'Khelifi',
    name: 'Samira Khelifi',
    email: 'samira.khelifi@univ-constantine2.dz',
    role: 'Read-only',
    status: 'active',
    lastLogin: '3 d ago',
    roomScope: { allRooms: true, buildings: [], rooms: [] },
    permissions: { ...ROLE_PRESETS['Read-only'] },
  },
  {
    id: 'USR-12',
    firstName: 'Nabil',
    lastName: 'Guendouz',
    name: 'Nabil Guendouz',
    email: 'nabil.guendouz@univ-constantine2.dz',
    role: 'Read-only',
    status: 'active',
    lastLogin: 'Nov 20',
    roomScope: { allRooms: false, buildings: ['A', 'S'], rooms: [] },
    permissions: { ...ROLE_PRESETS['Read-only'] },
  },
];

export const INITIAL_AUDIT_LOG: AuditLogItem[] = [
  {
    id: 'AUD-306',
    who: 'Karim Benali',
    what: 'Signed in to ProjoLink console',
    roomId: '—',
    when: 'Today · 11:15',
    result: 'Success',
  },
  {
    id: 'AUD-305',
    who: 'Rania Zebiri',
    what: 'Viewed pilot evaluation report',
    roomId: 'ALL',
    when: 'Today · 10:52',
    result: 'Success',
  },
  {
    id: 'AUD-304',
    who: 'Karim Benali',
    what: 'Re-run Internet test',
    roomId: 'B04',
    when: 'Today · 10:39',
    result: 'Failed',
  },
  {
    id: 'AUD-303',
    who: 'Nadia Mansouri',
    what: 'Acknowledge alert ALT-0918',
    roomId: 'A04',
    when: 'Today · 09:19',
    result: 'Success',
  },
  {
    id: 'AUD-302',
    who: 'Karim Benali',
    what: 'Override live session lock · Reboot gateway',
    roomId: 'A01',
    when: 'Yesterday · 16:45',
    result: 'Success',
    isOverride: true,
    reason: 'Instructor requested immediate reboot for frozen HDMI bridge',
  },
  {
    id: 'AUD-301',
    who: 'Yacine Haddad',
    what: 'Update gateway firmware to v2.4.1',
    roomId: 'C03',
    when: 'Yesterday · 11:18',
    result: 'Success',
  },
  {
    id: 'AUD-300',
    who: 'Nadia Mansouri',
    what: 'Attempted Reboot gateway (session active)',
    roomId: 'S01',
    when: 'Nov 23 · 10:14',
    result: 'Blocked',
  },
];

export const INITIAL_MQTT_MESSAGES: MqttMessage[] = [
  {
    id: 'm1',
    timestamp: '10:48:02.411',
    topic: 'projolink/s12/status',
    qos: 1,
    retained: true,
    payload: '{"gw":"ok","inet":"ok","proj":"fault","err":"pjlink_timeout_4352","sess":"idle"}',
  },
  {
    id: 'm2',
    timestamp: '10:48:01.109',
    topic: 'projolink/b04/net',
    qos: 1,
    retained: true,
    payload: '{"dns":"timeout","gw_ip":"10.42.14.8","loss":100,"ssid":"Campus-Proj-B04"}',
  },
  {
    id: 'm3',
    timestamp: '10:47:59.882',
    topic: 'projolink/s01/session',
    qos: 0,
    retained: false,
    payload: '{"active":true,"clients":1,"bitrate_kbps":4820,"internet_kept":true}',
  },
  {
    id: 'm4',
    timestamp: '10:47:56.040',
    topic: 'projolink/a05/heartbeat',
    qos: 0,
    retained: true,
    payload: '{"ver":"2.4.1","uptime_h":312,"rssi":-51,"ch":36,"temp_c":44.2}',
  },
  {
    id: 'm5',
    timestamp: '10:47:52.774',
    topic: 'projolink/s08/projector',
    qos: 1,
    retained: true,
    payload: '{"pjlink":"ok","power":"on","lamp_h":1284,"input":"HDMI1"}',
  },
];

export const DEFAULT_SETTINGS: SystemSettings = {
  heartbeatTimeoutSec: 90,
  internetTestPeriodSec: 60,
  emailEnabled: true,
  emailRecipients: ['karim.benali@univ-campus.edu', 'noc-av@univ-campus.edu'],
  escalateAfterMin: 15,
  brokerHost: 'mqtt.campus-av.local',
  brokerPort: 8883,
  brokerTls: true,
  themePreference: 'light',
};

export const WEEKLY_UPTIME_SERIES = [
  { label: 'Mon', uptimePct: 99.6, downtimePct: 0.4, incidents: 1 },
  { label: 'Tue', uptimePct: 98.8, downtimePct: 1.2, incidents: 3 },
  { label: 'Wed', uptimePct: 99.9, downtimePct: 0.1, incidents: 1 },
  { label: 'Thu', uptimePct: 97.9, downtimePct: 2.1, incidents: 4 },
  { label: 'Fri', uptimePct: 99.4, downtimePct: 0.6, incidents: 2 },
  { label: 'Sat', uptimePct: 100.0, downtimePct: 0.0, incidents: 0 },
  { label: 'Today', uptimePct: 98.5, downtimePct: 1.5, incidents: 2 },
];

export const TRANSLATIONS: Record<
  Language,
  {
    overview: string;
    rooms: string;
    alerts: string;
    history: string;
    statistics: string;
    manage: string;
    greetingPrefix: string;
    roomsNeedYou: string;
    allQuiet: string;
    roomsOnline: string;
    sessionsLive: string;
    avgRecovery: string;
    fixFirst: string;
    inSession: string;
  }
> = {
  EN: {
    overview: 'Overview',
    rooms: 'Rooms',
    alerts: 'Alerts',
    history: 'History',
    statistics: 'Statistics',
    manage: 'Manage',
    greetingPrefix: 'Good morning, Karim.',
    roomsNeedYou: 'rooms need you.',
    allQuiet: 'All 40 rooms are quiet and healthy.',
    roomsOnline: 'Rooms online',
    sessionsLive: 'Sessions live now',
    avgRecovery: 'Avg recovery time',
    fixFirst: 'Fix first',
    inSession: 'In session',
  },
  FR: {
    overview: 'Aperçu',
    rooms: 'Salles',
    alerts: 'Alertes',
    history: 'Historique',
    statistics: 'Statistiques',
    manage: 'Gestion',
    greetingPrefix: 'Bonjour, Karim.',
    roomsNeedYou: 'salles demandent attention.',
    allQuiet: 'Les 40 salles sont calmes et opérationnelles.',
    roomsOnline: 'Salles en ligne',
    sessionsLive: 'Sessions en cours',
    avgRecovery: 'Temps moyen de reprise',
    fixFirst: 'Réparer d’abord',
    inSession: 'En séance',
  },
  AR: {
    overview: 'نظرة عامة',
    rooms: 'القاعات',
    alerts: 'التنبيهات',
    history: 'السجل',
    statistics: 'الإحصائيات',
    manage: 'الإدارة',
    greetingPrefix: 'صباح الخير، كريم.',
    roomsNeedYou: 'قاعات تحتاج تدخلك.',
    allQuiet: 'جميع القاعات الأربعين تعمل بهدوء.',
    roomsOnline: 'القاعات المتصلة',
    sessionsLive: 'الجلسات النشطة الآن',
    avgRecovery: 'متوسط وقت الاستعادة',
    fixFirst: 'إصلاح أولاً',
    inSession: 'قيد العرض',
  },
};
