export default function Loading() {
  const grid = /^\/(album|ky-niem)\//.test(location.pathname);
  return (
    <main className="wrap" aria-busy="true" aria-label="Đang tải">
      {location.pathname === "/" && <div className="skeleton-hero" />}
      <div className={grid ? "photo-grid" : "album-grid"}>
        {Array.from({ length: grid ? 12 : 4 }, (_, i) => (
          <div key={i} className={grid ? "skeleton-photo" : "skeleton-album"} />
        ))}
      </div>
    </main>
  );
}
