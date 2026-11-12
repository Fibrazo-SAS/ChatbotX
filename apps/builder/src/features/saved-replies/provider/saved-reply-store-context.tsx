"use client"

import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useRef,
} from "react"
import { useStore } from "zustand"
import {
  createSavedReplyStore,
  type SavedReplyStore,
} from "./saved-reply-store"

export type SavedReplyStoreApi = ReturnType<typeof createSavedReplyStore>

export const SavedReplyStoreContext = createContext<
  SavedReplyStoreApi | undefined
>(undefined)

export type SavedReplyStoreProviderProps = {
  children: ReactNode
  workspaceId: string
  autoInitialize?: boolean
}

export const SavedReplyStoreProvider = ({
  children,
  workspaceId,
  autoInitialize = true,
}: SavedReplyStoreProviderProps) => {
  const storeRef = useRef<{
    workspaceId: string
    store: SavedReplyStoreApi
  }>(null)

  if (!storeRef.current || storeRef.current.workspaceId !== workspaceId) {
    storeRef.current = {
      workspaceId,
      store: createSavedReplyStore({ workspaceId }),
    }
  }
  const store = storeRef.current.store

  useEffect(() => {
    if (autoInitialize) {
      store.getState().initialize()
    }
  }, [autoInitialize, store])

  return (
    <SavedReplyStoreContext.Provider value={store}>
      {children}
    </SavedReplyStoreContext.Provider>
  )
}

export const useSavedReplyStore = <T,>(
  selector: (store: SavedReplyStore) => T,
): T => {
  const context = useContext(SavedReplyStoreContext)

  if (!context) {
    throw new Error(
      "useSavedReplyStore must be used within SavedReplyStoreProvider",
    )
  }

  return useStore(context, selector)
}
