import { create } from 'zustand';

export type TabKey =
  | 'texts'
  | 'work'
  | 'sources'
  | 'search'
  | 'quotes'
  | 'map'
  | 'logic'
  | 'checks'
  | 'assistant';

interface UiState {
  tab: TabKey;
  setTab: (tab: TabKey) => void;
  activeSectionId: string | null;
  setActiveSectionId: (id: string | null) => void;
  activeVariantId: string | null;
  setActiveVariantId: (id: string | null) => void;
  assistantOpen: boolean;
  toggleAssistant: () => void;
}

export const useUi = create<UiState>((set) => ({
  tab: 'texts',
  setTab: (tab) => set({ tab }),
  activeSectionId: null,
  setActiveSectionId: (activeSectionId) => set({ activeSectionId }),
  activeVariantId: null,
  setActiveVariantId: (activeVariantId) => set({ activeVariantId }),
  assistantOpen: true,
  toggleAssistant: () => set((s) => ({ assistantOpen: !s.assistantOpen })),
}));
