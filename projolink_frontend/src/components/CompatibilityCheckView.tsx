import React, { useState } from 'react';
import { Check, AlertTriangle, Printer, Play, RotateCcw } from 'lucide-react';
import * as API from '../api/projolink';
import { ApiError } from '../api/client';

const sleep = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

interface StepCheck {
  id: string;
  title: string;
  desc: string;
  status: 'idle' | 'running' | 'pass' | 'fail';
  fixHint: string;
  detail?: string; // answer from the gateway (last run)
}

const INITIAL_CHECKS: StepCheck[] = [
  {
    id: 'uplink',
    title: 'Campus uplink reachable',
    desc: 'Tests Ethernet wall jack DHCP lease, DNS, and gateway latency.',
    status: 'idle',
    fixHint: 'Verify VLAN patch cable on the floor distribution switch.',
  },
  {
    id: 'port8883',
    title: 'Port 8883 open',
    desc: 'Verifies outbound MQTT over TLS to mqtt.campus-av.local:8883.',
    status: 'idle',
    fixHint: 'Ask IT to open outbound TCP port 8883 from Classroom VLAN.',
  },
  {
    id: 'projnet',
    title: 'Projector joins our network',
    desc: 'Checks whether the ceiling projector reaches the gateway subnet.',
    status: 'idle',
    fixHint: 'Assign static IP or enable Wi-Fi client mode in projector menu.',
  },
  {
    id: 'pjlink',
    title: 'PJLink supported',
    desc: 'Queries port 4352 for power & input telemetry compatibility.',
    status: 'idle',
    fixHint: 'Enable PJLink Class 1 in projector network settings (no password or standard key).',
  },
];

