import { useState } from "react";
import KedjaHero from "@/components/kedja/KedjaHero";
import SectionReveal from "@/components/SectionReveal";
import PlayerStatusEditor from "@/components/truppen/PlayerStatusEditor";
import { useSquad } from "@/hooks/useSquad";
import { useIsAdmin } from "@/hooks/useIsAdmin";
import {
  STATUS_LABELS,
  formatReturnDate,
  orphanStatuses,
  unavailablePlayers,
  usePlayerStatus,
  type PlayerStatus,
} from "@/hooks/usePlayerStatus";
import { POSITION_LABELS, groupSquadByPosition, type Position } from "@/data/squad";
import { Loader2, ExternalLink } from "lucide-react";
import { cn } from "@/lib/utils";

const POSITION_ORDER: Position[] = ["GK", "DEF", "MID", "FWD"];

const StatusBadge = ({ status }: { status: PlayerStatus }) => (
  <span
    className={cn(
      "inline-flex items-center rounded-sm px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-[0.14em]",
      status.status === "injured"
        ? "bg-kedja-lime text-kedja-ink"
        : "border border-kedja-deep/30 bg-kedja-mint text-kedja-deep"
    )}
  >
    {STATUS_LABELS[status.status]}
  </span>
);

const statusDetails = (status: PlayerStatus) =>
  [status.note, status.expected_return && `åter ${formatReturnDate(status.expected_return)}`]
    .filter(Boolean)
    .join(" · ");

