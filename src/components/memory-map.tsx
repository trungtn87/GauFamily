import { useEffect, useLayoutEffect, useRef, useMemo, useState } from "react";
import { Images, List, MapPin, X, ChevronRight } from "lucide-react";
import { LngLatBounds, Marker, type Map as MapType } from "maplibre-gl";
import { createPortal } from "react-dom";
import Link from "./link";
import { Picture } from "./ui";
import { useEntryState } from "./entry-state";
import { formatTimelineDate } from "@/lib/family-timeline";
import { MapCanvas } from "@/features/map/map-canvas";
import type { Place } from "@/lib/family";

export function MemoryMap({ places }: { places: Place[] }) {
  const [map, setMap] = useState<MapType | null>(null),
    [desktop, setDesktop] = useState(false);
  const [selectedId, setSelectedId] = useEntryState<string | null>("pin", null);
  const [listOverride, setListOverride] = useEntryState<boolean | null>("list", null);
  const [camera, setCamera] = useEntryState<{ center: [number, number]; zoom: number } | null>("camera", null);
  const [offset, setOffset] = useEntryState("offset", 0);
  const side = useRef<HTMLElement>(null);
  const listExpanded = listOverride ?? desktop;
  const pins = useMemo(
    () =>
      places
        .filter((p) => p.kind === "memory" && Number.isFinite(p.latitude) && Number.isFinite(p.longitude))
        .map((place) => ({ place, el: document.createElement("div") })),
    [places],
  );
  const selected = pins.find(({ place }) => place.id === selectedId)?.place;
  useLayoutEffect(() => {
    if (side.current) side.current.scrollTop = offset;
  }, [offset, desktop]);
  useEffect(() => {
    const media = matchMedia("(min-width: 781px)");
    const update = () => setDesktop(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    if (!map) return;
    const resize = new ResizeObserver(() => map.resize());
    resize.observe(map.getContainer());
    const remember = () => setCamera({ center: map.getCenter().toArray(), zoom: map.getZoom() });
    map.on("moveend", remember);
    const markers = pins.map(({ place, el }) =>
      new Marker({ element: el, anchor: "bottom" }).setLngLat([place.longitude, place.latitude]).addTo(map),
    );
    return () => {
      resize.disconnect();
      map.off("moveend", remember);
      markers.forEach((m) => m.remove());
    };
  }, [map, setCamera, pins]);
  const restored = useRef<MapType | null>(null);
  useEffect(() => {
    if (!map || restored.current === map) return;
    restored.current = map;
    if (camera) map.jumpTo(camera);
    else if (pins.length === 1)
      map.jumpTo({ center: [pins[0].place.longitude, pins[0].place.latitude], zoom: 11 });
    else if (pins.length > 1) {
      const bounds = new LngLatBounds();
      pins.forEach(({ place }) => bounds.extend([place.longitude, place.latitude]));
      map.fitBounds(bounds, { padding: 56, maxZoom: 12, duration: 0 });
    }
  }, [map, pins, camera]);
  function focus(place: Place) {
    setSelectedId(place.id);
    side.current?.scrollTo(0, 0);
    map?.flyTo({ center: [place.longitude, place.latitude], zoom: 13, essential: false });
    if (!desktop) window.scrollTo(0, 0);
  }
  return (
    <div className={"map-layout" + (selected ? " has-pin" : "")}>
      <div className="memory-map">
        <MapCanvas embedded onReady={setMap} />
      </div>
      {pins.map(({ place, el }) =>
        createPortal(
          <button
            className="gau-map-pin"
            aria-label={"Xem ảnh tại " + place.title}
            aria-pressed={place.id === selectedId}
            onClick={() => focus(place)}
          >
            <MapPin size={20} />
          </button>,
          el,
          place.id,
        ),
      )}
      <aside
        ref={side}
        onScroll={(e) => setOffset(e.currentTarget.scrollTop)}
        className="gau-map-sidebar"
        aria-label="Địa điểm và ảnh gia đình"
      >
        <button
          type="button"
          className="gau-map-list-toggle"
          aria-expanded={listExpanded}
          aria-controls="gau-map-list-content"
          onClick={() => setListOverride(!listExpanded)}
        >
          <List size={18} />
          {listExpanded ? "Thu gọn" : "Danh sách"}
        </button>
        {selected && (
          <section className="pin-info" aria-live="polite">
            <div className="row">
              <h2>{selected.title}</h2>
              <button className="icon" aria-label="Đóng ảnh địa điểm" onClick={() => setSelectedId(null)}>
                <X size={20} />
              </button>
            </div>
            <small>
              {selected.visited_on && formatTimelineDate(selected.visited_on) + " · "}
              {selected.photo_count} ảnh
            </small>
            {selected.description && <p>{selected.description}</p>}
            {!!selected.photo_count && (
              <>
                <div className="map-photos">
                  {selected.photo_ids.map((id, i) => (
                    <Link
                      href={`/anh/${id}?view=place&group=${selected.id}`}
                      key={id}
                      aria-label={"Xem ảnh " + (i + 1)}
                    >
                      <Picture id={id} />
                    </Link>
                  ))}
                </div>
                <Link className="primary" href={"/ky-niem/dia-diem/" + selected.id}>
                  Xem {selected.photo_count} ảnh tại đây
                </Link>
              </>
            )}
            {!!selected.albums.length && (
              <div className="related">
                <small>Album liên quan</small>
                {selected.albums.map((a) => (
                  <Link className="inline" key={a.id} href={"/album/" + a.id}>
                    <Images size={18} />
                    {a.title}
                    <ChevronRight size={18} />
                  </Link>
                ))}
              </div>
            )}
          </section>
        )}
        <div id="gau-map-list-content" className="gau-map-list-content" hidden={!listExpanded}>
          {pins.length ? (
            pins.map(({ place }) => (
              <button
                key={place.id}
                className="pin-row inline"
                aria-pressed={place.id === selectedId}
                onClick={() => focus(place)}
              >
                <MapPin size={20} />
                <span>
                  {place.title}
                  <small>
                    {place.photo_count} ảnh{place.visited_on && " · " + formatTimelineDate(place.visited_on)}
                    {place.address && " · " + place.address}
                  </small>
                </span>
              </button>
            ))
          ) : (
            <p>Chưa có địa điểm nào.</p>
          )}
          <Link className="secondary" href="/dong-gop">
            Thêm địa điểm
          </Link>
        </div>
      </aside>
    </div>
  );
}
