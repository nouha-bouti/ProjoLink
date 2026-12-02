// Commands, diagnostics, teacher report and "Add room".
import * as API from '../../api/projolink';
import { ApiError } from '../../api/client';
import { toCommand } from '../../api/adapters';
import { CommandActionType, Room, UserAccount } from '../../types';
import { errorText, ShowNotice } from '../useNotice';
import { ProjoLinkData } from '../useProjoLinkData';

export function useRoomActions(
  data: ProjoLinkData,
  showNotice: ShowNotice,
  currentUser: UserAccount,
  simulatingRole: boolean
) {
  const handleRunCommand = async (
    targetRoomIds: string[],
    action: CommandActionType,
    overrideReason?: string
  ) => {
    // "Simulate role" in the profile menu is a client-side preview: block locally like before.
    if (simulatingRole) {
      if (!currentUser.permissions.sendCommands) {
        showNotice(`Blocked: ${currentUser.role} accounts cannot publish commands to classroom gateways.`);
        return;
      }
      if (overrideReason && !currentUser.permissions.overrideBlockedCommands) {
        showNotice(`Blocked: ${currentUser.role} role cannot override live classroom session locks.`);
        return;
      }
    }
    // The backend checks permissions, room scope and the live-session lock, and audits everything.
    try {
      const cmd = toCommand(await API.sendCommand(targetRoomIds, action, overrideReason));
      data.setCommandLog((prev) => [cmd, ...prev.filter((c) => c.id !== cmd.id)]);
    } catch (e) {
      showNotice(e instanceof ApiError && e.status < 500 ? `Blocked: ${e.message}` : errorText(e));
    } finally {
      data.loadAudit();
      data.loadCommands();
    }
  };

  const handleRunDiagnostics = async (roomId: string) => {
    try {
      await API.runDiagnostics(roomId);
      data.loadEvents([roomId]);
    } catch (e) {
      showNotice(errorText(e));
    }
  };

  const handleTeacherReport = async (roomId: string) => {
    try {
      const link = await API.teacherLink(roomId);
      await API.teacherReport(link.token);
      data.loadAlerts();
    } catch (e) {
      showNotice(errorText(e));
    }
  };

  const handleAddRoom = async (newRoom: Room) => {
    try {
      await API.createRoom({
        id: newRoom.id,
        buildingId: newRoom.building,
        floor: newRoom.floor,
        projectorModel: newRoom.projectorModel,
        connectionMode: newRoom.connectionMode,
        pjlinkSupported: newRoom.pjlinkSupported,
        wifiSsid: newRoom.wifiSsid,
        mapPos: newRoom.mapPos,
      });
      await data.loadRooms();
      data.loadAudit();
      showNotice(`Room ${newRoom.id} registered. Pair its gateway with the Install wizard to start monitoring.`);
    } catch (e) {
      showNotice(errorText(e));
    }
  };

  return { handleRunCommand, handleRunDiagnostics, handleTeacherReport, handleAddRoom };
}
