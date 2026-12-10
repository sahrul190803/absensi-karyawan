"use client";

import { useEffect, useId, useRef, useState } from "react";
import { LoaderCircle, MapPin, Search } from "lucide-react";

type PlaceHit = {
  id: string;
  name: string;
  detail: string;
  latitude: number;
  longitude: number;
};

export function PlaceSearch({
  latitude,
  longitude,
  onPick,
}: {
  latitude: number;
  longitude: number;
  onPick: (place: PlaceHit) => void;
}) {
  const listId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const bias = useRef({ latitude, longitude });
  const suppress = useRef(false);
  bias.current = { latitude, longitude };

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PlaceHit[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onPointer = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    return () => document.removeEventListener("mousedown", onPointer);
  }, []);

  useEffect(() => {
    if (suppress.current) {
      suppress.current = false;
      return;
    }
    const q = query.trim();
    if (q.length < 2) {
      setResults([]);
      setError(null);
      setSearching(false);
      setOpen(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void (async () => {
        setSearching(true);
        try {
          const params = new URLSearchParams({
            q,
            latitude: String(bias.current.latitude),
            longitude: String(bias.current.longitude),
          });
          const response = await fetch(`/api/work-locations/search?${params}`, {
            signal: controller.signal,
            cache: "no-store",
          });
          const body = await response.json().catch(() => null);
          if (!response.ok) {
            setResults([]);
            setError(body?.error?.message ?? "Pencarian lokasi gagal.");
            setOpen(true);
            return;
          }
          setError(null);
          setResults((body?.data ?? []) as PlaceHit[]);
          setActive(0);
          setOpen(true);
        } catch (caught) {
          if (caught instanceof DOMException && caught.name === "AbortError") {
            return;
          }
          setResults([]);
          setError("Pencarian lokasi sedang tidak tersedia.");
          setOpen(true);
        } finally {
          if (!controller.signal.aborted) setSearching(false);
        }
      })();
    }, 350);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [query]);

  const choose = (place: PlaceHit) => {
    if (query !== place.name) suppress.current = true;
    setQuery(place.name);
    setResults([]);
    setOpen(false);
    setError(null);
    onPick(place);
  };

  return (
    <div ref={rootRef} className="relative z-20">
      <label className="grid gap-1.5 text-sm" htmlFor="place-search">
        <span className="font-medium">Cari tempat atau jalan</span>
        <span className="relative">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <input
            id="place-search"
            role="combobox"
            aria-expanded={open}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={
              open && results[active] ? `${listId}-${results[active].id}` : undefined
            }
            className="h-10 w-full rounded-md border border-border bg-card pr-10 pl-9 text-sm"
            placeholder="Contoh: Jalan Kemang Raya"
            value={query}
            autoComplete="off"
            onChange={(event) => setQuery(event.target.value)}
            onFocus={() => {
              if (results.length > 0 || error) setOpen(true);
            }}
            onKeyDown={(event) => {
              if (!open || results.length === 0) return;
              if (event.key === "ArrowDown") {
                event.preventDefault();
                setActive((index) => (index + 1) % results.length);
              } else if (event.key === "ArrowUp") {
                event.preventDefault();
                setActive((index) => (index - 1 + results.length) % results.length);
              } else if (event.key === "Enter" && results[active]) {
                event.preventDefault();
                choose(results[active]);
              } else if (event.key === "Escape") {
                setOpen(false);
              }
            }}
          />
          {searching && (
            <LoaderCircle
              className="absolute top-1/2 right-3 size-4 -translate-y-1/2 animate-spin text-muted-foreground motion-reduce:animate-none"
              aria-hidden="true"
            />
          )}
        </span>
      </label>
      <p className="mt-1.5 text-xs text-muted-foreground">
        Ketik nama tempat atau jalan. Daftar muncul otomatis, lalu pin pindah
        ke hasil yang dipilih.
      </p>
      {open && (
        <ul
          id={listId}
          role="listbox"
          aria-label="Hasil pencarian lokasi"
          className="absolute z-30 mt-1 max-h-72 w-full overflow-y-auto rounded-md border border-border bg-card shadow-lg"
        >
          {error && (
            <li className="px-3 py-2 text-sm text-danger" role="status">
              {error}
            </li>
          )}
          {!error && results.length === 0 && !searching && (
            <li className="px-3 py-2 text-sm text-muted-foreground" role="status">
              Tidak ada tempat atau jalan yang cocok.
            </li>
          )}
          {results.map((place, index) => (
            <li key={place.id} role="presentation">
              <button
                id={`${listId}-${place.id}`}
                type="button"
                role="option"
                aria-selected={index === active}
                className={`flex w-full items-start gap-2 px-3 py-2 text-left text-sm hover:bg-muted ${
                  index === active ? "bg-muted" : ""
                }`}
                onMouseEnter={() => setActive(index)}
                onClick={() => choose(place)}
              >
                <MapPin
                  className="mt-0.5 size-4 shrink-0 text-primary-text"
                  aria-hidden="true"
                />
                <span className="min-w-0">
                  <span className="block font-medium">{place.name}</span>
                  {place.detail && (
                    <span className="block truncate text-xs text-muted-foreground">
                      {place.detail}
                    </span>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
