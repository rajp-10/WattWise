import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useOrg } from '@/context/OrgContext';
import {
  runMlPredictions,
  runMlAnomalies,
  generateRecommendations,
  verifyBuildingSavings,
  getBuildingCommands,
  simulateEquipmentCommand,
} from '@/services/api/client';

export function LiveOperationsBar() {
  const { selectedBuildingId, userRole } = useOrg();
  const queryClient = useQueryClient();
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  if (!selectedBuildingId) {
    return null;
  }

  const canRunMl = userRole === 'ADMIN' || userRole === 'OPERATOR' || userRole === 'ANALYST';
  const canSimulate = userRole === 'ADMIN' || userRole === 'OPERATOR';

  async function runAction(label: string, fn: () => Promise<string>) {
    setBusyAction(label);
    setNotice(null);
    try {
      const msg = await fn();
      setNotice({ kind: 'success', text: msg });
      await queryClient.invalidateQueries();
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : `${label} failed`,
      });
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <section
      aria-label="Live Backend Operations"
      style={{
        background: '#ffffff',
        border: '1px solid #e2e8f0',
        borderRadius: 8,
        padding: '0.65rem 1rem',
        marginBottom: '1rem',
        display: 'flex',
        flexWrap: 'wrap',
        gap: '0.5rem',
        alignItems: 'center',
        justifyContent: 'space-between',
      }}
    >
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', alignItems: 'center' }}>
        <strong style={{ fontSize: '0.82rem', color: '#334155' }}>
          Building: {selectedBuildingId}
        </strong>
        {userRole && (
          <span
            style={{
              fontSize: '0.72rem',
              fontWeight: 700,
              padding: '0.15rem 0.45rem',
              borderRadius: 999,
              background: '#e0f2fe',
              color: '#0369a1',
            }}
          >
            {userRole}
          </span>
        )}
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
        {canRunMl && (
          <>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() =>
                runAction('Predictions', async () => {
                  const res = await runMlPredictions(selectedBuildingId, {
                    from: '2026-01-01T00:00:00Z',
                    to: '2026-01-31T23:59:59Z',
                  });
                  if (res.error) throw new Error(res.error);
                  return 'ML predictions completed and persisted.';
                })
              }
              style={btnStyle}
            >
              {busyAction === 'Predictions' ? 'Running...' : 'Run Predictions'}
            </button>

            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() =>
                runAction('Anomalies', async () => {
                  const res = await runMlAnomalies(selectedBuildingId, {
                    from: '2026-01-01T00:00:00Z',
                    to: '2026-01-31T23:59:59Z',
                  });
                  if (res.error) throw new Error(res.error);
                  return 'Anomaly detection completed.';
                })
              }
              style={btnStyle}
            >
              {busyAction === 'Anomalies' ? 'Detecting...' : 'Detect Anomalies'}
            </button>

            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() =>
                runAction('Recommendations', async () => {
                  const res = await generateRecommendations(selectedBuildingId, {
                    from: '2026-01-01T00:00:00Z',
                    to: '2026-01-31T23:59:59Z',
                  });
                  if (res.error) throw new Error(res.error);
                  return 'Recommendations generated from confirmed anomalies.';
                })
              }
              style={btnStyle}
            >
              {busyAction === 'Recommendations' ? 'Generating...' : 'Generate Recommendations'}
            </button>

            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() =>
                runAction('Savings', async () => {
                  const res = await verifyBuildingSavings(selectedBuildingId, {
                    reportingStartUtc: '2026-01-01T00:00:00Z',
                    reportingEndUtc: '2026-01-31T23:59:59Z',
                    tariffPerKwh: 8.5,
                    currencyCode: 'INR',
                  });
                  if (res.error) throw new Error(res.error);
                  return 'Savings verification completed.';
                })
              }
              style={btnStyle}
            >
              {busyAction === 'Savings' ? 'Verifying...' : 'Verify Savings'}
            </button>
          </>
        )}

        {canSimulate && (
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() =>
              runAction('Simulate', async () => {
                const list = await getBuildingCommands(selectedBuildingId, { status: 'PENDING', page: '0', size: '5' });
                if (list.error) throw new Error(list.error);
                const pending = list.data?.content?.[0];
                if (!pending) return 'No PENDING commands to simulate.';
                const sim = await simulateEquipmentCommand(pending.commandId);
                if (sim.error) throw new Error(sim.error);
                return `Simulated ${pending.commandAction}: ${sim.data?.status}`;
              })
            }
            style={{ ...btnStyle, background: '#0f766e', color: '#fff', borderColor: '#0f766e' }}
          >
            {busyAction === 'Simulate' ? 'Simulating...' : 'Simulate Next Command'}
          </button>
        )}
      </div>

      {notice && (
        <div
          role="status"
          style={{
            width: '100%',
            fontSize: '0.82rem',
            padding: '0.4rem 0.65rem',
            borderRadius: 6,
            background: notice.kind === 'error' ? '#fee2e2' : '#dcfce7',
            color: notice.kind === 'error' ? '#991b1b' : '#166534',
          }}
        >
          {notice.text}
        </div>
      )}
    </section>
  );
}

const btnStyle: React.CSSProperties = {
  fontSize: '0.78rem',
  fontWeight: 600,
  padding: '0.35rem 0.65rem',
  borderRadius: 6,
  border: '1px solid #cbd5e1',
  background: '#f8fafc',
  color: '#0f172a',
  cursor: 'pointer',
};
