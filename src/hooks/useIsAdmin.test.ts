import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useIsAdmin } from "./useIsAdmin";

const state = vi.hoisted(() => ({
  listener: null as null | ((event: string, session: { user: { id: string } } | null) => void),
  pending: new Map<string, (admin: boolean) => void>(),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getUser: async () => ({ data: { user: { id: "admin-1" } } }),
      onAuthStateChange: (cb: typeof state.listener) => {
        state.listener = cb;
        return { data: { subscription: { unsubscribe: () => undefined } } };
      },
    },
    from: () => {
      let userId = "";
      const builder = {
        select: () => builder,
        eq: (col: string, value: string) => {
          if (col === "user_id") userId = value;
          return builder;
        },
        maybeSingle: () =>
          new Promise((resolve) => {
            state.pending.set(userId, (admin) => resolve({ data: admin ? { role: "admin" } : null }));
          }),
      };
      return builder;
    },
  },
}));

describe("useIsAdmin", () => {
  it("släpper adminläget direkt vid byte till ett annat konto", async () => {
    const { result } = renderHook(() => useIsAdmin());
    await waitFor(() => expect(state.pending.has("admin-1")).toBe(true));
    await act(async () => state.pending.get("admin-1")!(true));
    expect(result.current.isAdmin).toBe(true);

    act(() => state.listener?.("SIGNED_IN", { user: { id: "spelare-2" } }));
    expect(result.current.isAdmin).toBe(false);
    expect(result.current.loading).toBe(true);

    await act(async () => state.pending.get("spelare-2")!(false));
    expect(result.current.isAdmin).toBe(false);
    expect(result.current.loading).toBe(false);
  });
});
