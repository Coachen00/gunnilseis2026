import { useCallback, useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { logger } from "@/lib/logger";
import type { Player } from "@/data/squad";
import { useRealtimeChannel } from "./useRealtimeChannel";

/**
 * usePlayerStatus — skadad/sjuk per spelare (tabell `player_status`).
 *
 * Tillgänglig spelare = ingen rad. Utan Supabase-session (delad inloggning)
 * eller när tabellen saknas blir listan tom och `ready=false`, så att sidan
 * döljer sammanfattning och redigering i stället för att krascha. Övriga
 * läsfel kastas, så att React Query försöker igen och sidan kan visa `error`.
 * Sessionen kontrolleras först: RLS ger anon en tom lista utan fel, och den
 * får inte läsas som "alla tillgängliga".
 */

export type PlayerStatusKind = "injured" | "sick";

export interface PlayerStatus {
  player_name: string;
  status: PlayerStatusKind;
  note: string | null;
  expected_return: string | null;
}

export interface PlayerStatusInput {
  status: PlayerStatusKind | "available";
  note?: string;
  expectedReturn?: string;
}

export const STATUS_LABELS: Record<PlayerStatusKind, string> = {
  injured: "Skadad",
  sick: "Sjuk",
};

export const NOTE_MAX_LENGTH = 80;

const TABLE = "player_status";
const QUERY_KEY = ["player_status"] as const;
// PGRST205: tabellen finns inte i PostgREST:s schemacache. 42P01: undefined_table.
const MISSING_TABLE_CODES = new Set(["PGRST205", "42P01"]);

// player_status saknas i de Lovable-genererade typerna tills migrationen körts.
const statusTable = () => (supabase as unknown as SupabaseClient).from(TABLE);

interface StatusData {
  rows: PlayerStatus[];
  ready: boolean;
}

/** Ej tillgängliga spelare i truppens ordning. Statusrader för namn som inte finns i truppen ignoreras. */
export function unavailablePlayers(
  players: Player[],
  byName: Map<string, PlayerStatus>,
): Array<{ player: Player; status: PlayerStatus }> {
  return players.flatMap((player) => {
    const status = byName.get(player.name);
    return status ? [{ player, status }] : [];
  });
}

/** Statusrader vars namn inte längre finns i truppen, t.ex. efter namnbyte i svenskalag.se. */
export function orphanStatuses(players: Player[], byName: Map<string, PlayerStatus>): PlayerStatus[] {
  const names = new Set(players.map((p) => p.name));
  return [...byName.values()].filter((s) => !names.has(s.player_name));
}

/** "12 dec" — kort svenskt datum för beräknad återkomst. */
export function formatReturnDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  return new Date(y, m - 1, d).toLocaleDateString("sv-SE", { day: "numeric", month: "short" }).replace(".", "");
}

export function usePlayerStatus() {
  const queryClient = useQueryClient();
  // undefined = sessionen inte kontrollerad än, null = ingen Supabase-session.
  const [userId, setUserId] = useState<string | null | undefined>(undefined);

  // Cachen nycklas per konto, så att föregående användares hälsouppgifter aldrig
  // visas efter kontobyte — även om bytet sker när sidan inte är monterad.
  useEffect(() => {
    let mounted = true;
    let authEventSeen = false;
    supabase.auth.getSession().then(({ data }) => {
      // En auth-händelse som hunnit före är nyare än detta svar.
      if (mounted && !authEventSeen) setUserId(data.session?.user.id ?? null);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      authEventSeen = true;
      const nextId = session?.user.id ?? null;
      setUserId(nextId);
      queryClient.removeQueries({
        predicate: (q) => q.queryKey[0] === QUERY_KEY[0] && q.queryKey[1] !== nextId,
      });
    });
    return () => {
      mounted = false;
      data.subscription.unsubscribe();
    };
  }, [queryClient]);

  const query = useQuery<StatusData>({
    queryKey: [...QUERY_KEY, userId ?? null],
    enabled: userId !== undefined,
    queryFn: async () => {
      if (!userId) return { rows: [], ready: false };
      const { data, error } = await statusTable().select("player_name,status,note,expected_return");
      if (error) {
        logger.warn(error, { scope: "player_status" });
        if (MISSING_TABLE_CODES.has(error.code)) return { rows: [], ready: false };
        throw Object.assign(new Error(error.message), { code: error.code });
      }
      return { rows: (data ?? []) as unknown as PlayerStatus[], ready: true };
    },
  });

  useRealtimeChannel({ table: TABLE, invalidate: [QUERY_KEY] });

  // Misslyckad omläsning: React Query behåller gamla data, men de får inte visas som aktuella.
  const rows = query.isError ? undefined : query.data?.rows;
  const byName = useMemo(() => new Map((rows ?? []).map((r) => [r.player_name, r])), [rows]);

  const setStatus = useCallback(
    async (playerName: string, input: PlayerStatusInput) => {
      if (input.status === "available") {
        const { error } = await statusTable().delete().eq("player_name", playerName);
        if (error) throw error;
      } else {
        const note = input.note?.trim().slice(0, NOTE_MAX_LENGTH) || null;
        const { error } = await statusTable().upsert(
          {
            player_name: playerName,
            status: input.status,
            note,
            expected_return: input.expectedReturn || null,
            updated_by: userId ?? null,
          },
          { onConflict: "player_name" },
        );
        if (error) throw error;
      }
      await queryClient.invalidateQueries({ queryKey: QUERY_KEY });
    },
    [queryClient, userId],
  );

  return {
    byName,
    ready: !query.isError && (query.data?.ready ?? false),
    loading: query.isLoading,
    error: query.error,
    retry: query.refetch,
    setStatus,
  };
}
