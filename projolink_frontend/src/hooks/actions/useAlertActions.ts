// Alert queue buttons: "I take it", "Mark fixed", notes.
import * as API from '../../api/projolink';
import { toAlert } from '../../api/adapters';
import { errorText, ShowNotice } from '../useNotice';
import { ProjoLinkData } from '../useProjoLinkData';

export function useAlertActions(data: ProjoLinkData, showNotice: ShowNotice) {
  const handleTakeAlert = async (alertId: string) => {
    try {
      const updated = toAlert(await API.acknowledgeAlert(alertId));
      data.setAlerts((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
      data.loadAudit();
    } catch (e) {
      showNotice(errorText(e));
      data.loadAlerts(); // the alert changed elsewhere: show its real state
    }
  };

  const handleResolveRoomFault = async (roomId: string) => {
    try {
      const room = await API.resolveRoom(roomId);
      data.setApiRooms((prev) => prev.map((r) => (r.id === room.id ? room : r)));
      data.loadAlerts();
      data.loadIncidents();
      data.loadEvents([roomId]);
      data.loadTimeline(roomId);
      data.loadAudit();
    } catch (e) {
      showNotice(errorText(e));
      data.loadRooms();
      data.loadAlerts();
    }
  };

  const handleResolveAlert = (alertId: string) => {
    const target = data.alerts.find((a) => a.id === alertId);
    if (target) {
      handleResolveRoomFault(target.roomId);
    }
  };

  const handleSaveAlertNotes = async (alertId: string, notes: string) => {
    try {
      const updated = toAlert(await API.saveAlertNotes(alertId, notes));
      data.setAlerts((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
    } catch (e) {
      showNotice(errorText(e));
      data.loadAlerts();
    }
  };

  return { handleTakeAlert, handleResolveRoomFault, handleResolveAlert, handleSaveAlertNotes };
}
