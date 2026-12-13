import { useLoaderData } from "react-router-dom";
import type { memoryView } from "@/app/api/memory-view";
import { Gallery } from "@/components/gallery";

export default function MemoryPhotos() {
  const { memory, photos, id, isPlace } = useLoaderData() as NonNullable<Awaited<ReturnType<typeof memoryView>>>;
  return (
    <Gallery
      key={id}
      title={memory.title}
      date={memory.happened_on}
      description={memory.description}
      photos={photos}
      albumId={memory.album_id}
      view={{ kind: isPlace ? "place" : "milestone", id }}
    />
  );
}
