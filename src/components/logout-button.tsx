import { LogOut } from "lucide-react";
import { useState } from "react";
export function LogoutButton() {
  const [error, setError] = useState(false);
  return (
    <>
      <button
        className="profile-item"
        onClick={async () => {
          try {
            const response = await fetch("/api/auth/logout", { method: "POST" });
            if (!response.ok) throw Error();
            window.location.replace("/");
          } catch {
            setError(true);
          }
        }}
      >
        <LogOut size={20} />
        Đăng xuất
      </button>
      {error && <p role="alert">Chưa đăng xuất được. Hãy thử lại.</p>}
    </>
  );
}
