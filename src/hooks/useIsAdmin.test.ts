import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useIsAdmin } from "./useIsAdmin";

type Session = { user: { id: string } } | null;

const state = vi.hoisted(() => ({
  listener: null as null | ((event: string, session: Session) => void),
  resolveGetUser: null as null | ((id: string | null) => void),
  pending: [] as Array<{ userId: string; resolve: (admin: boolean) => void }>,
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getUser: () =>
        new Promise((resolve) => {
          state.resolveGetUser = (id) => resolve({ data: { user: id ? { id } : null } });
        }),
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
            state.pending.push({ userId, resolve: (admin) => resolve({ data: admin ? { role: "admin" } : null }) });
          }),
      };
      return builder;
    },
  },
}));

const answer = async (index: number, admin: boolean) => {
  await act(async () => state.pending[index].resolve(admin));
};

describe("useIsAdmin", () => {
  beforeEach(() => {
    state.pending = [];
    state.listener = null;
    state.resolveGetUser = null;
  });

  it("släpper adminläget direkt vid byte till ett annat konto", async () => {
    const { result } = renderHook(() => useIsAdmin());
    await act(async () => state.resolveGetUser!("admin-1"));
    await waitFor(() => expect(state.pending).toHaveLength(1));
    await answer(0, true);
    expect(result.current.isAdmin).toBe(true);

    act(() => state.listener?.("SIGNED_IN", { user: { id: "spelare-2" } }));
    expect(result.current.isAdmin).toBe(false);
    expect(result.current.loading).toBe(true);

    await answer(1, false);
    expect(result.current.isAdmin).toBe(false);
    expect(result.current.loading).toBe(false);
  });

  it("låter inte ett äldre rollsvar för samma konto skriva över ett nyare", async () => {
    const { result } = renderHook(() => useIsAdmin());
    await act(async () => state.resolveGetUser!("admin-1"));
    act(() => state.listener?.("TOKEN_REFRESHED", { user: { id: "admin-1" } }));
    await waitFor(() => expect(state.pending).toHaveLength(2));

    await answer(1, false);
    await answer(0, true);
    expect(result.current.isAdmin).toBe(false);
  });

  it("ignorerar getUser-svaret om en auth-händelse hunnit före", async () => {
    const { result } = renderHook(() => useIsAdmin());
    act(() => state.listener?.("SIGNED_OUT", null));
    await act(async () => state.resolveGetUser!("admin-1"));

    expect(state.pending).toHaveLength(0);
    expect(result.current.user).toBeNull();
    expect(result.current.isAdmin).toBe(false);
    expect(result.current.loading).toBe(false);
  });
});
