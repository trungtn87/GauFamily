import { useEffect, type ComponentType } from "react";
import { createRoot } from "react-dom/client";
import {
  createBrowserRouter,
  isRouteErrorResponse,
  RouterProvider,
  useRevalidator,
  useRouteError,
  type LoaderFunctionArgs,
} from "react-router-dom";
import Layout from "./app/layout";
import Loading from "./app/loading";
import ErrorPage from "./app/error";
import Link from "./components/link";
import { homeData } from "./site-data";

function fetchView(path: (url: URL, params: LoaderFunctionArgs["params"]) => string) {
  return async ({ request, params }: LoaderFunctionArgs) => {
    const response = await fetch(path(new URL(request.url), params), { signal: request.signal });
    if (!response.ok) throw response;
    return response.json();
  };
}

function NotFound() {
  return (
    <main className="wrap narrow">
      <div className="panel">
        <h1>Trang này không còn khả dụng</h1>
        <Link className="secondary" href="/">
          Về trang chủ
        </Link>
      </div>
    </main>
  );
}

function RouteError() {
  const error = useRouteError();
  const { revalidate } = useRevalidator();
  if (isRouteErrorResponse(error) && error.status === 404) return <NotFound />;
  return <ErrorPage reset={revalidate} />;
}

function page(load: () => Promise<{ default: ComponentType; metadata?: { title: string } }>) {
  return async () => {
    const { default: Page, metadata } = await load();
    function PageWithTitle() {
      useEffect(() => {
        document.title = metadata?.title ?? "Gia đình Gấu | Nơi lưu giữ những năm tháng yêu thương";
      }, []);
      return <Page />;
    }
    return { Component: PageWithTitle };
  };
}

const albums = fetchView(() => "/api/view/albums");
const router = createBrowserRouter([
  {
    Component: Layout,
    hydrateFallbackElement: <Loading />,
    children: [
      {
        errorElement: <RouteError />,
        children: [
          {
            index: true,
            loader: async (args) => {
              const data = homeData(await albums(args));
              return data.hero
                ? data
                : { ...data, authorized: (await fetchView(() => "/api/auth/session")(args)).authenticated };
            },
            lazy: page(() => import("./app/(home)/page")),
          },
          {
            path: "album",
            loader: albums,
            shouldRevalidate: ({ currentUrl, nextUrl, defaultShouldRevalidate }) =>
              currentUrl.search !== nextUrl.search ? false : defaultShouldRevalidate,
            lazy: page(() => import("./app/album/page")),
          },
          {
            path: "album/:id",
            loader: fetchView((_, p) => `/api/view/albums/${encodeURIComponent(p.id!)}`),
            lazy: page(() => import("./app/album/[id]/page")),
          },
          {
            path: "ban-do",
            loader: fetchView(() => "/api/view/places"),
            lazy: page(() => import("./app/ban-do/page")),
          },
          {
            path: "dong-thoi-gian",
            loader: fetchView(() => "/api/view/milestones"),
            lazy: page(() => import("./app/dong-thoi-gian/page")),
          },
          { path: "dang-nhap", lazy: page(() => import("./app/dang-nhap/page")) },
          {
            path: "tai-khoan",
            loader: fetchView(() => "/api/auth/session"),
            lazy: page(() => import("./app/tai-khoan/page")),
          },
          {
            path: "dong-gop",
            loader: fetchView(() => "/api/view/contribute"),
            lazy: page(() => import("./app/dong-gop/page")),
          },
          {
            path: "admin",
            loader: fetchView(() => "/api/view/admin"),
            lazy: page(() => import("./app/admin/page")),
          },
          {
            path: "anh/:id",
            loader: fetchView((url, p) => `/api/view/photos/${encodeURIComponent(p.id!)}${url.search}`),
            lazy: page(() => import("./app/anh/[id]/page")),
          },
          {
            path: "ky-niem/:kind/:id",
            loader: fetchView(
              (_, p) => `/api/view/memories/${encodeURIComponent(p.kind!)}/${encodeURIComponent(p.id!)}`,
            ),
            lazy: page(() => import("./app/ky-niem/[nhom]/[id]/page")),
          },
          { path: "chinh-sach-bao-mat", lazy: page(() => import("./app/chinh-sach-bao-mat/page")) },
          { path: "dieu-khoan-su-dung", lazy: page(() => import("./app/dieu-khoan-su-dung/page")) },
          { path: "*", Component: NotFound },
        ],
      },
    ],
  },
]);

createRoot(document.getElementById("root")!).render(<RouterProvider router={router} />);
