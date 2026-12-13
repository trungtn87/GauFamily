import { useLoaderData, useSearchParams, useRevalidator } from "react-router-dom";
import { useState } from "react";
import { isUuid } from "@/lib/family-contribution";
import type { Album, Place, Milestone } from "@/lib/family";
import { UploadForm, UploadHeader } from "@/components/upload-form";
import { Empty } from "@/components/ui";

export const metadata = { title: "Thêm ảnh | Gia đình Gấu" };
export default function Contribute() {
  const { authorized, items, pins, events } = useLoaderData() as {
    authorized: boolean;
    items: Album[];
    pins: Place[];
    events: Milestone[];
  };
  const [params] = useSearchParams(),
    selected = params.get("album");
  const [round, setRound] = useState(0);
  const { revalidate } = useRevalidator();
  const target = "/dong-gop" + (isUuid(selected) ? "?album=" + selected : "");
  return (
    <main className="wrap narrow upload">
      {authorized ? (
        <UploadForm
          key={round}
          albums={items}
          places={pins}
          milestones={events}
          selected={round ? null : selected}
          reset={() => {
            setRound((v) => v + 1);
            revalidate();
            window.scrollTo(0, 0);
          }}
        />
      ) : (
        <>
          <UploadHeader />
          <Empty title="Đăng nhập để thêm ảnh">
            <p>Thành viên được duyệt có thể đăng ảnh ngay trong phạm vi của album.</p>
            <a className="primary" href={"/api/auth/google/start?returnTo=" + encodeURIComponent(target)}>
              Đăng nhập Google
            </a>
          </Empty>
        </>
      )}
    </main>
  );
}
