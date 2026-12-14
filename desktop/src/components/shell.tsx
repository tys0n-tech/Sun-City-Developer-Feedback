import React from "react";
import { Link, useLocation } from "react-router-dom";
import {
  Activity,
  Bell,
  FolderHeart,
  LayoutDashboard,
  Lightbulb,
  LogOut,
  Minimize2,
  Plus,
  Settings,
  Terminal,
  Trophy,
  UserCircle,
  Users,
  Volume2,
  VolumeX,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { useApp } from "@/context/app-context";
import { RoleBadge, UserAvatar } from "@/components/ui";
import { hideToTray, isTauriRuntime } from "@/lib/tauri";
import { fetchWithSWR } from "@/lib/cache";
import { fetchLeaderboardRawData } from "@/lib/leaderboard";
import { fetchFiveMLogChannels, fetchFiveMLogs } from "@/lib/fivem-logs";
import { fetchDashboardData, fetchIdeas } from "@/lib/api";

export function AppShell({ children }: { children: React.ReactNode }) {
  const { pathname } = useLocation();
  const {
    user,
    unreadNotifications,
    soundEnabled,
    sidebarCollapsed,
    toggleSound,
    logout,
  } = useApp();

  if (!user) return null;

  const primary = [
    { href: "/ideas/create", label: "สร้างข้อเสนอใหม่", icon: Plus },
    { href: "/dashboard", label: "ภาพรวม", icon: LayoutDashboard },
    { href: "/leaderboard", label: "ผลงานทีม", icon: Trophy },
    { href: "/ideas", label: "ข้อเสนอทั้งหมด", icon: Lightbulb },
    { href: "/my-ideas", label: "ข้อเสนอของฉัน", icon: FolderHeart },
    { href: "/notifications", label: "การแจ้งเตือน", icon: Bell },
    { href: "/profile", label: "โปรไฟล์", icon: UserCircle },
  ];

  const serverTools = [
    { href: "/fivem-logs", label: "FiveM Logs", icon: Terminal },
  ];

  const admin =
    user.role === "super_admin"
      ? [
          { href: "/admin/users", label: "จัดการสมาชิก", icon: Users },
          { href: "/admin/settings", label: "ตั้งค่าระบบ", icon: Settings },
          { href: "/admin/activity-logs", label: "ประวัติกิจกรรม", icon: Activity },
        ]
      : [];

  const renderLink = (item: {
    href: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }) => {
    const Icon = item.icon;
    const active =
      pathname === item.href ||
      (item.href !== "/dashboard" &&
        item.href !== "/ideas" &&
        item.href !== "/ideas/create" &&
        pathname.startsWith(item.href)) ||
      (item.href === "/ideas" &&
        pathname.startsWith("/ideas") &&
        pathname !== "/ideas/create");

    const handlePrefetch = () => {
      if (item.href === "/leaderboard") {
        void fetchWithSWR("leaderboard", fetchLeaderboardRawData, 20_000).catch(() => {});
      } else if (item.href === "/dashboard") {
        void fetchWithSWR(`dashboard:${user.id}`, () => fetchDashboardData(user), 15_000).catch(() => {});
      } else if (item.href === "/ideas" || item.href === "/my-ideas") {
        void fetchWithSWR(`ideas:all:${user.id}`, () => fetchIdeas(user, { scope: "all" }), 15_000).catch(() => {});
      } else if (item.href === "/fivem-logs") {
        void fetchWithSWR("fivem-channels", fetchFiveMLogChannels, 15_000).catch(() => {});
        void fetchWithSWR("fivem-logs:all", () => fetchFiveMLogs({ timeframe: "all", limit: 600 }), 10_000).catch(() => {});
      }
    };

    return (
      <Link
        key={item.href}
        to={item.href}
        onMouseEnter={handlePrefetch}
        className={cn(
          "group flex h-[32px] items-center justify-between rounded-[8px] px-2.5 text-[13px] transition-colors duration-100",
          active
            ? "bg-[#E6E7EB] font-medium text-[#18181B]"
            : "font-normal text-[#3F3F46] hover:bg-black/[0.045] hover:text-[#18181B]",
        )}
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <Icon
            className={cn(
              "h-[15px] w-[15px] shrink-0",
              active ? "text-[#18181B]" : "text-[#52525B] group-hover:text-[#18181B]",
            )}
          />
          <span className="truncate">{item.label}</span>
        </span>

        {item.href === "/notifications" && unreadNotifications > 0 && (
          <span className="ml-2 inline-flex min-w-[18px] items-center justify-center rounded-full bg-[#FF3B30] px-1.5 py-0.5 text-[10px] font-semibold leading-none text-white">
            {unreadNotifications > 99 ? "99+" : unreadNotifications}
          </span>
        )}
      </Link>
    );
  };

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden bg-[#F8F8FA]">
      {/* Exact Antigravity seamless flat sidebar (slides cleanly to 0px when collapsed) */}
      <aside
        style={{ transitionTimingFunction: "cubic-bezier(0.22, 1, 0.36, 1)" }}
        className={cn(
          "flex h-full shrink-0 flex-col bg-[#F8F8FA] transition-[width,opacity] duration-200 overflow-hidden will-change-[width]",
          sidebarCollapsed ? "w-0 opacity-0 pointer-events-none" : "w-[224px] opacity-100",
        )}
      >
        <nav className="flex-1 space-y-4 overflow-y-auto px-2.5 pt-1 pb-3">
          <div className="space-y-0.5">{primary.map(renderLink)}</div>

          <div className="pt-1">
            <div className="mx-2 mb-2 h-px bg-black/[0.06]" />
            <p className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-[#A1A1AA]">
              FiveM Server
            </p>
            <div className="space-y-0.5">{serverTools.map(renderLink)}</div>
          </div>

          {admin.length > 0 && (
            <div className="pt-2">
              <div className="mx-2 mb-2 h-px bg-black/[0.06]" />
              <div className="space-y-0.5">{admin.map(renderLink)}</div>
            </div>
          )}
        </nav>

        {/* Minimal bottom user footer (clean, borderless Antigravity style) */}
        <div className="px-2.5 pb-2.5 pt-1">
          <div className="flex items-center gap-2 rounded-[10px] px-2 py-1.5 transition-colors hover:bg-black/[0.04]">
            <UserAvatar
              name={user.display_name}
              avatarUrl={user.avatar_url}
              size="sm"
              online
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[12px] font-medium text-[#18181B]">
                {user.display_name}
              </p>
              <div className="mt-0.5">
                <RoleBadge role={user.role} />
              </div>
            </div>
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={toggleSound}
                title={soundEnabled ? "ปิดเสียงแจ้งเตือน" : "เปิดเสียงแจ้งเตือน"}
                className="flex h-6 w-6 items-center justify-center rounded-[6px] text-[#71717A] hover:bg-black/[0.06] hover:text-[#18181B] cursor-pointer"
              >
                {soundEnabled ? (
                  <Volume2 className="h-3.5 w-3.5" />
                ) : (
                  <VolumeX className="h-3.5 w-3.5 text-[#A1A1AA]" />
                )}
              </button>
              {isTauriRuntime() && (
                <button
                  type="button"
                  onClick={() => void hideToTray()}
                  title="ย่อลง System Tray"
                  className="flex h-6 w-6 items-center justify-center rounded-[6px] text-[#71717A] hover:bg-black/[0.06] hover:text-[#18181B] cursor-pointer"
                >
                  <Minimize2 className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => void logout()}
                title="ออกจากระบบ"
                className="flex h-6 w-6 items-center justify-center rounded-[6px] text-[#71717A] hover:bg-[#FF3B30]/10 hover:text-[#FF3B30] cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* Signature Antigravity floating pure-white rounded canvas */}
      <main
        className={cn(
          "flex min-h-0 min-w-0 flex-1 pb-2 pr-2 bg-[#F8F8FA] transition-[padding] duration-200",
          sidebarCollapsed ? "pl-2" : "pl-0",
        )}
      >
        <div className="h-full w-full overflow-y-auto overflow-x-hidden rounded-[12px] border border-black/[0.06] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.02)] px-6 py-6 lg:px-8">
          <div key={pathname} className="animate-page-in mx-auto max-w-[1280px]">
            {children}
          </div>
        </div>
      </main>
    </div>
  );
}
