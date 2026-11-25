"use client";

import { create } from "zustand";

type ChatUiState = {
  activeRoomId: string | null;
  selectRoom: (roomId: string | null) => void;
};

// Only UI state belongs here; rooms and messages belong in TanStack Query.
export const useChatUiStore = create<ChatUiState>()((set) => ({
  activeRoomId: null,
  selectRoom: (activeRoomId) => set({ activeRoomId }),
}));
