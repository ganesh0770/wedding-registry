"use client";

import { Plus } from "lucide-react";
import { StatusAuthorGroup, StatusItem } from "@/lib/status-api";

interface StatusBarProps {
  currentUserId: string;
  myStatuses: StatusItem[];
  statusGroups: StatusAuthorGroup[];
  onCompose: () => void;
  onOpen: (userId: string, authorName: string, isOwn: boolean) => void;
}

function Avatar({ name, imageUrl }: { name: string; imageUrl: string | null }) {
  return imageUrl ? (
    <img src={imageUrl} alt="" className="h-12 w-12 rounded-full object-cover" />
  ) : (
    <span className="flex h-12 w-12 items-center justify-center rounded-full bg-rose-100 text-sm font-semibold text-rose-900">
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

export default function StatusBar({ currentUserId, myStatuses, statusGroups, onCompose, onOpen }: StatusBarProps) {
  return (
    <div aria-label="Statuses" className="flex shrink-0 gap-3 overflow-x-auto border-b border-stone-200 px-4 py-3">
      <div className="flex w-16 shrink-0 flex-col items-center gap-1">
        <div className="relative">
          <button
            type="button"
            onClick={() => myStatuses.length && onOpen(currentUserId, "Your status", true)}
            aria-label={myStatuses.length ? "View your status" : "Create your first status"}
            className={`rounded-full p-0.5 ${myStatuses.length ? "ring-2 ring-stone-400" : "ring-2 ring-dashed ring-stone-300"}`}
          >
            <Avatar name="You" imageUrl={myStatuses[0]?.author_avatar_url || null} />
          </button>
          <button
            type="button"
            onClick={onCompose}
            aria-label="Add status"
            className="absolute -bottom-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full border-2 border-white bg-stone-900 text-white"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>
        <span className="max-w-16 truncate text-[11px] text-stone-600">Your status</span>
      </div>
      {statusGroups.map((group) => (
        <button
          key={group.user_id}
          type="button"
          onClick={() => onOpen(group.user_id, group.full_name, false)}
          aria-label={`View ${group.full_name}'s status`}
          className="flex w-16 shrink-0 flex-col items-center gap-1"
        >
          <span
            className={`rounded-full p-0.5 ring-2 ${
              group.has_unseen ? "ring-rose-500" : "ring-stone-300"
            }`}
          >
            <Avatar name={group.full_name} imageUrl={group.avatar_url} />
          </span>
          <span className="max-w-16 truncate text-[11px] text-stone-600">{group.full_name.split(" ")[0]}</span>
        </button>
      ))}
    </div>
  );
}
