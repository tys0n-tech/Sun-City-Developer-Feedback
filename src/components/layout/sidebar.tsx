"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  Bell,
  FolderHeart,
  LayoutDashboard,
  Lightbulb,
  LogOut,
  Plus,
  Settings,
  Terminal,
  UserCircle,
  Users,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { getNavigationItems, type NavItem } from "@/lib/navigation";
import { prefetchRouteData } from "@/lib/prefetch";
import { useApp } from "@/components/providers/app-providers";
import { UserAvatar } from "@/components/ui/avatar";
import { RoleBadge } from "@/components/ui/badge";
import { APP_BRAND_NAME } from "@/types/domain";

const ICON_MAP: Record<NavItem["icon"], React.ComponentType<{ className?: string }>> = {
  LayoutDashboard,
  Lightbulb,
  FolderHeart,
  Bell,
  UserCircle,
  Users,
  Settings,
  Activity,
  Terminal,
};

export function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const { user, settings, unreadNotifications, logout } = useApp();

  if (!user) return null;

  const { primary, admin } = getNavigationItems(user.role);
  const workspaceName = settings?.workspace_name || APP_BRAND_NAME;

  const renderLink = (item: NavItem) => {
    const Icon = ICON_MAP[item.icon];
    const active =
      pathname === item.href ||
      (item.href !== "/dashboard" &&
        item.href !== "/ideas" &&
        pathname.startsWith(item.href)) ||
      (item.href === "/ideas" &&
        pathname.startsWith("/ideas") &&
        pathname !== "/ideas/create");

    return (
      <Link
        key={item.href}
        href={item.href}
        prefetch={true}
        onClick={onNavigate}
        onMouseEnter={() => prefetchRouteData(item.href, user.role)}
        onFocus={() => prefetchRouteData(item.href, user.role)}
        className={cn(
          "group flex items-center justify-between rounded-[12px] px-3 py-2.5 text-[14px] font-medium transition-all duration-150",
          active
            ? "bg-[#007AFF]/10 text-[#007AFF]"
            : "text-[#1D1D1F]/80 hover:bg-[#1D1D1F]/[0.04] hover:text-[#1D1D1F]",
        )}
      >
        <span className="flex items-center gap-3 min-w-0">
          <Icon
            className={cn(
              "h-[18px] w-[18px] shrink-0 transition-colors",
              active
                ? "text-[#007AFF]"
                : "text-[#86868B] group-hover:text-[#1D1D1F]",
            )}
          />
          <span className="truncate">{item.label}</span>
        </span>
        {item.href === "/notifications" && unreadNotifications > 0 && (
          <span className="ml-2 inline-flex min-w-[20px] items-center justify-center rounded-full bg-[#FF3B30] px-1.5 py-0.5 text-[11px] font-semibold text-white">
            {unreadNotifications > 99 ? "99+" : unreadNotifications}
          </span>
        )}
      </Link>
    );
  };

  return (
    <aside className="flex h-full w-[264px] flex-col border-r border-[#E5E5EA] apple-glass">
      <div className="flex items-center gap-3 px-5 py-5">
        <div className="h-10 w-10 shrink-0 overflow-hidden rounded-[12px] border border-[#E5E5EA] bg-black shadow-[0_3px_10px_rgba(0,0,0,0.1)]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/logo.jpg"
            alt="Sun City RP"
            className="h-full w-full object-cover"
          />
        </div>
        <div className="min-w-0">
          <p className="truncate text-[15px] font-semibold tracking-[-0.02em] text-[#1D1D1F]">
            Sun City
          </p>
          <p className="truncate text-[11px] font-medium text-[#86868B]">
            {workspaceName.replace(/^Sun City\s*[-–]\s*/i, "") || "Developer Feedback"}
          </p>
        </div>
      </div>

      <div className="px-4 pb-3">
        <Link
          href="/ideas/create"
          prefetch={true}
          onClick={onNavigate}
          className="flex h-10 w-full items-center justify-center gap-2 rounded-[12px] bg-[#007AFF] text-sm font-medium text-white shadow-[0_2px_8px_rgba(0,122,255,0.24)] hover:bg-[#0066D6] active:scale-[0.985] transition-all"
        >
          <Plus className="h-4 w-4" />
          สร้างข้อเสนอใหม่
        </Link>
      </div>

      <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-2">
        <div className="space-y-0.5">{primary.map(renderLink)}</div>

        {admin.length > 0 && (
          <div>
            <p className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#86868B]">
              Super Admin
            </p>
            <div className="space-y-0.5">{admin.map(renderLink)}</div>
          </div>
        )}
      </nav>

      <div className="border-t border-[#E5E5EA] p-3.5">
        <div className="flex items-center gap-3 rounded-[14px] bg-white/80 p-2.5 border border-[#E5E5EA]/80">
          <UserAvatar
            name={user.display_name}
            avatarUrl={user.avatar_url}
            size="sm"
            online
          />
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold text-[#1D1D1F]">
              {user.display_name}
            </p>
            <div className="mt-0.5 flex items-center gap-1.5">
              <RoleBadge role={user.role} />
            </div>
          </div>
          <button
            type="button"
            onClick={() => void logout()}
            title="ออกจากระบบ"
            aria-label="ออกจากระบบ"
            className="rounded-lg p-1.5 text-[#86868B] hover:bg-[#FF3B30]/10 hover:text-[#FF3B30] transition-colors cursor-pointer"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </aside>
  );
}
