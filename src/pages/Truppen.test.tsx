import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Truppen from "./Truppen";
import { formatReturnDate, orphanStatuses, unavailablePlayers, type PlayerStatus } from "@/hooks/usePlayerStatus";
import { makeTestQueryClient, routerFuture } from "@/test/test-utils";
import type { Player } from "@/data/squad";

const PLAYERS: Player[] = [
  { name: "Anton Ek", position: "GK", jerseyNumber: 1 },
  { name: "Bilal Ali", position: "DEF", jerseyNumber: 4 },
  { name: "Carl Berg", position: "MID", jerseyNumber: 8 },
  { name: "David Lind", position: "FWD", jerseyNumber: 9 },
];

const state = vi.hoisted(() => ({
  isAdmin: false,
  hasSession: true,
  squadLoading: false,
  usingFallback: false,
  sessionGate: null as null | Promise<void>,
  selectGate: null as null | Promise<void>,
  authListener: null as null | ((event: string, session: null) => void),
  rows: [] as unknown[],
  selectError: null as null | { code: string; message: string },
  upsert: vi.fn(),
  deleteEq: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => {
  const channel = { on: () => channel, subscribe: () => channel };
  return {
    supabase: {
      from: (table: string) => {
        if (table !== "player_status") throw new Error(`oväntad tabell ${table}`);
        return {
          select: async () => {
            if (state.selectGate) await state.selectGate;
            return { data: state.selectError ? null : state.rows, error: state.selectError };
          },
          upsert: async (...args: unknown[]) => {
            state.upsert(...args);
            return { error: null };
          },
          delete: () => ({
            eq: async (...args: unknown[]) => {
              state.deleteEq(...args);
              return { error: null };
            },
          }),
        };
      },
      channel: () => channel,
      removeChannel: async () => undefined,
      auth: {
        getSession: async () => {
          if (state.sessionGate) await state.sessionGate;
          return { data: { session: state.hasSession ? { user: { id: "admin-1" } } : null }, error: null };
        },
        onAuthStateChange: (cb: (event: string, session: null) => void) => {
          state.authListener = cb;
          return { data: { subscription: { unsubscribe: () => undefined } } };
        },
      },
    },
  };
});

vi.mock("@/hooks/useIsAdmin", () => ({
  useIsAdmin: () => ({ isAdmin: state.isAdmin, loading: false, user: null }),
}));

vi.mock("@/hooks/useSquad", () => ({
  useSquad: () => ({ players: PLAYERS, staff: [], loading: state.squadLoading, usingFallback: state.usingFallback }),
}));

const injured: PlayerStatus = {
  player_name: "Bilal Ali",
  status: "injured",
  note: "ljumske",
  expected_return: "2026-12-12",
};
const sick: PlayerStatus = { player_name: "Carl Berg", status: "sick", note: null, expected_return: null };

const renderPage = (client = makeTestQueryClient()) =>
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/truppen"]} future={routerFuture}>
        <Truppen />
      </MemoryRouter>
    </QueryClientProvider>,
  );

const playerRow = (name: string) => screen.getAllByText(name).map((el) => el.closest("li")!).at(-1)!;

describe("Truppen — skadade och sjuka", () => {
  beforeEach(() => {
    state.isAdmin = false;
    state.hasSession = true;
    state.squadLoading = false;
    state.usingFallback = false;
    state.sessionGate = null;
    state.selectGate = null;
    state.rows = [];
    state.selectError = null;
    state.upsert.mockClear();
    state.deleteEq.mockClear();
  });
  afterEach(cleanup);

  it("visar status per spelare och en sammanfattning med namnen", async () => {
    state.rows = [injured, sick];
    renderPage();

    const summary = await screen.findByRole("region", { name: "2 ej tillgängliga" });
    expect(within(summary).getByText("Bilal Ali")).toBeInTheDocument();
    expect(within(summary).getByText("Carl Berg")).toBeInTheDocument();
    expect(within(summary).queryByText("Anton Ek")).toBeNull();

    const bilal = playerRow("Bilal Ali");
    expect(within(bilal).getByText("Skadad")).toBeInTheDocument();
    expect(within(bilal).getByText(`ljumske · åter ${formatReturnDate("2026-12-12")}`)).toBeInTheDocument();
    expect(within(playerRow("Carl Berg")).getByText("Sjuk")).toBeInTheDocument();
    expect(within(playerRow("Anton Ek")).queryByText(/Skadad|Sjuk/)).toBeNull();
  });

  it("säger 'Alla tillgängliga' när ingen har status", async () => {
    renderPage();
    expect(await screen.findByRole("heading", { name: "Alla tillgängliga" })).toBeInTheDocument();
  });

  it("använder singular vid en spelare", async () => {
    state.rows = [sick];
    renderPage();
    expect(await screen.findByRole("heading", { name: "1 ej tillgänglig" })).toBeInTheDocument();
  });

  it("visar ingen redigering för inloggade som inte är admin", async () => {
    state.rows = [injured];
    renderPage();
    await screen.findByRole("heading", { name: "1 ej tillgänglig" });
    expect(screen.queryByRole("button", { name: /Ändra status/ })).toBeNull();
  });

  it("låter admin markera en spelare som skadad med not och datum", async () => {
    state.isAdmin = true;
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Ändra status för Anton Ek" }));

    fireEvent.click(screen.getByLabelText("Skadad"));
    fireEvent.change(screen.getByLabelText("Not (valfri)"), { target: { value: "  knä  " } });
    fireEvent.change(screen.getByLabelText("Beräknad åter (valfri)"), { target: { value: "2026-12-20" } });
    fireEvent.click(screen.getByRole("button", { name: "Spara" }));

    await waitFor(() => expect(state.upsert).toHaveBeenCalledTimes(1));
    expect(state.upsert).toHaveBeenCalledWith(
      {
        player_name: "Anton Ek",
        status: "injured",
        note: "knä",
        expected_return: "2026-12-20",
        updated_by: "admin-1",
      },
      { onConflict: "player_name" },
    );
    await waitFor(() => expect(screen.queryByRole("button", { name: "Spara" })).toBeNull());
  });

  it("låter admin återställa en spelare till tillgänglig", async () => {
    state.isAdmin = true;
    state.rows = [injured];
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Ändra status för Bilal Ali" }));

    expect(screen.getByLabelText("Skadad")).toBeChecked();
    expect(screen.getByLabelText("Not (valfri)")).toHaveValue("ljumske");
    fireEvent.click(screen.getByLabelText("Tillgänglig"));
    expect(screen.queryByLabelText("Not (valfri)")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Spara" }));

    await waitFor(() => expect(state.deleteEq).toHaveBeenCalledWith("player_name", "Bilal Ali"));
    expect(state.upsert).not.toHaveBeenCalled();
  });

  it("fyller inte om formuläret när statusen ändras under redigering", async () => {
    state.isAdmin = true;
    state.rows = [injured];
    const client = makeTestQueryClient();
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={["/truppen"]} future={routerFuture}>
          <Truppen />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Ändra status för Bilal Ali" }));
    fireEvent.change(screen.getByLabelText("Not (valfri)"), { target: { value: "lår" } });

    state.rows = [{ ...injured, note: "ändrad av annan" }];
    await act(async () => {
      await client.invalidateQueries({ queryKey: ["player_status"] });
    });
    expect((await screen.findAllByText(/ändrad av annan/)).length).toBeGreaterThan(0);
    expect(screen.getByLabelText("Not (valfri)")).toHaveValue("lår");
  });

  it("visar admin statusrader vars namn saknas i truppen och låter dem tas bort", async () => {
    state.isAdmin = true;
    state.rows = [{ ...sick, player_name: "Gammalt Namn" }];
    renderPage();

    expect(await screen.findByRole("heading", { name: "Alla tillgängliga" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Ta bort status för Gammalt Namn" }));
    await waitFor(() => expect(state.deleteEq).toHaveBeenCalledWith("player_name", "Gammalt Namn"));
  });

  it("visar inte föräldralösa statusrader när truppen är fallback", async () => {
    state.isAdmin = true;
    state.usingFallback = true;
    state.rows = [{ ...sick, player_name: "Bara I Syncen" }];
    renderPage();
    await screen.findByRole("heading", { name: "Alla tillgängliga" });
    expect(screen.queryByText("Bara I Syncen")).toBeNull();
    expect(screen.queryByRole("button", { name: /Ta bort status/ })).toBeNull();
  });

  it("visar inte föräldralösa statusrader för icke-admin", async () => {
    state.rows = [{ ...sick, player_name: "Gammalt Namn" }];
    renderPage();
    await screen.findByRole("heading", { name: "Alla tillgängliga" });
    expect(screen.queryByText("Gammalt Namn")).toBeNull();
  });

  it("visar laddningsläge tills statusen hämtats", async () => {
    let open!: () => void;
    state.selectGate = new Promise((r) => (open = r));
    state.rows = [injured];
    renderPage();

    expect(await screen.findByText("Hämtar skadade och sjuka…")).toBeInTheDocument();
    await act(async () => open());
    expect(await screen.findByRole("heading", { name: "1 ej tillgänglig" })).toBeInTheDocument();
    expect(screen.queryByText("Hämtar skadade och sjuka…")).toBeNull();
  });

  it("väntar med sammanfattningen tills truppen är hämtad", async () => {
    state.squadLoading = true;
    renderPage();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(screen.queryByRole("heading", { name: "Alla tillgängliga" })).toBeNull();
  });

  it("visar fel med 'Försök igen' vid tillfälligt läsfel och hämtar om", async () => {
    state.isAdmin = true;
    state.selectError = { code: "08006", message: "connection failure" };
    renderPage();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Kunde inte hämta vilka som är skadade eller sjuka.");
    expect(screen.queryByRole("button", { name: /Ändra status/ })).toBeNull();

    state.selectError = null;
    state.rows = [sick];
    fireEvent.click(within(alert).getByRole("button", { name: "Försök igen" }));
    expect(await screen.findByRole("heading", { name: "1 ej tillgänglig" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("döljer tidigare hämtad status när en omläsning misslyckas", async () => {
    state.isAdmin = true;
    state.rows = [injured];
    const client = makeTestQueryClient();
    renderPage(client);
    await screen.findByRole("heading", { name: "1 ej tillgänglig" });

    state.selectError = { code: "08006", message: "connection failure" };
    await act(async () => {
      await client.invalidateQueries({ queryKey: ["player_status"] });
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("Kunde inte hämta");
    expect(screen.queryByRole("region", { name: /tillgänglig/ })).toBeNull();
    expect(screen.queryByText("Skadad")).toBeNull();
    expect(screen.queryByRole("button", { name: /Ändra status/ })).toBeNull();
  });

  it("släpper föregående kontos status vid utloggning", async () => {
    state.rows = [injured];
    renderPage();
    await screen.findByRole("heading", { name: "1 ej tillgänglig" });

    state.hasSession = false;
    await act(async () => {
      state.authListener?.("SIGNED_OUT", null);
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(screen.queryByRole("region", { name: /tillgänglig/ })).toBeNull();
    expect(within(playerRow("Bilal Ali")).queryByText("Skadad")).toBeNull();
  });

  it("låter inte ett sent getSession-svar skriva över en utloggning", async () => {
    let open!: () => void;
    state.sessionGate = new Promise((r) => (open = r));
    state.rows = [injured];
    renderPage();
    expect(await screen.findByText("David Lind")).toBeInTheDocument();

    await act(async () => {
      state.authListener?.("SIGNED_OUT", null);
    });
    await act(async () => {
      open();
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(screen.queryByRole("region", { name: /tillgänglig/ })).toBeNull();
    expect(screen.queryByText("Skadad")).toBeNull();
  });

  it("visar inte cachad status när man kommer tillbaka utan session efter att ha lämnat sidan", async () => {
    const client = makeTestQueryClient();
    client.setDefaultOptions({ queries: { retry: false, staleTime: 30_000, gcTime: 5 * 60_000 } });
    state.rows = [injured];
    const first = renderPage(client);
    await screen.findByRole("heading", { name: "1 ej tillgänglig" });
    first.unmount();

    state.hasSession = false;
    renderPage(client);
    expect(await screen.findByText("David Lind")).toBeInTheDocument();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(screen.queryByRole("region", { name: /tillgänglig/ })).toBeNull();
    expect(screen.queryByText("Skadad")).toBeNull();
  });

  it("fungerar utan tabellen: truppen syns, ingen sammanfattning, ingen redigering", async () => {
    state.isAdmin = true;
    state.selectError = { code: "PGRST205", message: "Could not find the table 'public.player_status'" };
    renderPage();

    expect(await screen.findByText("David Lind")).toBeInTheDocument();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(screen.queryByRole("region", { name: /tillgänglig/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Ändra status/ })).toBeNull();
  });
});

describe("Truppen — utan Supabase-session (delad inloggning)", () => {
  afterEach(cleanup);

  it("påstår inte 'Alla tillgängliga' när RLS ger tom lista", async () => {
    state.isAdmin = false;
    state.hasSession = false;
    state.selectError = null;
    state.rows = [];
    renderPage();

    expect(await screen.findByText("David Lind")).toBeInTheDocument();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(screen.queryByRole("heading", { name: "Alla tillgängliga" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Ändra status/ })).toBeNull();
  });
});

describe("unavailablePlayers", () => {
  it("följer truppens ordning och ignorerar namn utanför truppen", () => {
    const byName = new Map<string, PlayerStatus>([
      ["Carl Berg", sick],
      ["Okänd Spelare", { ...sick, player_name: "Okänd Spelare" }],
      ["Bilal Ali", injured],
    ]);
    expect(unavailablePlayers(PLAYERS, byName).map((u) => u.player.name)).toEqual(["Bilal Ali", "Carl Berg"]);
  });
});

describe("orphanStatuses", () => {
  it("returnerar bara rader utan matchande spelare", () => {
    const byName = new Map<string, PlayerStatus>([
      ["Carl Berg", sick],
      ["Gammalt Namn", { ...sick, player_name: "Gammalt Namn" }],
    ]);
    expect(orphanStatuses(PLAYERS, byName).map((s) => s.player_name)).toEqual(["Gammalt Namn"]);
  });
});

describe("formatReturnDate", () => {
  it("ger kort svenskt datum utan punkt", () => {
    expect(formatReturnDate("2026-12-12")).toBe("12 dec");
  });
  it("lämnar ogiltig text orörd", () => {
    expect(formatReturnDate("snart")).toBe("snart");
  });
});
