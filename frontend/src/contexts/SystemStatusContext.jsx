import { createContext, useContext } from 'react';

export const SystemStatusContext = createContext({
  systemStatus: {
    closed: false,
    isSystemClosed: false,
    systemClosed: false,
    reason: '',
    title: '',
    subtitle: '',
  },
  accessControls: { modules: {}, sidebarVisibility: {} },
  refreshSystemStatus: async () => {},
  refreshAccessControls: async () => {},
});

export function useSystemStatus() {
  return useContext(SystemStatusContext);
}
