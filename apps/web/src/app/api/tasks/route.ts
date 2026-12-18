import { listMySubmissions, listTasksForUser } from "@quantora/core";
import { json, userRoute } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = userRoute(async (userId) => {
  const [tasks, submissions] = await Promise.all([listTasksForUser(userId), listMySubmissions(userId, 30)]);
  return json({ tasks, submissions });
}, { limit: 120 });