const Truppen = () => {
  const { players, staff, loading, usingFallback } = useSquad();
  const grouped = groupSquadByPosition(players);
  const totalPlayers = players.length;
  const { isAdmin, loading: adminLoading } = useIsAdmin();
  const {
    byName,
    ready: statusReady,
    loading: statusLoading,
    error: statusError,
    retry: retryStatus,
    setStatus,
  } = usePlayerStatus();
  const canEdit = isAdmin && !adminLoading && statusReady;
  // Sammanfattningen väntar på truppen, annars kan den gälla fallbacklistan.
  const showSummary = statusReady && !loading;
  const unavailable = unavailablePlayers(players, byName);
  // Med fallbacktruppen saknas synkade namn, så giltiga statusrader skulle se föräldralösa ut.
  const orphans = canEdit && !usingFallback ? orphanStatuses(players, byName) : [];
  const [clearError, setClearError] = useState<string | null>(null);

  const clearOrphan = async (name: string) => {
    setClearError(null);
    try {
      await setStatus(name, { status: "available" });
    } catch {
      setClearError(`Kunde inte ta bort statusen för ${name}. Försök igen.`);
    }
  };

  return (
    <div className="bg-kedja-paper">
      <KedjaHero
        eyebrow="Trupp"
        title="Herrtruppen 2026"
        lead={`${totalPlayers} spelare i fyra positionsgrupper. Synkas dagligen från svenskalag.se — manuella ändringar görs i adminvyn.`}
      />

      <div className="container pb-section">
        {loading && (
          <div className="mb-8 inline-flex items-center gap-2 rounded-md border border-kedja-border bg-white px-3 py-1.5 text-xs text-kedja-deep/70">
            <Loader2 className="h-3 w-3 animate-spin" /> Hämtar truppen…
          </div>
        )}

        {statusLoading && !loading && (
          <div className="mb-8 inline-flex items-center gap-2 rounded-md border border-kedja-border bg-white px-3 py-1.5 text-xs text-kedja-deep/70">
            <Loader2 className="h-3 w-3 animate-spin" aria-hidden /> Hämtar skadade och sjuka…
          </div>
        )}

        {usingFallback && !loading && (
          <div className="mb-8 inline-flex items-center gap-2 rounded-md border border-kedja-green/30 bg-kedja-green/5 px-3 py-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-kedja-green">
            Fallback-data · väntar på första syncen
          </div>
        )}

        {statusError && !loading && (
          <div
            role="alert"
            className="mb-8 flex flex-wrap items-center gap-3 rounded-md border border-kedja-border/70 bg-white px-5 py-3 text-sm text-kedja-ink"
          >
            Kunde inte hämta vilka som är skadade eller sjuka.
            <button
              type="button"
              onClick={() => retryStatus()}
              className="min-h-11 rounded-sm border border-kedja-border px-3 text-xs font-bold text-kedja-deep hover:bg-kedja-paper focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kedja-green"
            >
              Försök igen
            </button>
          </div>
        )}

        {showSummary && (
          <section
            aria-labelledby="tillganglighet-rubrik"
            className="mb-8 rounded-md border border-kedja-border/70 bg-white px-5 py-4"
          >
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="font-mono text-[10px] font-bold uppercase tracking-[0.22em] text-kedja-green">
                Tillgänglighet
              </span>
              <h2 id="tillganglighet-rubrik" className="text-xl text-kedja-ink">
                {unavailable.length === 0
                  ? "Alla tillgängliga"
                  : `${unavailable.length} ej tillgänglig${unavailable.length === 1 ? "" : "a"}`}
              </h2>
            </div>
            {unavailable.length > 0 && (
              <ul className="mt-3 flex flex-wrap gap-2">
                {unavailable.map(({ player, status }) => {
                  const details = statusDetails(status);
                  return (
                    <li
                      key={player.name}
                      className="inline-flex flex-wrap items-center gap-2 rounded-sm border border-kedja-border/70 bg-kedja-paper px-2.5 py-1.5"
                    >
                      <span className="text-sm font-bold tracking-tight text-kedja-ink">{player.name}</span>
                      <StatusBadge status={status} />
                      {details && <span className="text-xs text-kedja-deep/80">{details}</span>}
                    </li>
                  );
                })}
              </ul>
            )}
            {orphans.length > 0 && (
              <div className="mt-4 border-t border-kedja-border/60 pt-3">
                <p className="text-xs text-kedja-deep/80">
                  Status utan spelare i truppen (namnet kan ha ändrats i svenskalag.se). Ta bort och lägg in på nytt
                  under rätt namn.
                </p>
                <ul className="mt-2 flex flex-wrap gap-2">
                  {orphans.map((status) => (
                    <li
                      key={status.player_name}
                      className="inline-flex items-center gap-2 rounded-sm border border-dashed border-kedja-border bg-white py-0.5 pl-2.5 pr-0.5"
                    >
                      <span className="text-sm font-bold tracking-tight text-kedja-ink">{status.player_name}</span>
                      <StatusBadge status={status} />
                      <button
                        type="button"
                        onClick={() => clearOrphan(status.player_name)}
                        aria-label={`Ta bort status för ${status.player_name}`}
                        className="min-h-11 rounded-sm px-3 text-xs font-bold text-kedja-deep/80 hover:bg-kedja-paper focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kedja-green"
                      >
                        Ta bort
                      </button>
                    </li>
                  ))}
                </ul>
                {clearError && (
                  <p role="alert" className="mt-2 text-xs font-bold text-kedja-ink">
                    {clearError}
                  </p>
                )}
              </div>
            )}
          </section>
        )}

        {/* Spelare per position */}
        <SectionReveal className="grid gap-6 lg:grid-cols-2">
          {POSITION_ORDER.map((pos) => {
            const list = grouped[pos];
            const labels = POSITION_LABELS[pos];
            return (
              <section
                key={pos}
                className="rounded-md border border-kedja-border/70 bg-white overflow-hidden"
              >
                <header className="flex items-center justify-between border-b border-kedja-border/60 px-5 py-4">
                  <div className="flex items-baseline gap-3">
                    <span className="grid h-7 w-7 place-items-center rounded-sm border border-kedja-green/40 bg-kedja-green/10 font-mono text-[10px] font-black tracking-wider text-kedja-green">
                      {labels.short}
                    </span>
                    <h2 className="text-xl text-kedja-ink">{labels.long}</h2>
                  </div>
                  <span className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-kedja-deep/70">
                    {list.length} spelare
                  </span>
                </header>
                <ul className="divide-y divide-kedja-border/50">
                  {list.map((player) => {
                    const status = byName.get(player.name);
                    const details = status && statusDetails(status);
                    return (
                      <li
                        key={player.name}
                        className="group flex items-center gap-3 px-5 py-3 transition-colors hover:bg-kedja-paper"
                      >
                        <span
                          className={cn(
                            "grid h-8 w-8 flex-shrink-0 place-items-center rounded-sm font-mono text-xs font-black",
                            player.jerseyNumber
                              ? "border border-kedja-green/30 bg-kedja-green/5 text-kedja-green"
                              : "border border-kedja-border/70 text-kedja-deep/70"
                          )}
                        >
                          {player.jerseyNumber ?? "—"}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className="text-sm font-bold tracking-tight text-kedja-ink">
                              {player.name}
                            </span>
                            {status && <StatusBadge status={status} />}
                          </span>
                          {details && (
                            <span className="mt-0.5 block text-xs text-kedja-deep/80">{details}</span>
                          )}
                        </span>
                        {player.birthYear && (
                          <span className="font-mono text-[10px] text-kedja-deep/70">
                            ’{String(player.birthYear).slice(2)}
                          </span>
                        )}
                        {canEdit && (
                          <PlayerStatusEditor
                            playerName={player.name}
                            current={status}
                            onSave={(input) => setStatus(player.name, input)}
                          />
                        )}
                      </li>
                    );
                  })}
                  {list.length === 0 && (
                    <li className="px-5 py-6 text-center text-xs text-kedja-deep/70">
                      Inga spelare i denna grupp ännu.
                    </li>
                  )}
                </ul>
              </section>
            );
          })}
        </SectionReveal>

        {/* Ledarstab */}
        <SectionReveal as="section" className="mt-10 rounded-md border border-kedja-border/70 bg-white overflow-hidden">
          <header className="flex items-center justify-between border-b border-kedja-border/60 px-5 py-4">
            <div className="flex items-baseline gap-3">
              <span className="font-mono text-[10px] font-bold uppercase tracking-[0.22em] text-kedja-green">
                Ledarstab
              </span>
              <h2 className="text-xl text-kedja-ink">Tränare & ledning</h2>
            </div>
            <span className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-kedja-deep/70">
              {staff.length} personer
            </span>
          </header>
          <ul className="divide-y divide-kedja-border/50">
            {staff.map((member) => (
              <li
                key={member.name}
                className="flex items-center justify-between px-5 py-3"
              >
                <span className="text-sm font-bold tracking-tight text-kedja-ink">{member.name}</span>
                <span className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-kedja-deep/70">
                  {member.role}
                </span>
              </li>
            ))}
          </ul>
        </SectionReveal>

        {/* Källa */}
        <a
          href="https://www.svenskalag.se/gunnilseis-herr/truppen"
          target="_blank"
          rel="noopener noreferrer"
          className="mt-8 inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.22em] text-kedja-deep/70 transition hover:text-kedja-green"
        >
          Källa · svenskalag.se
          <ExternalLink className="h-3 w-3" />
        </a>
      </div>
    </div>
  );
};

export default Truppen;
