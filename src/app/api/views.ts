import { canViewFamily } from "@/lib/access";
import { album, albums, milestones, places } from "@/lib/family";
import { getCurrentUser } from "@/lib/user-auth";
import { isUuid } from "@/lib/family-contribution";
import { adminDashboard } from "./admin/dashboard";
import { memoryView } from "./memory-view";
import { photoView } from "./photo-view";

const headers = { "Cache-Control": "private, no-store" };

function view(data: unknown) {
  return Response.json(data, { headers, status: data === null ? 404 : 200 });
}

export async function albumView(request: Request, { id }: { id: string }) {
  return view(isUuid(id) ? await album(id, await canViewFamily(request)) : null);
}

export const listAlbums = async (request: Request) => view(await albums(await canViewFamily(request)));
export const listPlaces = async (request: Request) => view(await places(await canViewFamily(request)));
export const listMilestones = async (request: Request) => view(await milestones(await canViewFamily(request)));
export const adminView = async (request: Request) => view(await adminDashboard(request));

export async function contributionView(request: Request) {
  const user = await getCurrentUser(request);
  if (!user) return view({ authorized: false, items: [], pins: [], events: [] });
  const [items, pins, events] = await Promise.all([albums(true), places(true), milestones(true)]);
  return view({ authorized: true, items, pins, events });
}

export async function memoryPage(request: Request, { kind, id }: { kind: string; id: string }) {
  return view(await memoryView(kind, id, await canViewFamily(request)));
}

export async function photoPage(request: Request, { id }: { id: string }) {
  return view(await photoView(request, id));
}
