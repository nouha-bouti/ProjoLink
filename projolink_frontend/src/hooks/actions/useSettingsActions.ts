// Manage → Settings, and the alert e-mail recipients.
import * as API from '../../api/projolink';
import { SystemSettings } from '../../types';
import { errorText, ShowNotice } from '../useNotice';
import { ProjoLinkData } from '../useProjoLinkData';

export function useSettingsActions(data: ProjoLinkData, showNotice: ShowNotice) {
  const handleSaveSettings = async (next: SystemSettings) => {
    try {
      data.setSettings(await API.saveSettings(next));
      data.loadAudit();
    } catch (e) {
      showNotice(errorText(e));
    }
  };

  const handleUpdateRecipients = async (list: string[]) => {
    try {
      data.setSettings(await API.saveSettings({ emailRecipients: list }));
    } catch (e) {
      showNotice(errorText(e));
    }
  };

  return { handleSaveSettings, handleUpdateRecipients };
}