export const CompatibilityCheckView: React.FC = () => {
  const [targetRoom, setTargetRoom] = useState('S18 (New Wing Pilot)');
  const [checks, setChecks] = useState<StepCheck[]>(INITIAL_CHECKS);
  const [printedNotice, setPrintedNotice] = useState(false);

  const [runError, setRunError] = useState<string | null>(null);

  /**
   * Real test: the new ProjoLink box (found on the provisioning VLAN) runs the checks
   * and answers over MQTT. Backend: POST /compatibility-runs, then GET until it finishes.
   */
  const runTests = async (ids: string[], simulateFail: string[] = []) => {
    setRunError(null);
    setChecks((prev) => prev.map((c) => (ids.includes(c.id) ? { ...c, status: 'running', detail: undefined } : c)));
    const back = (status: StepCheck['status']) =>
      setChecks((prev) => prev.map((c) => (ids.includes(c.id) && c.status === 'running' ? { ...c, status } : c)));
    try {
      const boxes = await API.discoveredGateways();
      if (boxes.length === 0) {
        throw new Error('No ProjoLink box found on the provisioning VLAN. Plug it in the room (or run the simulator) and retry.');
      }
      let run = await API.startCompatRun(targetRoom, boxes[0].mac, ids, simulateFail);
      for (let i = 0; i < 20 && run.status === 'running'; i++) {
        await sleep(1000);
        run = await API.getCompatRun(run.id);
      }
      if (run.status === 'running') throw new Error('The box did not answer the tests within 20 s.');
      setChecks((prev) =>
        prev.map((c) => {
          const r = run.results[c.id];
          if (!ids.includes(c.id) || !r) return c;
          return { ...c, status: r.status, detail: r.detail, fixHint: r.fixHint ?? c.fixHint };
        })
      );
      back('idle'); // a check the box did not answer stays "not tested"
    } catch (e) {
      back('idle');
      setRunError(e instanceof ApiError || e instanceof Error ? e.message : 'Cannot reach the ProjoLink server.');
    }
  };

  const runSingleTest = (id: string) => runTests([id]);
  const runAllTests = () => runTests(checks.map((c) => c.id));
  // Demo: the simulator answers "TCP 8883 blocked by firewall" for this run.
  const simulatePortBlock = () => runTests(checks.map((c) => c.id), ['port8883']);

  const failedCount = checks.filter((c) => c.status === 'fail').length;
  const runningCount = checks.filter((c) => c.status === 'running').length;
  const testedCount = checks.filter((c) => c.status === 'pass' || c.status === 'fail').length;
  const firstFail = checks.find((c) => c.status === 'fail');

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl sm:text-2xl font-semibold text-[#0b0b0c] dark:text-white">
            Will this room work?
          </h2>
          <p className="text-xs sm:text-sm text-[#8a8d93] mt-0.5">
            Objective 1 pre-deployment check before installing a ProjoLink box
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            aria-label="Candidate room name"
            value={targetRoom}
            onChange={(e) => setTargetRoom(e.target.value)}
            className="h-9 px-4 rounded-full bg-white dark:bg-[#151517] border border-[#0b0b0c]/10 dark:border-[#232326] text-xs font-semibold text-[#0b0b0c] dark:text-white focus:outline-none"
          />
          <button
            type="button"
            onClick={simulatePortBlock}
            className="px-3.5 py-2 rounded-full border border-[#0b0b0c]/12 dark:border-[#232326] text-xs font-medium text-[#8a8d93] hover:text-[#0b0b0c] dark:hover:text-white cursor-pointer"
          >
            Simulate blocked port
          </button>
          <button
            type="button"
            onClick={runAllTests}
            className="px-4 py-2 rounded-full bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span>Run all 4 tests</span>
          </button>
        </div>
      </div>

      {/* Four Step Cards in a Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {checks.map((step, index) => {
          const isFail = step.status === 'fail';
          const isPass = step.status === 'pass';
          const isRunning = step.status === 'running';

          return (
            <div
              key={step.id}
              className={`rounded-[24px] p-5 border flex flex-col justify-between min-h-[220px] transition-colors ${
                isFail
                  ? 'bg-[#C8102E]/[0.04] dark:bg-[#C8102E]/[0.08] border-[1.5px] border-[#C8102E]'
                  : 'bg-white dark:bg-[#151517] border-[#0b0b0c]/8 dark:border-[#232326]'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs text-[#8a8d93]">0{index + 1}</span>
                  {isPass && (
                    <span className="w-6 h-6 rounded-full bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c] inline-flex items-center justify-center">
                      <Check className="w-3.5 h-3.5" strokeWidth={2} />
                    </span>
                  )}
                  {isFail && (
                    <span className="w-6 h-6 rounded-full bg-[#C8102E] text-white inline-flex items-center justify-center">
                      <AlertTriangle className="w-3.5 h-3.5" strokeWidth={2} />
                    </span>
                  )}
                </div>

                <h3
                  className={`mt-4 font-display text-lg font-semibold leading-snug ${
                    isFail ? 'text-[#C8102E]' : 'text-[#0b0b0c] dark:text-white'
                  }`}
                >
                  {step.title}
                </h3>
                <p className="mt-1.5 text-xs text-[#8a8d93] leading-relaxed">
                  {step.desc}
                </p>
                {step.detail && (
                  <p className="mt-2 font-mono text-[11px] text-[#8a8d93] leading-snug">{step.detail}</p>
                )}

                {isFail && (
                  <p className="mt-3 text-xs font-semibold text-[#C8102E] leading-snug">
                    Fix: {step.fixHint}
                  </p>
                )}
              </div>

              <div className="mt-5 pt-3 border-t border-[#0b0b0c]/6 dark:border-[#232326]">
                <button
                  type="button"
                  disabled={isRunning}
                  onClick={() => runSingleTest(step.id)}
                  className="w-full py-2 rounded-full border border-[#0b0b0c]/15 dark:border-[#232326] text-xs font-semibold text-[#0b0b0c] dark:text-white hover:bg-[#0b0b0c] hover:text-white dark:hover:bg-white dark:hover:text-[#0b0b0c] transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" strokeWidth={1.5} />
                  <span>{isRunning ? 'Testing...' : 'Run test'}</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Final Verdict Card */}
      <div
        className={`rounded-[24px] p-6 sm:p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-5 ${
          failedCount > 0
            ? 'bg-[#C8102E] text-white'
            : 'bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c]'
        }`}
      >
        <div>
          <span className="text-xs font-medium opacity-80">
            Final verdict · {targetRoom}
          </span>
          <h3 className="mt-1 font-display text-2xl sm:text-3xl font-bold">
            {runningCount > 0
              ? 'Running compatibility checks...'
              : failedCount > 0
              ? `Blocked by ${failedCount} item${failedCount > 1 ? 's' : ''}`
              : testedCount < checks.length
              ? 'Not tested yet'
              : 'Ready for pilot'}
          </h3>
          <p className="mt-1 text-xs sm:text-sm opacity-85">
            {runError
              ? runError
              : failedCount > 0
              ? firstFail?.id === 'port8883'
                ? 'Share this report with campus network security to unblock port 8883 before mounting.'
                : `Fix before mounting: ${firstFail?.fixHint}`
              : testedCount < checks.length
              ? 'Plug the new ProjoLink box in this room, then click "Run all 4 tests".'
              : 'All network, broker, and PJLink requirements passed. Safe to install ProjoLink gateway.'}
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => {
              setPrintedNotice(true);
              setTimeout(() => setPrintedNotice(false), 2600);
            }}
            className={`px-5 py-2.5 rounded-full text-xs font-semibold inline-flex items-center gap-2 cursor-pointer ${
              failedCount > 0
                ? 'bg-[#0b0b0c] text-white hover:bg-white hover:text-[#0b0b0c]'
                : 'bg-white dark:bg-[#0b0b0c] text-[#0b0b0c] dark:text-white'
            } transition-colors`}
          >
            <Printer className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span>{printedNotice ? 'IT report ready (PDF)' : 'Print report'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};