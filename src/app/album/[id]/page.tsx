import { useLoaderData } from "react-router-dom";
import type { album } from "@/lib/family";
import { Gallery } from "@/components/gallery";

export default function AlbumDetail() {
  const a = useLoaderData() as NonNullable<Awaited<ReturnType<typeof album>>>;
  return (
    <Gallery
      key={a.id}
      title={a.title}
      date={a.event_date}
      description={a.description}
      photos={a.photos}
      audience={a.audience}
      view={{ kind: "album", id: a.id }}
    />
  );
}
