import React, { useState } from 'react';
import { Plus, X, Check, Wand2, ChevronRight } from 'lucide-react';
import { BuildingId, Room } from '../types';
import * as API from '../api/projolink';
import { ApiError } from '../api/client';

const sleep = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));
const errText = (e: unknown) =>
  e instanceof ApiError ? e.message : 'Cannot reach the ProjoLink server. Is the backend running?';

interface ManageRoomsAndWizardProps {
  rooms: Room[];
  onAddRoom: (room: Room) => void;
}

export const ManageRoomsAndWizard: React.FC<ManageRoomsAndWizardProps> = ({
  rooms,
  onAddRoom,
}) => {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);

  // Add room form state
  const [roomId, setRoomId] = useState('S17');
  const [building, setBuilding] = useState<BuildingId>('S');
  const [floor, setFloor] = useState(2);
  const [projectorModel, setProjectorModel] = useState('Epson EB-2250U');
  const [connectionMode, setConnectionMode] = useState<'Ethernet' | 'Wi-Fi client'>('Ethernet');
  const [pjlinkSupported, setPjlinkSupported] = useState(true);
  const [gatewayVersion, setGatewayVersion] = useState('v2.4.1');

  // Install wizard state (5 steps)
  const [wizardStep, setWizardStep] = useState(0);
  const [wizardRoomId, setWizardRoomId] = useState('C07');
  const [wizardChecks, setWizardChecks] = useState<boolean[]>([
    false,
    false,
    false,
    false,
    false,
  ]);

  // Real install flow (backend /provisioning + /compatibility-runs + simulator / gateway over MQTT)
  const [wizardMac, setWizardMac] = useState<string | null>(null);
  const [wizardBusy, setWizardBusy] = useState(false);
  const [wizardError, setWizardError] = useState<string | null>(null);
  const [wizardLabels, setWizardLabels] = useState<(string | null)[]>([null, null, null, null, null]);

  const wizardSteps = [
    {
      title: '1. Scan gateway',
      hint: 'Power on the ProjoLink box; it announces itself via mDNS.',
      checkLabel: 'Gateway MAC a4:cf:12:9b:08:4e discovered on provisioning VLAN',
    },
    {
      title: '2. Name the room',
      hint: 'Assign the classroom code printed above the door.',
      checkLabel: `Room label "${wizardRoomId}" written to gateway config`,
    },
    {
      title: '3. Test network',
      hint: 'Verify campus uplink, DNS, and TLS port 8883 to MQTT broker.',
      checkLabel: 'Campus uplink OK (16 ms) · TLS broker handshake confirmed',
    },
    {
      title: '4. Test projector',
      hint: 'Confirm PJLink or ping reachability on the projector link.',
      checkLabel: 'Projector answered PJLink power query (standby)',
    },
    {
      title: '5. Done',
      hint: 'Room is live on the Overview wall and Teacher QR page is active.',
      checkLabel: 'Gateway registered · first quiet heartbeat received',
    },
  ];

  const resetWizard = () => {
    setWizardChecks([false, false, false, false, false]);
    setWizardLabels([null, null, null, null, null]);
    setWizardMac(null);
    setWizardError(null);
    setWizardStep(0);
  };

  /** Runs a compatibility check on the gateway and waits for its answer (max ~20 s). */
  const runChecks = async (checks: string[]) => {
    if (!wizardMac) throw new Error('Do step 1 first: no gateway selected.');
    let run = await API.startCompatRun(`Install ${wizardRoomId}`, wizardMac, checks);
    for (let i = 0; i < 20 && run.status === 'running'; i++) {
      await sleep(1000);
      run = await API.getCompatRun(run.id);
    }
    if (run.status === 'running') throw new Error('The gateway did not answer the test. Is it (or the simulator) running?');
    const failed = checks.filter((c) => run.results[c]?.status === 'fail');
    if (failed.length) {
      const r = run.results[failed[0]];
      throw new Error(`${r?.detail ?? 'Check failed'}${r?.fixHint ? ` · ${r.fixHint}` : ''}`);
    }
    return run;
  };

  /** Waits for the first heartbeat of the freshly claimed gateway (max ~30 s). */
  const waitForHeartbeat = async (roomId: string) => {
    for (let i = 0; i < 30; i++) {
      const room = await API.getRoom(roomId);
      if (room.lastHeartbeatAt) return room;
      await sleep(1000);
    }
    throw new Error(`Room ${roomId} is registered and the gateway is claimed, but no heartbeat arrived yet. Is the simulator running?`);
  };

  const stepDone = (step: number, label?: string) => {
    setWizardChecks((prev) => prev.map((v, i) => (i === step ? true : v)));
    if (label) setWizardLabels((prev) => prev.map((v, i) => (i === step ? label : v)));
    if (step < 4) setTimeout(() => setWizardStep((s) => Math.min(4, s + 1)), 350);
  };

  const handleRunWizardStep = async () => {
    if (wizardBusy || (wizardStep === 4 && wizardChecks[4])) return;
    setWizardBusy(true);
    setWizardError(null);
    const roomId = wizardRoomId.trim().toUpperCase();
    try {
      if (wizardStep === 0) {
        const found = await API.discoveredGateways();
        if (found.length === 0) {
          throw new Error('No new gateway found. Power on the box (or run python -m scripts.gateway_simulator) and retry.');
        }
        const gw = found[0];
        setWizardMac(gw.mac);
        stepDone(0, `Gateway MAC ${gw.mac} discovered on provisioning VLAN${gw.ip ? ` (${gw.ip})` : ''}`);
      } else if (wizardStep === 1) {
        if (!/^[A-Z]{1,3}\d{1,3}$/.test(roomId)) throw new Error('Use a classroom code like C07 or S17.');
        if (!['S', 'A', 'B', 'C'].includes(roomId[0])) throw new Error('The code must start with a building letter: S, A, B or C.');
        if (rooms.some((r) => r.id === roomId)) throw new Error(`Room ${roomId} already exists. Choose another code.`);
        stepDone(1, `Room label "${roomId}" written to gateway config`);
      } else if (wizardStep === 2) {
        await runChecks(['uplink', 'port8883']);
        stepDone(2, 'Campus uplink OK · TLS broker port 8883 reachable');
      } else if (wizardStep === 3) {
        await runChecks(['projnet', 'pjlink']);
        stepDone(3, 'Projector answered PJLink power query');
      } else {
        if (!wizardMac) throw new Error('Do step 1 first: no gateway selected.');
        if (!wizardChecks[1]) throw new Error('Do step 2 first: name the room.');
        try {
          await API.createRoom({ id: roomId, buildingId: roomId[0], floor: 0, wifiSsid: `Campus-Proj-${roomId}` });
        } catch (e) {
          if (!(e instanceof ApiError && e.status === 409)) throw e; // already created by a previous try
        }
        await API.claimGateway(wizardMac, roomId);
        await waitForHeartbeat(roomId);
        stepDone(4, `Gateway registered in ${roomId} · first quiet heartbeat received`);
      }
    } catch (e) {
      setWizardError(e instanceof Error && !(e instanceof ApiError) ? e.message : errText(e));
    } finally {
      setWizardBusy(false);
    }
  };

  const handleCreateFromForm = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanId = roomId.trim().toUpperCase() || `S${rooms.length + 1}`;
    const bNames: Record<BuildingId, string> = {
      S: 'Science Wing',
      A: 'Amphitheaters',
      B: 'Business Hall',
      C: 'Computer Labs',
    };
    const newRoom: Room = {
      id: cleanId,
      name: `Room ${cleanId}`,
      building,
      buildingName: bNames[building],
      floor,
      leds: { gateway: 'ok', internet: 'ok', projector: 'ok', session: 'idle' },
      gatewayVersion,
      lastUpdate: '2026-11-25',
      lastHeartbeatSec: 3,
      latencyMs: 14,
      wifiSignalDbm: -50,
      wifiChannel: 36,
      wifiSsid: `Campus-Proj-${cleanId}`,
      internetTest: 'Pass (18 ms)',
      projectorReachable: pjlinkSupported ? 'PJLink OK · Standby' : 'ICMP Ping OK',
      projectorModel,
      connectionMode,
      pjlinkSupported,
      diagnosisHeadline: 'Newly provisioned gateway. All four checks are quiet and healthy.',
      diagnosisNextStep: 'No action needed.',
      events: [
        { id: 'new-1', time: 'Just now', title: 'Gateway provisioned and registered', kind: 'recovery' },
      ],
      timeline24h: rooms[0].timeline24h,
      mapPos: { x: 20, y: 20, w: 30, h: 30 },
    };
    onAddRoom(newRoom);
    setDrawerOpen(false);
  };

  return (
    <div className="space-y-5">
      {/* Install Wizard Banner / Stepper */}
      <div className="rounded-[24px] bg-white dark:bg-[#151517] border border-[#0b0b0c]/6 dark:border-[#232326] p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#0b0b0c] dark:text-white">
              Install wizard
            </h2>
            <p className="text-xs text-[#8a8d93] mt-0.5">
              5-step onboarding with live gateway checklist
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setWizardOpen((v) => !v)}
              className="px-4 py-2 rounded-full border border-[#0b0b0c]/15 dark:border-[#232326] text-xs font-semibold text-[#0b0b0c] dark:text-white inline-flex items-center gap-2 hover:bg-[#EFEFF0] dark:hover:bg-[#232326] cursor-pointer"
            >
              <Wand2 className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span>{wizardOpen ? 'Hide wizard' : 'Launch install wizard'}</span>
            </button>
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="px-4 py-2 rounded-full bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c] text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span>Add room</span>
            </button>
          </div>
        </div>

        {/* 5-step Stepper */}
        <div className="mt-5 grid grid-cols-2 sm:grid-cols-5 gap-2">
          {wizardSteps.map((st, idx) => {
            const done = wizardChecks[idx];
            const active = wizardStep === idx && wizardOpen;
            return (
              <button
                key={st.title}
                type="button"
                onClick={() => {
                  setWizardOpen(true);
                  setWizardStep(idx);
                }}
                className={`p-3 rounded-[16px] text-left border transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c] border-transparent'
                    : done
                    ? 'bg-[#EFEFF0] dark:bg-[#0b0b0c] border-[#0b0b0c]/20 dark:border-white/20 text-[#0b0b0c] dark:text-white'
                    : 'bg-[#EFEFF0]/45 dark:bg-[#0b0b0c]/40 border-transparent text-[#8a8d93]'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-semibold truncate">{st.title}</span>
                  {done && <Check className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />}
                </div>
              </button>
            );
          })}
        </div>

        {wizardOpen && (
          <div className="mt-5 pt-5 border-t border-[#0b0b0c]/8 dark:border-[#232326] grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
            <div className="lg:col-span-6 space-y-3">
              <h3 className="font-display text-xl font-semibold text-[#0b0b0c] dark:text-white">
                {wizardSteps[wizardStep].title}
              </h3>
              <p className={`text-xs sm:text-sm ${wizardError ? 'text-[#C8102E]' : 'text-[#8a8d93]'}`}>
                {wizardError ?? wizardSteps[wizardStep].hint}
              </p>

              {wizardStep === 1 && (
                <div className="max-w-xs">
                  <label className="text-xs font-medium text-[#8a8d93]">Room identifier</label>
                  <input
                    type="text"
                    value={wizardRoomId}
                    onChange={(e) => setWizardRoomId(e.target.value.toUpperCase())}
                    className="mt-1 w-full h-10 px-4 rounded-full bg-[#EFEFF0] dark:bg-[#0b0b0c] font-display font-bold text-sm text-[#0b0b0c] dark:text-white focus:outline-none"
                  />
                </div>
              )}

              <div className="pt-2 flex items-center gap-3">
                <button
                  type="button"
                  onClick={handleRunWizardStep}
                  className="px-5 py-2.5 rounded-full bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <span>
                    {wizardBusy
                      ? 'Checking…'
                      : wizardStep === 4
                      ? wizardChecks[4]
                        ? 'Room registered'
                        : 'Finish & register room'
                      : 'Verify & continue'}
                  </span>
                  <ChevronRight className="w-3.5 h-3.5" strokeWidth={1.5} />
                </button>
                <button
                  type="button"
                  onClick={resetWizard}
                  className="text-xs text-[#8a8d93] hover:text-[#0b0b0c] dark:hover:text-white cursor-pointer"
                >
                  Reset
                </button>
              </div>
            </div>

            <div className="lg:col-span-6 rounded-[18px] bg-[#EFEFF0]/70 dark:bg-[#0b0b0c] p-4 space-y-2.5">
              <div className="text-[11px] font-semibold text-[#8a8d93]">
                Live gateway checklist
              </div>
              {wizardSteps.map((s, idx) => (
                <div key={s.title} className="flex items-center gap-2.5 text-xs">
                  <span
                    className={`w-4 h-4 rounded-full inline-flex items-center justify-center shrink-0 ${
                      wizardChecks[idx]
                        ? 'bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c]'
                        : 'border border-[#8a8d93]/50'
                    }`}
                  >
                    {wizardChecks[idx] && <Check className="w-2.5 h-2.5" strokeWidth={2} />}
                  </span>
                  <span
                    className={
                      wizardChecks[idx]
                        ? 'text-[#0b0b0c] dark:text-white font-medium'
                        : 'text-[#8a8d93]'
                    }
                  >
                    {wizardLabels[idx] ?? s.checkLabel}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Gateways & Rooms Table */}
      <div className="rounded-[24px] bg-white dark:bg-[#151517] border border-[#0b0b0c]/6 dark:border-[#232326] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#0b0b0c]/8 dark:border-[#232326] text-[11px] font-semibold text-[#8a8d93]">
                <th className="py-3.5 px-5">Room ID</th>
                <th className="py-3.5 px-4">Building</th>
                <th className="py-3.5 px-4">Projector</th>
                <th className="py-3.5 px-4">Connection</th>
                <th className="py-3.5 px-4">PJLink</th>
                <th className="py-3.5 px-4">Gateway FW</th>
                <th className="py-3.5 px-5">Last update</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#0b0b0c]/6 dark:divide-[#232326] text-xs sm:text-sm">
              {rooms.slice(0, 14).map((r) => (
                <tr key={r.id} className="hover:bg-[#EFEFF0]/50 dark:hover:bg-[#0b0b0c]/40">
                  <td className="py-3 px-5 font-display text-base font-bold tabular-nums">
                    {r.id}
                  </td>
                  <td className="py-3 px-4 text-xs text-[#8a8d93]">
                    {r.buildingName} · F{r.floor}
                  </td>
                  <td className="py-3 px-4 text-xs font-medium">{r.projectorModel}</td>
                  <td className="py-3 px-4 text-xs text-[#8a8d93]">{r.connectionMode}</td>
                  <td className="py-3 px-4 text-xs">
                    {r.pjlinkSupported ? 'Yes' : 'No (ping only)'}
                  </td>
                  <td className="py-3 px-4 font-mono text-xs">{r.gatewayVersion}</td>
                  <td className="py-3 px-5 font-mono text-xs text-[#8a8d93] tabular-nums">
                    {r.lastUpdate}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Room Form Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-[#0b0b0c]/40 backdrop-blur-[2px]">
          <form
            onSubmit={handleCreateFromForm}
            className="w-full max-w-md bg-white dark:bg-[#151517] h-full p-6 sm:p-7 flex flex-col justify-between border-l border-[#0b0b0c]/10 dark:border-[#232326] shadow-2xl overflow-y-auto"
          >
            <div className="space-y-6">
              <div className="flex items-center justify-between pb-4 border-b border-[#0b0b0c]/8 dark:border-[#232326]">
                <h3 className="font-display text-xl font-semibold">Add classroom gateway</h3>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  className="h-8 w-8 rounded-full hover:bg-[#EFEFF0] dark:hover:bg-[#232326] flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" strokeWidth={1.5} />
                </button>
              </div>

              {/* Section 1: Identity */}
              <div className="space-y-3">
                <div className="text-xs font-semibold text-[#0b0b0c] dark:text-white">
                  Identity
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] text-[#8a8d93]">Room ID</label>
                    <input
                      type="text"
                      value={roomId}
                      onChange={(e) => setRoomId(e.target.value)}
                      className="mt-1 w-full h-10 px-3.5 rounded-2xl bg-[#EFEFF0] dark:bg-[#0b0b0c] text-xs font-semibold focus:outline-none"
                    />
                    <p className="mt-1 text-[10px] text-[#8a8d93]">
                      Short code printed on the door plate.
                    </p>
                  </div>
                  <div>
                    <label className="text-[11px] text-[#8a8d93]">Building & Floor</label>
                    <div className="mt-1 flex gap-2">
                      <select
                        value={building}
                        onChange={(e) => setBuilding(e.target.value as BuildingId)}
                        className="flex-1 h-10 px-3 rounded-2xl bg-[#EFEFF0] dark:bg-[#0b0b0c] text-xs font-semibold focus:outline-none"
                      >
                        <option value="S">Bldg S</option>
                        <option value="A">Bldg A</option>
                        <option value="B">Bldg B</option>
                        <option value="C">Bldg C</option>
                      </select>
                      <input
                        type="number"
                        min={0}
                        max={4}
                        value={floor}
                        onChange={(e) => setFloor(Number(e.target.value))}
                        className="w-14 h-10 px-2.5 rounded-2xl bg-[#EFEFF0] dark:bg-[#0b0b0c] text-xs font-semibold text-center focus:outline-none"
                      />
                    </div>
                    <p className="mt-1 text-[10px] text-[#8a8d93]">Used for floor plan placement.</p>
                  </div>
                </div>
              </div>

              {/* Section 2: Projector */}
              <div className="space-y-3">
                <div className="text-xs font-semibold text-[#0b0b0c] dark:text-white">
                  Projector
                </div>
                <div>
                  <label className="text-[11px] text-[#8a8d93]">Model</label>
                  <input
                    type="text"
                    value={projectorModel}
                    onChange={(e) => setProjectorModel(e.target.value)}
                    className="mt-1 w-full h-10 px-3.5 rounded-2xl bg-[#EFEFF0] dark:bg-[#0b0b0c] text-xs focus:outline-none"
                  />
                  <p className="mt-1 text-[10px] text-[#8a8d93]">
                    Helps technicians bring the right lamp or adapter.
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] text-[#8a8d93]">Connection mode</label>
                    <select
                      value={connectionMode}
                      onChange={(e) =>
                        setConnectionMode(e.target.value as 'Ethernet' | 'Wi-Fi client')
                      }
                      className="mt-1 w-full h-10 px-3 rounded-2xl bg-[#EFEFF0] dark:bg-[#0b0b0c] text-xs font-semibold focus:outline-none"
                    >
                      <option value="Ethernet">Ethernet</option>
                      <option value="Wi-Fi client">Wi-Fi client</option>
                    </select>
                    <p className="mt-1 text-[10px] text-[#8a8d93]">How the projector joins the room box.</p>
                  </div>
                  <div>
                    <label className="text-[11px] text-[#8a8d93]">PJLink supported</label>
                    <select
                      value={pjlinkSupported ? 'yes' : 'no'}
                      onChange={(e) => setPjlinkSupported(e.target.value === 'yes')}
                      className="mt-1 w-full h-10 px-3 rounded-2xl bg-[#EFEFF0] dark:bg-[#0b0b0c] text-xs font-semibold focus:outline-none"
                    >
                      <option value="yes">Yes (port 4352)</option>
                      <option value="no">No (ping fallback)</option>
                    </select>
                    <p className="mt-1 text-[10px] text-[#8a8d93]">Enables power & lamp state checks.</p>
                  </div>
                </div>
              </div>

              {/* Section 3: Gateway */}
              <div className="space-y-3">
                <div className="text-xs font-semibold text-[#0b0b0c] dark:text-white">
                  Gateway
                </div>
                <div>
                  <label className="text-[11px] text-[#8a8d93]">Firmware version</label>
                  <input
                    type="text"
                    value={gatewayVersion}
                    onChange={(e) => setGatewayVersion(e.target.value)}
                    className="mt-1 w-full h-10 px-3.5 rounded-2xl bg-[#EFEFF0] dark:bg-[#0b0b0c] font-mono text-xs focus:outline-none"
                  />
                  <p className="mt-1 text-[10px] text-[#8a8d93]">
                    Pre-flashed image version on the Raspberry Pi / gateway unit.
                  </p>
                </div>
              </div>
            </div>

            <div className="pt-6 flex items-center justify-end gap-2.5 border-t border-[#0b0b0c]/8 dark:border-[#232326]">
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="px-4 py-2.5 rounded-full border border-[#0b0b0c]/15 dark:border-[#232326] text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-5 py-2.5 rounded-full bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c] text-xs font-semibold cursor-pointer"
              >
                Save room
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};