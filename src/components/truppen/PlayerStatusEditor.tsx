import { useId, useState, type FormEvent } from "react";
import { Loader2, Pencil } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  NOTE_MAX_LENGTH,
  STATUS_LABELS,
  type PlayerStatus,
  type PlayerStatusInput,
} from "@/hooks/usePlayerStatus";
import { cn } from "@/lib/utils";

type Choice = PlayerStatusInput["status"];

const CHOICES: Array<{ value: Choice; label: string }> = [
  { value: "available", label: "Tillgänglig" },
  { value: "injured", label: STATUS_LABELS.injured },
  { value: "sick", label: STATUS_LABELS.sick },
];

interface Props {
  playerName: string;
  current: PlayerStatus | undefined;
  onSave: (input: PlayerStatusInput) => Promise<void>;
}

const PlayerStatusEditor = ({ playerName, current, onSave }: Props) => {
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState<Choice>("available");
  const [note, setNote] = useState("");
  const [expectedReturn, setExpectedReturn] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = useId();

  // Fälten fylls bara när popovern öppnas, så en realtime-uppdatering under redigering skriver inte över inmatningen.
  const handleOpenChange = (next: boolean) => {
    if (next) {
      setChoice(current?.status ?? "available");
      setNote(current?.note ?? "");
      setExpectedReturn(current?.expected_return ?? "");
      setError(null);
    }
    setOpen(next);
  };

  const unavailable = choice !== "available";

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await onSave(unavailable ? { status: choice, note, expectedReturn } : { status: "available" });
      setOpen(false);
    } catch {
      setError("Kunde inte spara. Försök igen.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger
        aria-label={`Ändra status för ${playerName}`}
        className="-my-1.5 grid h-11 w-11 flex-shrink-0 place-items-center rounded-sm border border-transparent text-kedja-deep/70 transition hover:border-kedja-border hover:bg-white hover:text-kedja-green focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kedja-green"
      >
        <Pencil className="h-3.5 w-3.5" aria-hidden />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 border-kedja-border bg-white p-4 text-kedja-ink">
        <form onSubmit={submit} className="space-y-4">
          <p className="text-sm font-bold tracking-tight">{playerName}</p>

          <fieldset>
            <legend className="mb-2 font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-kedja-deep/70">
              Status
            </legend>
            <div className="grid grid-cols-3 gap-1.5">
              {CHOICES.map((c) => (
                <label
                  key={c.value}
                  className={cn(
                    "flex min-h-11 cursor-pointer items-center justify-center rounded-sm border px-2 text-center text-xs font-bold transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-kedja-green",
                    choice === c.value
                      ? "border-kedja-green bg-kedja-green text-white"
                      : "border-kedja-border text-kedja-deep hover:bg-kedja-paper",
                  )}
                >
                  <input
                    type="radio"
                    name={`${id}-status`}
                    value={c.value}
                    checked={choice === c.value}
                    onChange={() => setChoice(c.value)}
                    className="sr-only"
                  />
                  {c.label}
                </label>
              ))}
            </div>
          </fieldset>

          {unavailable && (
            <>
              <div>
                <label
                  htmlFor={`${id}-note`}
                  className="mb-1 block font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-kedja-deep/70"
                >
                  Not (valfri)
                </label>
                <input
                  id={`${id}-note`}
                  value={note}
                  maxLength={NOTE_MAX_LENGTH}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="t.ex. ljumske"
                  className="min-h-11 w-full rounded-sm border border-kedja-border bg-white px-2.5 text-base sm:text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-kedja-green"
                />
              </div>
              <div>
                <label
                  htmlFor={`${id}-return`}
                  className="mb-1 block font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-kedja-deep/70"
                >
                  Beräknad åter (valfri)
                </label>
                <input
                  id={`${id}-return`}
                  type="date"
                  value={expectedReturn}
                  onChange={(e) => setExpectedReturn(e.target.value)}
                  className="min-h-11 w-full rounded-sm border border-kedja-border bg-white px-2.5 py-2 text-base sm:text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-kedja-green"
                />
              </div>
            </>
          )}

          {error && (
            <p role="alert" className="text-xs font-bold text-kedja-ink">
              {error}
            </p>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="min-h-11 rounded-sm px-4 text-xs font-bold text-kedja-deep/80 hover:bg-kedja-paper focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kedja-green"
            >
              Avbryt
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-sm bg-kedja-ink px-4 text-xs font-bold text-kedja-paper transition hover:bg-kedja-deep focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kedja-green focus-visible:ring-offset-2 disabled:opacity-60"
            >
              {saving && <Loader2 className="h-3 w-3 animate-spin" aria-hidden />}
              Spara
            </button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
};

export default PlayerStatusEditor;
