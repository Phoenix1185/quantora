"use client";

import Link from "next/link";
import TaskEditor from "@/components/admin/TaskEditor";
import { PageHeader } from "@/components/admin/ui";

export default function NewTaskPage() {
  return (
    <>
      <p className="mb-3 text-xs text-muted"><Link href="/admin/tasks" className="hover:text-mint">← Tasks</Link></p>
      <PageHeader eyebrow="Engagement" title="New task" sub="Pick how the task is verified. Channel-join tasks use the bot's getChatMember check; proof uploads are reviewed by staff." />
      <TaskEditor />
    </>
  );
}
